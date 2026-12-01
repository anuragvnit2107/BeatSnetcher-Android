import type {
  FullWindowSize,
  PersistedSettings,
  Playlist,
  ThemeMode,
  TrackItem,
} from '../types/player';
import { parseLrcText } from './lrcParser';

const DB_NAME = 'MusicPlayerProtoDB';
const DB_VERSION = 3;
const TRACKS_STORE = 'tracks';
const BLOBS_STORE = 'blobs';
const PLAYLISTS_STORE = 'playlists';
const HANDLES_STORE = 'handles';
const SETTINGS_KEY = 'melody_player_settings_v3';

export const DEFAULT_SETTINGS: PersistedSettings = {
  theme: 'translucent',
  isAlwaysOnTop: true,
  volume: 0.85,
  isMuted: false,
  isShuffle: false,
  repeatMode: 'off',
  miniPos: null,
  miniSize: { width: 480, height: 195 },
  fullPos: null,
  fullSizeMode: 'standard',
  ggnFieldEnabled: false,
  ggnSpatialEnabled: false,
  autoSyncOnStartup: true,
  keepScreenAwake: true,
  folderNames: [],
};

interface StoredTrackRecord {
  id: string;
  relativePath: string;
  fileName: string;
  title: string;
  artist: string;
  durationMs: number;
  lrcFileName: string | null;
  lrcContent: string | null;
  isFavorite: boolean;
  lastPlayedUtc: number;
  lastModifiedUtc: number;
  artworkDataUrl?: string | null;
  streamUrl?: string;
  isNativeAndroid?: boolean;
}

export interface StoredDirectoryHandleRecord {
  id: string;
  name: string;
  handle: FileSystemDirectoryHandle;
  addedAtUtc: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(TRACKS_STORE)) {
        db.createObjectStore(TRACKS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(BLOBS_STORE)) {
        db.createObjectStore(BLOBS_STORE);
      }
      if (!db.objectStoreNames.contains(PLAYLISTS_STORE)) {
        db.createObjectStore(PLAYLISTS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(HANDLES_STORE)) {
        db.createObjectStore(HANDLES_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const VALID_THEMES: ThemeMode[] = ['translucent', 'light', 'dark', 'liquid-glass'];
const VALID_FULL_SIZES: FullWindowSize[] = ['compact', 'standard', 'maximized'];

export function loadPersistedSettings(): PersistedSettings {
  try {
    const raw =
      localStorage.getItem(SETTINGS_KEY) ??
      localStorage.getItem('melody_player_settings_v2');
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<PersistedSettings>;
    const rawTheme = parsed.theme as ThemeMode;
    const theme: ThemeMode = VALID_THEMES.includes(rawTheme)
      ? rawTheme === 'light'
        ? 'light'
        : 'translucent'
      : 'translucent';
    const fullSizeMode: FullWindowSize = VALID_FULL_SIZES.includes(
      parsed.fullSizeMode as FullWindowSize
    )
      ? (parsed.fullSizeMode as FullWindowSize)
      : 'standard';

    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      theme,
      fullSizeMode,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function savePersistedSettings(settings: PersistedSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

export async function loadAllTracksFromDb(): Promise<TrackItem[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TRACKS_STORE, 'readonly');
    const store = tx.objectStore(TRACKS_STORE);
    const req = store.getAll();
    req.onsuccess = () => {
      const rows = (req.result as StoredTrackRecord[]) || [];
      const items: TrackItem[] = rows.map((r) => ({
        ...r,
        cues: parseLrcText(r.lrcContent),
      }));
      items.sort((a, b) => a.title.localeCompare(b.title));
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function upsertTrackWithBlob(track: TrackItem, audioBlob: Blob): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([TRACKS_STORE, BLOBS_STORE], 'readwrite');
    const stored: StoredTrackRecord = {
      id: track.id,
      relativePath: track.relativePath,
      fileName: track.fileName,
      title: track.title,
      artist: track.artist,
      durationMs: track.durationMs,
      lrcFileName: track.lrcFileName,
      lrcContent: track.lrcContent,
      isFavorite: track.isFavorite,
      lastPlayedUtc: track.lastPlayedUtc,
      lastModifiedUtc: track.lastModifiedUtc,
      artworkDataUrl: track.artworkDataUrl ?? null,
      streamUrl: track.streamUrl,
      isNativeAndroid: track.isNativeAndroid,
    };
    tx.objectStore(TRACKS_STORE).put(stored);
    tx.objectStore(BLOBS_STORE).put(audioBlob, track.id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function updateTrackMetadataInDb(track: TrackItem): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TRACKS_STORE, 'readwrite');
    const stored: StoredTrackRecord = {
      id: track.id,
      relativePath: track.relativePath,
      fileName: track.fileName,
      title: track.title,
      artist: track.artist,
      durationMs: track.durationMs,
      lrcFileName: track.lrcFileName,
      lrcContent: track.lrcContent,
      isFavorite: track.isFavorite,
      lastPlayedUtc: track.lastPlayedUtc,
      lastModifiedUtc: track.lastModifiedUtc,
      artworkDataUrl: track.artworkDataUrl ?? null,
      streamUrl: track.streamUrl,
      isNativeAndroid: track.isNativeAndroid,
    };
    tx.objectStore(TRACKS_STORE).put(stored);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function upsertTracksMetadataBatchInDb(tracks: TrackItem[]): Promise<void> {
  if (tracks.length === 0) return;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TRACKS_STORE, 'readwrite');
    const store = tx.objectStore(TRACKS_STORE);
    for (const track of tracks) {
      const stored: StoredTrackRecord = {
        id: track.id,
        relativePath: track.relativePath,
        fileName: track.fileName,
        title: track.title,
        artist: track.artist,
        durationMs: track.durationMs,
        lrcFileName: track.lrcFileName,
        lrcContent: track.lrcContent,
        isFavorite: track.isFavorite,
        lastPlayedUtc: track.lastPlayedUtc,
        lastModifiedUtc: track.lastModifiedUtc,
        artworkDataUrl: track.artworkDataUrl ?? null,
        streamUrl: track.streamUrl,
        isNativeAndroid: track.isNativeAndroid,
      };
      store.put(stored);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getTrackBlobFromDb(trackId: string): Promise<Blob | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(BLOBS_STORE, 'readonly');
    const req = tx.objectStore(BLOBS_STORE).get(trackId);
    req.onsuccess = () => resolve((req.result as Blob) ?? null);
    req.onerror = () => reject(req.error);
  });
}

export async function deleteTrackFromDb(trackId: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([TRACKS_STORE, BLOBS_STORE], 'readwrite');
    tx.objectStore(TRACKS_STORE).delete(trackId);
    tx.objectStore(BLOBS_STORE).delete(trackId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearAllTracksFromDb(): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([TRACKS_STORE, BLOBS_STORE], 'readwrite');
    tx.objectStore(TRACKS_STORE).clear();
    tx.objectStore(BLOBS_STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadAllPlaylistsFromDb(): Promise<Playlist[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PLAYLISTS_STORE, 'readonly');
    const req = tx.objectStore(PLAYLISTS_STORE).getAll();
    req.onsuccess = () => {
      const lists = ((req.result as Playlist[]) || []).sort(
        (a, b) => a.createdAtUtc - b.createdAtUtc
      );
      resolve(lists);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function upsertPlaylistInDb(playlist: Playlist): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PLAYLISTS_STORE, 'readwrite');
    tx.objectStore(PLAYLISTS_STORE).put(playlist);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deletePlaylistFromDb(playlistId: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PLAYLISTS_STORE, 'readwrite');
    tx.objectStore(PLAYLISTS_STORE).delete(playlistId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveDirectoryHandleToDb(
  handle: FileSystemDirectoryHandle
): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(HANDLES_STORE, 'readwrite');
    const record: StoredDirectoryHandleRecord = {
      id: handle.name.toLowerCase(),
      name: handle.name,
      handle,
      addedAtUtc: Date.now(),
    };
    tx.objectStore(HANDLES_STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadDirectoryHandlesFromDb(): Promise<StoredDirectoryHandleRecord[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(HANDLES_STORE, 'readonly');
    const req = tx.objectStore(HANDLES_STORE).getAll();
    req.onsuccess = () => {
      resolve((req.result as StoredDirectoryHandleRecord[]) || []);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function clearDirectoryHandlesFromDb(): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(HANDLES_STORE, 'readwrite');
    tx.objectStore(HANDLES_STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function parseArtistAndTitleFromFileName(fileName: string): { title: string; artist: string } {
  const base = fileName.replace(/\.[^/.]+$/, '');
  const sepIndex = base.indexOf(' - ');
  if (sepIndex > 0 && sepIndex + 3 < base.length) {
    return {
      artist: base.slice(0, sepIndex).trim(),
      title: base.slice(sepIndex + 3).trim(),
    };
  }
  return {
    title: base.trim() || fileName,
    artist: 'Local Audio',
  };
}

export function probeAudioDurationMs(blob: Blob): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio();
    audio.preload = 'metadata';

    const cleanup = (ms: number) => {
      audio.src = '';
      URL.revokeObjectURL(url);
      resolve(ms);
    };

    audio.onloadedmetadata = () => {
      const ms = Number.isFinite(audio.duration) ? Math.round(audio.duration * 1000) : 0;
      cleanup(ms);
    };
    audio.onerror = () => cleanup(0);
    audio.src = url;
  });
}
