export interface LyricCue {
  timeMs: number;
  text: string;
}

export type RepeatMode = 'off' | 'all' | 'one';

export type AppTab = 'player' | 'library' | 'playlists' | 'settings';

export type LibraryFilter = 'all' | 'recent' | 'favorites';

export type ThemeMode = 'translucent' | 'light' | 'dark' | 'liquid-glass';

export interface TrackItem {
  id: string;
  relativePath: string;
  fileName: string;
  title: string;
  artist: string;
  durationMs: number;
  lrcFileName: string | null;
  lrcContent: string | null;
  cues: LyricCue[];
  isFavorite: boolean;
  lastPlayedUtc: number;
  lastModifiedUtc: number;
  artworkDataUrl?: string | null;
  streamUrl?: string;
  isNativeAndroid?: boolean;
}

export interface Playlist {
  id: string;
  name: string;
  trackIds: string[];
  createdAtUtc: number;
}

export type FullWindowSize = 'compact' | 'standard' | 'maximized';

export interface PersistedSettings {
  theme: ThemeMode;
  isAlwaysOnTop: boolean;
  volume: number;
  isMuted: boolean;
  isShuffle: boolean;
  repeatMode: RepeatMode;
  miniPos: { x: number; y: number } | null;
  miniSize: { width: number; height: number };
  fullPos: { x: number; y: number } | null;
  fullSizeMode: FullWindowSize;
  ggnFieldEnabled: boolean;
  ggnSpatialEnabled: boolean;
  autoSyncOnStartup: boolean;
  keepScreenAwake: boolean;
  folderNames: string[];
}
