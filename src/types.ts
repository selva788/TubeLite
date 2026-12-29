export interface VideoItem {
  id: string;
  title: string;
  channel: string;
  duration: string;
  views: string;
  thumbnailUrl: string;
  addedAt?: number;
  resumeSeconds?: number;
}

export interface Collection {
  id: string;
  name: string;
  videoIds: string[];
  createdAt: number;
}

export type ThumbnailMode = 'standard' | 'low' | 'off';
export type ResultCap = 10 | 20 | 30;
export type VideoQuality = 'auto' | 'hd1080' | 'hd720' | 'large' | 'small';
export type AppView = 'home' | 'watch' | 'library' | 'efficiency';

export interface EfficiencySettings {
  thumbnailMode: ThumbnailMode;
  resultCap: ResultCap;
  autoUnloadOnHide: boolean;
  dataSaverPreset: boolean;
  useStandardEmbed: boolean;
  youtubeSignedIn: boolean;
  preferredQuality: VideoQuality;
  volume: number;
}

export interface StoredLibrary {
  saved: VideoItem[];
  history: VideoItem[];
  collections: Collection[];
  settings: EfficiencySettings;
  recentQueries: string[];
}

export const DEFAULT_SETTINGS: EfficiencySettings = {
  thumbnailMode: 'low',
  resultCap: 10,
  autoUnloadOnHide: true,
  dataSaverPreset: true,
  useStandardEmbed: false,
  youtubeSignedIn: false,
  preferredQuality: 'auto',
  volume: 100,
};
