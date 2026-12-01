import {
  AUDIO_FILE_EXT_REGEX,
  LRC_FILE_EXT_REGEX,
  scanDirectoryHandleRecursively,
  type ScannedFileEntry,
} from './folderScanner';
import {
  loadDirectoryHandlesFromDb,
  type StoredDirectoryHandleRecord,
} from './libraryDb';
import { parseLrcText } from './lrcParser';
import type { TrackItem } from '../types/player';

export interface PermissionHandle extends FileSystemDirectoryHandle {
  queryPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
}

export interface NativeAndroidTrackDto {
  id: string;
  mediaId: number;
  relativePath: string;
  fileName: string;
  title: string;
  artist: string;
  durationMs: number;
  lastModifiedUtc: number;
  streamUrl: string;
  artworkUrl?: string;
  lrcFileName?: string | null;
  lrcContent?: string | null;
}

export interface BeatSnetcherAndroidBridge {
  hasAudioPermission: () => boolean;
  requestAudioPermission: () => void;
  openAppSettings: () => void;
  getDeviceInfo: () => string;
  scanDeviceAudio: () => string;
}

declare global {
  interface Window {
    BeatSnetcherAndroid?: BeatSnetcherAndroidBridge;
  }
}

export interface AndroidPermissionStatus {
  storagePersisted: boolean;
  directoryPickerSupported: boolean;
  fileHandlingSupported: boolean;
  mediaSessionSupported: boolean;
  wakeLockSupported: boolean;
  savedFolderCount: number;
  grantedFolderCount: number;
  promptFolderCount: number;
  isAndroidDevice: boolean;
  isNativeApk: boolean;
  nativeAudioPermissionGranted: boolean;
}

export function isNativeAndroidApp(): boolean {
  return typeof window !== 'undefined' && Boolean(window.BeatSnetcherAndroid);
}

export function hasNativeAudioPermission(): boolean {
  try {
    return Boolean(window.BeatSnetcherAndroid?.hasAudioPermission());
  } catch {
    return false;
  }
}

export function requestNativeAudioPermission(): void {
  try {
    window.BeatSnetcherAndroid?.requestAudioPermission();
  } catch {
    // Ignore bridge error outside Android APK
  }
}

export function openNativeAppSettings(): void {
  try {
    window.BeatSnetcherAndroid?.openAppSettings();
  } catch {
    // Ignore bridge error outside Android APK
  }
}

export function scanNativeAndroidTracks(): TrackItem[] {
  if (!isNativeAndroidApp() || !hasNativeAudioPermission()) return [];
  try {
    const rawJson = window.BeatSnetcherAndroid?.scanDeviceAudio() || '[]';
    const parsed = JSON.parse(rawJson) as NativeAndroidTrackDto[];
    return parsed.map((item) => {
      const lrcContent = item.lrcContent || null;
      return {
        id: item.id,
        relativePath: item.relativePath || item.fileName,
        fileName: item.fileName,
        title: item.title,
        artist: item.artist || 'Local Audio',
        durationMs: item.durationMs || 0,
        lrcFileName: item.lrcFileName || null,
        lrcContent,
        cues: parseLrcText(lrcContent),
        isFavorite: false,
        lastPlayedUtc: 0,
        lastModifiedUtc: item.lastModifiedUtc || 0,
        artworkDataUrl: item.artworkUrl || null,
        streamUrl: item.streamUrl,
        isNativeAndroid: true,
      };
    });
  } catch {
    return [];
  }
}

export function listenForNativePermissionResult(
  callback: (granted: boolean) => void
): () => void {
  const handler = (event: Event) => {
    const custom = event as CustomEvent<{ granted?: boolean }>;
    callback(Boolean(custom.detail?.granted));
  };
  window.addEventListener('beatsnetcher-native-permission', handler);
  return () => {
    window.removeEventListener('beatsnetcher-native-permission', handler);
  };
}

export function isAndroidBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /android/i.test(navigator.userAgent);
}

export async function ensurePersistentStoragePermission(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage) return false;
  try {
    if (typeof navigator.storage.persisted === 'function') {
      const already = await navigator.storage.persisted();
      if (already) return true;
    }
    if (typeof navigator.storage.persist === 'function') {
      return await navigator.storage.persist();
    }
    return false;
  } catch {
    return false;
  }
}

export async function inspectAndroidPermissions(): Promise<AndroidPermissionStatus> {
  const win = window as Window & {
    showDirectoryPicker?: unknown;
    launchQueue?: unknown;
  };

  let storagePersisted = false;
  try {
    if (navigator.storage?.persisted) {
      storagePersisted = await navigator.storage.persisted();
    }
  } catch {
    storagePersisted = false;
  }

  let savedRecords: StoredDirectoryHandleRecord[] = [];
  try {
    savedRecords = await loadDirectoryHandlesFromDb();
  } catch {
    savedRecords = [];
  }

  let grantedFolderCount = 0;
  let promptFolderCount = 0;

  for (const rec of savedRecords) {
    const h = rec.handle as PermissionHandle;
    try {
      const state = h.queryPermission
        ? await h.queryPermission({ mode: 'read' })
        : 'granted';
      if (state === 'granted') grantedFolderCount++;
      else promptFolderCount++;
    } catch {
      promptFolderCount++;
    }
  }

  const isNativeApk = isNativeAndroidApp();
  const nativeAudioPermissionGranted = isNativeApk ? hasNativeAudioPermission() : false;

  return {
    storagePersisted,
    directoryPickerSupported: typeof win.showDirectoryPicker === 'function',
    fileHandlingSupported: 'launchQueue' in window,
    mediaSessionSupported: 'mediaSession' in navigator,
    wakeLockSupported: 'wakeLock' in navigator,
    savedFolderCount: savedRecords.length,
    grantedFolderCount,
    promptFolderCount,
    isAndroidDevice: isAndroidBrowser() || isNativeApk,
    isNativeApk,
    nativeAudioPermissionGranted,
  };
}

/**
 * Scans all persisted folders that already have 'granted' read permission.
 * When requestPrompted=true (triggered by user tap), also requests permission
 * for any folder currently in 'prompt' state so Android grants automatic access.
 */
export async function syncSavedMusicFolders(
  requestPrompted: boolean
): Promise<{
  entries: ScannedFileEntry[];
  syncedFolders: string[];
  needsUserPromptCount: number;
}> {
  const saved = await loadDirectoryHandlesFromDb();
  const entries: ScannedFileEntry[] = [];
  const syncedFolders: string[] = [];
  let needsUserPromptCount = 0;

  for (const rec of saved) {
    const handle = rec.handle as PermissionHandle;
    try {
      let perm: PermissionState = handle.queryPermission
        ? await handle.queryPermission({ mode: 'read' })
        : 'granted';

      if (perm !== 'granted' && requestPrompted && handle.requestPermission) {
        perm = await handle.requestPermission({ mode: 'read' });
      }

      if (perm === 'granted') {
        const scanned = await scanDirectoryHandleRecursively(handle, handle.name);
        entries.push(...scanned);
        syncedFolders.push(handle.name);
      } else {
        needsUserPromptCount++;
      }
    } catch {
      needsUserPromptCount++;
    }
  }

  return { entries, syncedFolders, needsUserPromptCount };
}

/**
 * Registers PWA LaunchQueue handler so MP3/audio/LRC files opened from Android Files
 * or "Open With" are automatically fetched and added to the player.
 */
export function registerLaunchQueueAudioConsumer(
  onFilesReceived: (entries: ScannedFileEntry[]) => void
): void {
  const win = window as Window & {
    launchQueue?: {
      setConsumer: (
        cb: (launchParams: { files?: FileSystemFileHandle[] }) => void | Promise<void>
      ) => void;
    };
  };

  if (!win.launchQueue || typeof win.launchQueue.setConsumer !== 'function') {
    return;
  }

  win.launchQueue.setConsumer(async (launchParams) => {
    if (!launchParams.files || launchParams.files.length === 0) return;
    const entries: ScannedFileEntry[] = [];
    for (const fileHandle of launchParams.files) {
      try {
        const file = await fileHandle.getFile();
        if (AUDIO_FILE_EXT_REGEX.test(file.name) || LRC_FILE_EXT_REGEX.test(file.name)) {
          entries.push({ file, relativePath: file.name });
        }
      } catch {
        // Ignore unreadable handles
      }
    }
    if (entries.length > 0) {
      onFilesReceived(entries);
    }
  });
}

/**
 * Updates Android lock-screen & notification shade MediaSession metadata and actions.
 */
export function syncAndroidMediaSession(
  track: TrackItem | null,
  isPlaying: boolean,
  handlers: {
    onPlay: () => void;
    onPause: () => void;
    onPrevious: () => void;
    onNext: () => void;
    onSeekTo: (ms: number) => void;
  }
): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;

  const ms = navigator.mediaSession;
  if (!track) {
    ms.metadata = null;
    ms.playbackState = 'none';
    return;
  }

  const artwork: MediaImage[] = track.artworkDataUrl
    ? [{ src: track.artworkDataUrl, sizes: '512x512', type: 'image/png' }]
    : [{ src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' }];

  try {
    ms.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist,
      album: 'BeatSnetcher',
      artwork,
    });
  } catch {
    // Some WebViews restrict MediaMetadata constructor
  }

  ms.playbackState = isPlaying ? 'playing' : 'paused';

  const safeBind = (action: MediaSessionAction, fn: MediaSessionActionHandler | null) => {
    try {
      ms.setActionHandler(action, fn);
    } catch {
      // Unsupported action in older browsers
    }
  };

  safeBind('play', handlers.onPlay);
  safeBind('pause', handlers.onPause);
  safeBind('previoustrack', handlers.onPrevious);
  safeBind('nexttrack', handlers.onNext);
  safeBind('seekto', (details) => {
    if (typeof details.seekTime === 'number') {
      handlers.onSeekTo(Math.round(details.seekTime * 1000));
    }
  });
}
