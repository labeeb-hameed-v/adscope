-- Organic (TikTok + Instagram) schema. Idempotent: safe to run repeatedly.

create table if not exists organic_accounts (
  store_id      text not null references apps(store_id) on delete cascade,
  platform      text not null check (platform in ('tiktok', 'instagram')),
  handle        text not null,
  display_name  text,
  avatar_url    text,
  followers     bigint,
  posts_count   integer,
  match         text,                       -- website | bio_link | name (null for creators)
  confidence    text,                       -- high | medium | low
  is_brand      boolean not null default true,
  fetched_at    timestamptz not null default now(),
  primary key (store_id, platform, handle)
);

create table if not exists organic_posts (
  platform       text not null check (platform in ('tiktok', 'instagram')),
  post_id        text not null,
  store_id       text not null references apps(store_id) on delete cascade,
  handle         text not null,
  is_brand       boolean not null default false,
  url            text not null,
  thumbnail_url  text,
  caption        text,
  views          bigint,
  likes          bigint,
  comments       bigint,
  shares         bigint,
  posted_at      timestamptz,
  raw            jsonb,
  first_seen_at  timestamptz not null default now(),
  last_seen_at   timestamptz not null default now(),
  primary key (platform, post_id)
);
create index if not exists organic_posts_store_idx on organic_posts (store_id, is_brand, views desc);

-- Daily metrics per post: builds view-growth history.
create table if not exists organic_post_snapshots (
  platform  text not null,
  post_id   text not null,
  day       date not null,
  views     bigint,
  likes     bigint,
  comments  bigint,
  shares    bigint,
  primary key (platform, post_id, day),
  foreign key (platform, post_id) references organic_posts(platform, post_id) on delete cascade
);

-- One row per app: doubles as the "collected recently" lock and remembers empty results.
create table if not exists organic_runs (
  store_id     text primary key references apps(store_id) on delete cascade,
  status       text not null,               -- running | done | empty | failed
  started_at   timestamptz not null default now(),
  finished_at  timestamptz,
  note         text
);
