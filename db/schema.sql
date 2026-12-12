-- Adscope schema (Postgres / Neon). Every search and every collected ad is kept.
-- Idempotent: safe to run on every deploy / worker boot / CLI run.

create table if not exists apps (
  store_id      text primary key,            -- App Store numeric id, e.g. '6480417616'
  name          text not null,
  developer     text,
  icon_url      text,
  store_url     text,
  website       text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- Store-facing facts from the iTunes lookup, shown in the app header.
alter table apps add column if not exists rating numeric(3,2);           -- average user rating
alter table apps add column if not exists rating_count integer;
alter table apps add column if not exists price_label text;              -- 'Free' or e.g. '$4.99'
alter table apps add column if not exists category text;                 -- primaryGenreName
alter table apps add column if not exists released_at timestamptz;
alter table apps add column if not exists updated_at_store timestamptz;  -- currentVersionReleaseDate

create table if not exists fb_pages (
  page_id       text primary key,
  name          text,
  profile_uri   text,
  like_count    integer,
  last_collected_at timestamptz,
  created_at    timestamptz not null default now()
);

-- Meta's own counts for the page, as read from the Ad Library results header.
alter table fb_pages add column if not exists meta_active_total integer;
alter table fb_pages add column if not exists meta_all_total integer;
alter table fb_pages add column if not exists meta_counts_at timestamptz;

-- One app can advertise from several pages; one page can promote several apps.
create table if not exists app_pages (
  store_id      text not null references apps(store_id) on delete cascade,
  page_id       text not null references fb_pages(page_id) on delete cascade,
  source        text not null default 'link_match', -- link_match | manual
  matched_ads   integer not null default 0,
  primary key (store_id, page_id)
);

create table if not exists ads (
  ad_archive_id   text primary key,
  page_id         text not null references fb_pages(page_id) on delete cascade,
  store_id        text references apps(store_id) on delete set null, -- from link_url, if it points to a store
  collation_id    text,
  collation_count integer,
  is_active       boolean,
  start_date      timestamptz,
  end_date        timestamptz,
  platforms       text[],
  display_format  text,
  body            text,
  title           text,
  cta_text        text,
  link_url        text,
  thumbnail_url   text,
  video_url       text,
  raw             jsonb not null,            -- full ad JSON, so new metrics can be computed later
  first_seen_at   timestamptz not null default now(),
  last_seen_at    timestamptz not null default now()
);
create index if not exists ads_page_idx  on ads (page_id, start_date desc);
create index if not exists ads_store_idx on ads (store_id, start_date desc);

-- Daily state of each ad: builds the history (active counts over time, scaling).
create table if not exists ad_snapshots (
  ad_archive_id   text not null references ads(ad_archive_id) on delete cascade,
  day             date not null,
  is_active       boolean,
  collation_count integer,
  primary key (ad_archive_id, day)
);

-- Every search anyone makes on the site.
create table if not exists searches (
  id            bigserial primary key,
  query         text not null,
  store_id      text references apps(store_id) on delete set null,
  status        text not null default 'pending', -- pending | collecting | done | failed
  created_at    timestamptz not null default now()
);
create index if not exists searches_created_idx on searches (created_at desc);

-- Every collector run, with its diagnostics.
create table if not exists collection_runs (
  id            bigserial primary key,
  search_id     bigint references searches(id) on delete set null,
  page_id       text,
  query         text,
  mode          text not null,               -- full | refresh | active_total | discover
  status        text not null,               -- ok | captcha | login_wall | challenge_not_passed | no_ads_found | error
  stop_reason   text,
  total_reported integer,
  collected     integer,
  new_ads       integer,
  requests      integer,
  seconds       integer,
  error         text,
  diagnostics   jsonb,
  source        text not null default 'local', -- local | worker
  started_at    timestamptz not null default now()
);
