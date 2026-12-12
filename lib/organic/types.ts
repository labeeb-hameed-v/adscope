export type Platform = 'tiktok' | 'instagram';
export type MatchKind = 'website' | 'bio_link' | 'name';
export type Confidence = 'high' | 'medium' | 'low';

export interface Profile {
  handle: string;
  displayName: string | null;
  bio: string | null;
  followers: number | null;
  postsCount: number | null;
  avatarUrl: string | null;
  externalUrl: string | null;
}

export interface Post {
  platform: Platform;
  postId: string;
  handle: string;
  url: string;
  thumbnailUrl: string | null;
  caption: string | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  postedAt: Date | null;
  raw: unknown;
}

export interface Account extends Profile {
  platform: Platform;
  match: MatchKind;
  confidence: Confidence;
  isBrand: boolean;
  fetchedAt: Date | null;
}

export interface StoredPost extends Post {
  isBrand: boolean;
}

export interface OrganicData {
  accounts: Account[];
  posts: StoredPost[];
  /** null = never collected */
  lastRun: { status: string; startedAt: Date; finishedAt: Date | null; note: string | null } | null;
}
