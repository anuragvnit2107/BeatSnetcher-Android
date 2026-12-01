import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { UnifiedPlayer } from './components/UnifiedPlayer';
import {
  ensurePersistentStoragePermission,
  hasNativeAudioPermission,
  inspectAndroidPermissions,
  isNativeAndroidApp,
  listenForNativePermissionResult,
  openNativeAppSettings,
  registerLaunchQueueAudioConsumer,
  requestNativeAudioPermission,
  scanNativeAndroidTracks,
  syncAndroidMediaSession,
  syncSavedMusicFolders,
  type AndroidPermissionStatus,
} from './engine/androidMediaAccess';
import { extractArtworkPalette, rgbCss, type ArtworkPalette } from './engine/artworkColors';
import { extractAudioMetadata } from './engine/audioMetadata';
import {
  AUDIO_FILE_EXT_REGEX,
  fromFileList,
  LRC_FILE_EXT_REGEX,
  scanDataTransferRecursively,
  scanDirectoryHandleRecursively,
  type ScannedFileEntry,
} from './engine/folderScanner';
import { GgnFieldDspEngine } from './engine/ggnFieldDsp';
import {
  clearAllTracksFromDb,
  clearDirectoryHandlesFromDb,
  deletePlaylistFromDb,
  deleteTrackFromDb,
  getTrackBlobFromDb,
  loadAllPlaylistsFromDb,
  loadAllTracksFromDb,
  loadPersistedSettings,
  parseArtistAndTitleFromFileName,
  probeAudioDurationMs,
  saveDirectoryHandleToDb,
  savePersistedSettings,
  updateTrackMetadataInDb,
  upsertPlaylistInDb,
  upsertTracksMetadataBatchInDb,
  upsertTrackWithBlob,
} from './engine/libraryDb';
import {
  buildLrcContent,
  findActiveCueIndex,
  getSuggestedLrcFileName,
  parseLrcText,
} from './engine/lrcParser';
import { getNextTheme, isLightSurface } from './engine/themes';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { usePWAInstall } from './hooks/usePWAInstall';
import type {
  AppTab,
  LibraryFilter,
  PersistedSettings,
  Playlist,
  RepeatMode,
  ThemeMode,
  TrackItem,
} from './types/player';

function getFolderAndBase(relativePath: string, fileName: string): { folder: string; base: string } {
  const normalized = (relativePath || fileName).replace(/^\/+/, '');
  const lastSlash = normalized.lastIndexOf('/');
  const folder = lastSlash >= 0 ? normalized.slice(0, lastSlash) : '';
  const nameOnly = lastSlash >= 0 ? normalized.slice(lastSlash + 1) : normalized;
  const dot = nameOnly.lastIndexOf('.');
  const base = dot >= 0 ? nameOnly.slice(0, dot).toLowerCase() : nameOnly.toLowerCase();
  return { folder: folder.toLowerCase(), base };
}

export default function App() {
  const initialSettings = useMemo(() => loadPersistedSettings(), []);

  const [settings, setSettings] = useState<PersistedSettings>(initialSettings);
  const [tracks, setTracks] = useState<TrackItem[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [currentTrackId, setCurrentTrackId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [durationMs, setDurationMs] = useState(0);
  const [activeLyricIndex, setActiveLyricIndex] = useState(-1);
  const [activeTab, setActiveTab] = useState<AppTab>('player');
  const [libraryFilter, setLibraryFilter] = useState<LibraryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusMessage, setStatusMessage] = useState('Ready');
  const [isDragOver, setIsDragOver] = useState(false);
  const [artworkPalette, setArtworkPalette] = useState<ArtworkPalette | null>(null);
  const [permissionStatus, setPermissionStatus] = useState<AndroidPermissionStatus>({
    storagePersisted: false,
    directoryPickerSupported: false,
    fileHandlingSupported: false,
    mediaSessionSupported: false,
    wakeLockSupported: false,
    savedFolderCount: 0,
    grantedFolderCount: 0,
    promptFolderCount: 0,
    isAndroidDevice: false,
    isNativeApk: false,
    nativeAudioPermissionGranted: false,
  });

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const dspRef = useRef<GgnFieldDspEngine | null>(null);
  const activeObjectUrlRef = useRef<string | null>(null);
  const isSeekingRef = useRef(false);
  const lastEmittedCueRef = useRef<number>(Number.MIN_SAFE_INTEGER);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);

  const isOnline = useOnlineStatus();
  const pwaInstall = usePWAInstall();

  const currentTrack = useMemo(
    () => tracks.find((t) => t.id === currentTrackId) ?? null,
    [tracks, currentTrackId]
  );

  const refreshPermissionStatus = useCallback(async () => {
    const status = await inspectAndroidPermissions();
    setPermissionStatus(status);
  }, []);

  // Extract adaptive palette from current track's embedded cover art
  useEffect(() => {
    let cancelled = false;
    if (!currentTrack?.artworkDataUrl) {
      setArtworkPalette(null);
      return;
    }
    void extractArtworkPalette(currentTrack.artworkDataUrl).then((palette) => {
      if (!cancelled) setArtworkPalette(palette);
    });
    return () => {
      cancelled = true;
    };
  }, [currentTrack?.artworkDataUrl]);

  // Sync Tailwind dark class & Android browser theme-color bar
  useEffect(() => {
    const root = document.documentElement;
    const isLight = isLightSurface(settings.theme);
    if (!isLight) root.classList.add('dark');
    else root.classList.remove('dark');

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isLight ? '#EEF3FC' : '#070B14');
    }
  }, [settings.theme]);

  // Persist settings whenever they change
  useEffect(() => {
    savePersistedSettings(settings);
  }, [settings]);

  const ensureDspInitialized = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return null;
    if (!dspRef.current) {
      dspRef.current = new GgnFieldDspEngine(audio);
      dspRef.current.setEffects({
        fieldEnabled: settings.ggnFieldEnabled,
        spatialEnabled: settings.ggnSpatialEnabled,
      });
    }
    void dspRef.current.resumeIfNeeded();
    return dspRef.current;
  }, [settings.ggnFieldEnabled, settings.ggnSpatialEnabled]);

  // Initialize Audio element & cleanup on unmount
  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'auto';
    audio.volume = settings.isMuted ? 0 : settings.volume;
    audioRef.current = audio;

    return () => {
      audio.pause();
      audio.src = '';
      dspRef.current?.dispose();
      dspRef.current = null;
      if (activeObjectUrlRef.current) {
        URL.revokeObjectURL(activeObjectUrlRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep audio volume/mute synced
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = settings.isMuted ? 0 : settings.volume;
    }
  }, [settings.volume, settings.isMuted]);

  // Keep GGN Field Effect & GGN Spatial DSP synced
  useEffect(() => {
    dspRef.current?.setEffects({
      fieldEnabled: settings.ggnFieldEnabled,
      spatialEnabled: settings.ggnSpatialEnabled,
    });
  }, [settings.ggnFieldEnabled, settings.ggnSpatialEnabled]);

  // Screen Wake Lock while playing lyrics on Android mobile
  useEffect(() => {
    const shouldHold = isPlaying && settings.keepScreenAwake && 'wakeLock' in navigator;

    const releaseLock = () => {
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };

    if (!shouldHold) {
      releaseLock();
      return;
    }

    let cancelled = false;
    const acquire = async () => {
      try {
        const sentinel = await navigator.wakeLock.request('screen');
        if (cancelled) {
          void sentinel.release().catch(() => {});
        } else {
          wakeLockRef.current = sentinel;
        }
      } catch {
        // WakeLock may fail when tab is hidden or battery saver is active
      }
    };

    void acquire();

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && shouldHold) {
        void acquire();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      releaseLock();
    };
  }, [isPlaying, settings.keepScreenAwake]);

  const filteredTracks = useMemo(() => {
    let list = [...tracks];

    if (libraryFilter === 'favorites') {
      list = list.filter((t) => t.isFavorite);
    } else if (libraryFilter === 'recent') {
      list = list
        .filter((t) => t.lastPlayedUtc > 0)
        .sort((a, b) => b.lastPlayedUtc - a.lastPlayedUtc);
    }

    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.artist.toLowerCase().includes(q) ||
          t.fileName.toLowerCase().includes(q)
      );
    }
    return list;
  }, [tracks, libraryFilter, searchQuery]);

  const evaluateLyricsSync = useCallback(
    (posMs: number, cues = currentTrack?.cues ?? []) => {
      const idx = findActiveCueIndex(cues, posMs);
      if (idx !== lastEmittedCueRef.current) {
        lastEmittedCueRef.current = idx;
        setActiveLyricIndex(idx);
      }
    },
    [currentTrack]
  );

  // 50ms Lyric Sync Engine Loop
  useEffect(() => {
    const id = window.setInterval(() => {
      const audio = audioRef.current;
      if (!audio) return;

      const posMs = Math.round(audio.currentTime * 1000);
      if (!isSeekingRef.current) {
        setElapsedMs(posMs);
      }
      if (currentTrack) {
        evaluateLyricsSync(posMs, currentTrack.cues);
      }
    }, 50);

    return () => window.clearInterval(id);
  }, [currentTrack, evaluateLyricsSync]);

  const ingestScannedEntries = useCallback(
    async (entries: ScannedFileEntry[]): Promise<TrackItem[]> => {
      if (entries.length === 0) {
        setStatusMessage('No supported audio or .lrc files found');
        return [];
      }

      setStatusMessage(`Fetching ${entries.length} file(s)...`);

      const lrcByKey = new Map<string, { fileName: string; content: string }>();
      const lrcByBaseFallback = new Map<string, { fileName: string; content: string }>();
      const audioEntries: ScannedFileEntry[] = [];
      const discoveredFolders = new Set<string>();

      for (const entry of entries) {
        const { file, relativePath } = entry;
        const rel = relativePath || file.name;
        if (rel.includes('/')) {
          discoveredFolders.add(rel.split('/')[0]);
        }

        if (LRC_FILE_EXT_REGEX.test(file.name)) {
          const text = await file.text();
          const { folder, base } = getFolderAndBase(rel, file.name);
          const payload = { fileName: file.name, content: text };
          lrcByKey.set(`${folder}::${base}`, payload);
          if (!lrcByBaseFallback.has(base)) {
            lrcByBaseFallback.set(base, payload);
          }
        } else if (AUDIO_FILE_EXT_REGEX.test(file.name)) {
          audioEntries.push({ file, relativePath: rel });
        }
      }

      const currentExisting = await loadAllTracksFromDb();
      const existingById = new Map(currentExisting.map((t) => [t.id, t]));

      for (const existing of currentExisting) {
        const { folder, base } = getFolderAndBase(existing.relativePath, existing.fileName);
        const matchedLrc =
          lrcByKey.get(`${folder}::${base}`) ??
          lrcByKey.get(`::${base}`) ??
          lrcByBaseFallback.get(base);
        if (matchedLrc) {
          const updated: TrackItem = {
            ...existing,
            lrcFileName: matchedLrc.fileName,
            lrcContent: matchedLrc.content,
            cues: parseLrcText(matchedLrc.content),
          };
          await updateTrackMetadataInDb(updated);
        }
      }

      const newlyAdded: TrackItem[] = [];

      for (const { file, relativePath: rel } of audioEntries) {
        const { folder, base } = getFolderAndBase(rel, file.name);
        const matchedLrc =
          lrcByKey.get(`${folder}::${base}`) ??
          lrcByKey.get(`::${base}`) ??
          lrcByBaseFallback.get(base);

        const id = rel.toLowerCase();
        const prev = existingById.get(id);

        // Skip redundant re-indexing if file timestamp is unchanged and no new LRC appeared
        if (
          prev &&
          prev.lastModifiedUtc === file.lastModified &&
          (!matchedLrc || matchedLrc.content === prev.lrcContent)
        ) {
          continue;
        }

        const [duration, embeddedMeta] = await Promise.all([
          probeAudioDurationMs(file),
          extractAudioMetadata(file),
        ]);
        const fallbackMeta = parseArtistAndTitleFromFileName(file.name);
        const title = embeddedMeta.title || fallbackMeta.title;
        const artist = embeddedMeta.artist || fallbackMeta.artist;

        const lrcContent = matchedLrc ? matchedLrc.content : prev?.lrcContent ?? null;
        const lrcFileName = matchedLrc ? matchedLrc.fileName : prev?.lrcFileName ?? null;

        const track: TrackItem = {
          id,
          relativePath: rel,
          fileName: file.name,
          title,
          artist,
          durationMs: duration || prev?.durationMs || 0,
          lrcFileName,
          lrcContent,
          cues: parseLrcText(lrcContent),
          isFavorite: prev?.isFavorite ?? false,
          lastPlayedUtc: prev?.lastPlayedUtc ?? 0,
          lastModifiedUtc: file.lastModified,
          artworkDataUrl: embeddedMeta.artworkDataUrl ?? prev?.artworkDataUrl ?? null,
        };

        await upsertTrackWithBlob(track, file);
        newlyAdded.push(track);
      }

      const refreshed = await loadAllTracksFromDb();
      setTracks(refreshed);

      if (discoveredFolders.size > 0) {
        setSettings((prev) => ({
          ...prev,
          folderNames: Array.from(new Set([...prev.folderNames, ...discoveredFolders])),
        }));
      }

      setStatusMessage(`${refreshed.length} track(s) ready`);
      void refreshPermissionStatus();
      return newlyAdded;
    },
    [refreshPermissionStatus]
  );

  const syncNativeAndroidMediaStore = useCallback(async () => {
    if (!isNativeAndroidApp() || !hasNativeAudioPermission()) return [];
    setStatusMessage('Scanning Android MediaStore MP3s...');
    const scanned = scanNativeAndroidTracks();
    if (scanned.length === 0) {
      setStatusMessage('No audio files found on phone storage');
      return [];
    }

    const existing = await loadAllTracksFromDb();
    const existingById = new Map(existing.map((t) => [t.id, t]));

    const merged = scanned.map((item) => {
      const prev = existingById.get(item.id);
      if (!prev) return item;
      const lrcContent = item.lrcContent ?? prev.lrcContent;
      const lrcFileName = item.lrcFileName ?? prev.lrcFileName;
      return {
        ...item,
        isFavorite: prev.isFavorite,
        lastPlayedUtc: prev.lastPlayedUtc,
        lrcContent,
        lrcFileName,
        cues: lrcContent ? parseLrcText(lrcContent) : prev.cues,
      };
    });

    await upsertTracksMetadataBatchInDb(merged);
    const refreshed = await loadAllTracksFromDb();
    setTracks(refreshed);
    setStatusMessage(`Synced ${scanned.length} phone audio track(s)`);
    void refreshPermissionStatus();
    return merged;
  }, [refreshPermissionStatus]);

  const playTrack = useCallback(
    async (track: TrackItem) => {
      const audio = audioRef.current;
      if (!audio) return;

      let playbackUrl: string | null = null;
      let blob: Blob | null = null;

      if (track.streamUrl) {
        if (activeObjectUrlRef.current) {
          URL.revokeObjectURL(activeObjectUrlRef.current);
          activeObjectUrlRef.current = null;
        }
        audio.crossOrigin = 'anonymous';
        playbackUrl = track.streamUrl;
      } else {
        blob = await getTrackBlobFromDb(track.id);
        if (!blob) {
          setStatusMessage(`Missing audio data for ${track.title}`);
          return;
        }
        if (activeObjectUrlRef.current) {
          URL.revokeObjectURL(activeObjectUrlRef.current);
        }
        playbackUrl = URL.createObjectURL(blob);
        activeObjectUrlRef.current = playbackUrl;
        audio.crossOrigin = null;
      }

      audio.pause();
      audio.src = playbackUrl;
      audio.currentTime = 0;

      lastEmittedCueRef.current = Number.MIN_SAFE_INTEGER;
      setCurrentTrackId(track.id);
      setElapsedMs(0);
      setDurationMs(track.durationMs || 1);
      evaluateLyricsSync(0, track.cues);

      const playedUtc = Date.now();
      let updated: TrackItem = { ...track, lastPlayedUtc: playedUtc };

      if (blob && track.artworkDataUrl === undefined) {
        const meta = await extractAudioMetadata(blob);
        updated = {
          ...updated,
          artworkDataUrl: meta.artworkDataUrl,
          title:
            meta.title && track.title === parseArtistAndTitleFromFileName(track.fileName).title
              ? meta.title
              : track.title,
          artist:
            meta.artist && track.artist === 'Local Audio' ? meta.artist : track.artist,
        };
      }

      setTracks((prev) => prev.map((t) => (t.id === track.id ? updated : t)));
      void updateTrackMetadataInDb(updated);

      audio.onloadedmetadata = () => {
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          setDurationMs(Math.round(audio.duration * 1000));
        }
      };

      try {
        ensureDspInitialized();
        await audio.play();
        setIsPlaying(true);
        setStatusMessage(`${track.title} · ${track.artist}`);
      } catch (err) {
        setIsPlaying(false);
        setStatusMessage(err instanceof Error ? err.message : 'Tap Play to start');
      }
    },
    [ensureDspInitialized, evaluateLyricsSync]
  );

  // Load persisted IndexedDB tracks, playlists, and run automatic Android sync on startup
  useEffect(() => {
    let cancelled = false;

    const removeNativeListener = listenForNativePermissionResult((granted) => {
      if (cancelled) return;
      if (granted) {
        void syncNativeAndroidMediaStore();
      } else {
        setStatusMessage('Audio permission denied — tap Settings to allow Music & Audio');
        void refreshPermissionStatus();
      }
    });

    const bootstrap = async () => {
      try {
        const [loadedTracks, loadedPlaylists] = await Promise.all([
          loadAllTracksFromDb(),
          loadAllPlaylistsFromDb(),
        ]);
        if (cancelled) return;

        setTracks(loadedTracks);
        setPlaylists(loadedPlaylists);
        if (loadedPlaylists.length > 0) {
          setSelectedPlaylistId(loadedPlaylists[0].id);
        }

        if (loadedTracks.length > 0) {
          setStatusMessage(`${loadedTracks.length} track(s) loaded`);
        } else {
          setStatusMessage('Tap Fetch MP3s to load songs from your phone');
        }

        if (isNativeAndroidApp()) {
          if (hasNativeAudioPermission()) {
            await syncNativeAndroidMediaStore();
          } else if (settings.autoSyncOnStartup) {
            requestNativeAudioPermission();
          }
        } else if (settings.autoSyncOnStartup) {
          const synced = await syncSavedMusicFolders(false);
          if (!cancelled && synced.entries.length > 0) {
            await ingestScannedEntries(synced.entries);
          }
        }

        await refreshPermissionStatus();
      } catch {
        if (!cancelled) setStatusMessage('Ready');
      }
    };

    void bootstrap();

    registerLaunchQueueAudioConsumer((entries) => {
      void ingestScannedEntries(entries).then((added) => {
        if (added.length > 0) {
          void playTrack(added[0]);
        }
      });
    });

    return () => {
      cancelled = true;
      removeNativeListener();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const playNext = useCallback(
    (autoAdvance: boolean) => {
      const pool = filteredTracks.length > 0 ? filteredTracks : tracks;
      if (pool.length === 0) return;

      if (autoAdvance && settings.repeatMode === 'one' && currentTrack) {
        const audio = audioRef.current;
        if (audio) {
          audio.currentTime = 0;
          setElapsedMs(0);
          lastEmittedCueRef.current = Number.MIN_SAFE_INTEGER;
          evaluateLyricsSync(0, currentTrack.cues);
          void audio.play();
          setIsPlaying(true);
        }
        return;
      }

      if (!currentTrack) {
        void playTrack(pool[0]);
        return;
      }

      const currentIdx = pool.findIndex((t) => t.id === currentTrack.id);
      let nextIdx = currentIdx + 1;

      if (settings.isShuffle && pool.length > 1) {
        do {
          nextIdx = Math.floor(Math.random() * pool.length);
        } while (nextIdx === currentIdx);
      } else if (nextIdx >= pool.length) {
        if (autoAdvance && settings.repeatMode === 'off') {
          if (audioRef.current) {
            audioRef.current.pause();
            audioRef.current.currentTime = 0;
          }
          setIsPlaying(false);
          setElapsedMs(0);
          lastEmittedCueRef.current = Number.MIN_SAFE_INTEGER;
          evaluateLyricsSync(0, currentTrack.cues);
          return;
        }
        nextIdx = 0;
      }

      void playTrack(pool[nextIdx]);
    },
    [
      currentTrack,
      evaluateLyricsSync,
      filteredTracks,
      playTrack,
      settings.isShuffle,
      settings.repeatMode,
      tracks,
    ]
  );

  const playPrevious = useCallback(() => {
    const audio = audioRef.current;
    if (audio && audio.currentTime > 3 && currentTrack) {
      audio.currentTime = 0;
      setElapsedMs(0);
      lastEmittedCueRef.current = Number.MIN_SAFE_INTEGER;
      evaluateLyricsSync(0, currentTrack.cues);
      return;
    }

    const pool = filteredTracks.length > 0 ? filteredTracks : tracks;
    if (pool.length === 0) return;
    if (!currentTrack) {
      void playTrack(pool[0]);
      return;
    }

    const idx = pool.findIndex((t) => t.id === currentTrack.id);
    const prevIdx = idx <= 0 ? pool.length - 1 : idx - 1;
    void playTrack(pool[prevIdx]);
  }, [currentTrack, evaluateLyricsSync, filteredTracks, playTrack, tracks]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onEnded = () => playNext(true);
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);

    audio.addEventListener('ended', onEnded);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    return () => {
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
    };
  }, [playNext]);

  const togglePlayPause = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;

    if (!currentTrack) {
      const pool = filteredTracks.length > 0 ? filteredTracks : tracks;
      if (pool.length > 0) void playTrack(pool[0]);
      return;
    }

    if (audio.paused) {
      ensureDspInitialized();
      void audio.play();
    } else {
      audio.pause();
    }
  }, [currentTrack, ensureDspInitialized, filteredTracks, playTrack, tracks]);

  const seekToMs = useCallback(
    (ms: number) => {
      const audio = audioRef.current;
      if (!audio || !currentTrack) return;
      const clamped = Math.max(0, Math.min(ms, durationMs));
      audio.currentTime = clamped / 1000;
      setElapsedMs(clamped);
      lastEmittedCueRef.current = Number.MIN_SAFE_INTEGER;
      evaluateLyricsSync(clamped, currentTrack.cues);
    },
    [currentTrack, durationMs, evaluateLyricsSync]
  );

  // Sync Android Lock Screen & Notification Shade MediaSession
  useEffect(() => {
    syncAndroidMediaSession(currentTrack, isPlaying, {
      onPlay: togglePlayPause,
      onPause: togglePlayPause,
      onPrevious: playPrevious,
      onNext: () => playNext(false),
      onSeekTo: seekToMs,
    });
  }, [currentTrack, isPlaying, playNext, playPrevious, seekToMs, togglePlayPause]);

  const handleAddFolderClick = useCallback(async () => {
    await ensurePersistentStoragePermission();

    const pickerWin = window as Window & {
      showDirectoryPicker?: (opts?: {
        mode?: 'read' | 'readwrite';
        startIn?: string;
      }) => Promise<FileSystemDirectoryHandle>;
    };

    if (typeof pickerWin.showDirectoryPicker === 'function') {
      try {
        const dirHandle = await pickerWin.showDirectoryPicker({
          mode: 'read',
          startIn: 'music',
        });
        await saveDirectoryHandleToDb(dirHandle);
        setStatusMessage(`Scanning "${dirHandle.name}"...`);
        const entries = await scanDirectoryHandleRecursively(dirHandle);
        await ingestScannedEntries(entries);
        await refreshPermissionStatus();
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        // Fallback for Android browsers or iframes that restrict showDirectoryPicker
      }
    }

    folderInputRef.current?.click();
  }, [ingestScannedEntries, refreshPermissionStatus]);

  const handleAddFilesClick = useCallback(async () => {
    await ensurePersistentStoragePermission();
    await refreshPermissionStatus();
    filesInputRef.current?.click();
  }, [refreshPermissionStatus]);

  const handleSyncAllPermissionsAndMusic = useCallback(async () => {
    if (isNativeAndroidApp()) {
      if (hasNativeAudioPermission()) {
        await syncNativeAndroidMediaStore();
      } else {
        requestNativeAudioPermission();
      }
      await refreshPermissionStatus();
      return;
    }

    await ensurePersistentStoragePermission();
    const synced = await syncSavedMusicFolders(true);
    await refreshPermissionStatus();

    if (synced.entries.length > 0) {
      await ingestScannedEntries(synced.entries);
      return;
    }

    await handleAddFolderClick();
  }, [handleAddFolderClick, ingestScannedEntries, refreshPermissionStatus, syncNativeAndroidMediaStore]);

  const handleRequestPersistentStorage = useCallback(async () => {
    const granted = await ensurePersistentStoragePermission();
    setStatusMessage(
      granted
        ? 'Persistent offline audio storage granted'
        : 'Standard browser storage active'
    );
    await refreshPermissionStatus();
  }, [refreshPermissionStatus]);

  const toggleFavorite = useCallback((track: TrackItem) => {
    const updated = { ...track, isFavorite: !track.isFavorite };
    setTracks((prev) => prev.map((t) => (t.id === track.id ? updated : t)));
    void updateTrackMetadataInDb(updated);
  }, []);

  const handleCreatePlaylist = useCallback((name: string, initialTrackId?: string) => {
    const id = `pl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const pl: Playlist = {
      id,
      name,
      trackIds: initialTrackId ? [initialTrackId] : [],
      createdAtUtc: Date.now(),
    };
    setPlaylists((prev) => [...prev, pl]);
    setSelectedPlaylistId(id);
    void upsertPlaylistInDb(pl);
    setStatusMessage(`Created playlist "${name}"`);
  }, []);

  const handleDeletePlaylist = useCallback(
    (playlistId: string) => {
      setPlaylists((prev) => {
        const remaining = prev.filter((p) => p.id !== playlistId);
        if (selectedPlaylistId === playlistId) {
          setSelectedPlaylistId(remaining[0]?.id ?? null);
        }
        return remaining;
      });
      void deletePlaylistFromDb(playlistId);
    },
    [selectedPlaylistId]
  );

  const handleToggleTrackInPlaylist = useCallback((playlistId: string, trackId: string) => {
    setPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        const exists = pl.trackIds.includes(trackId);
        const updated: Playlist = {
          ...pl,
          trackIds: exists
            ? pl.trackIds.filter((id) => id !== trackId)
            : [...pl.trackIds, trackId],
        };
        void upsertPlaylistInDb(updated);
        return updated;
      })
    );
  }, []);

  const handleDeleteTrack = useCallback(
    async (trackId: string) => {
      await deleteTrackFromDb(trackId);
      setTracks((prev) => prev.filter((t) => t.id !== trackId));
      setPlaylists((prev) =>
        prev.map((pl) => {
          if (!pl.trackIds.includes(trackId)) return pl;
          const updated = { ...pl, trackIds: pl.trackIds.filter((id) => id !== trackId) };
          void upsertPlaylistInDb(updated);
          return updated;
        })
      );
      if (currentTrackId === trackId) {
        audioRef.current?.pause();
        setCurrentTrackId(null);
        setIsPlaying(false);
        setElapsedMs(0);
        setActiveLyricIndex(-1);
      }
    },
    [currentTrackId]
  );

  const handleSaveTrackLrc = useCallback(
    (trackId: string, rawTypedLyrics: string, downloadFile = false) => {
      const target = tracks.find((t) => t.id === trackId);
      if (!target) return;

      const trimmed = rawTypedLyrics.trim();
      const lrcContent = trimmed
        ? buildLrcContent(trimmed, {
            title: target.title,
            artist: target.artist,
            durationMs:
              target.id === currentTrackId && durationMs > 0
                ? durationMs
                : target.durationMs,
          })
        : null;
      const lrcFileName = lrcContent ? getSuggestedLrcFileName(target.fileName) : null;
      const cues = parseLrcText(lrcContent);

      const updated: TrackItem = {
        ...target,
        lrcFileName,
        lrcContent,
        cues,
      };

      setTracks((prev) => prev.map((t) => (t.id === trackId ? updated : t)));
      void updateTrackMetadataInDb(updated);

      if (target.id === currentTrackId) {
        const audio = audioRef.current;
        const posMs = audio ? Math.round(audio.currentTime * 1000) : elapsedMs;
        lastEmittedCueRef.current = Number.MIN_SAFE_INTEGER;
        evaluateLyricsSync(posMs, cues);
      }

      if (downloadFile && lrcContent && lrcFileName) {
        const lrcBlob = new Blob([lrcContent], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(lrcBlob);
        const link = document.createElement('a');
        link.href = url;
        link.download = lrcFileName;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        setStatusMessage(`Exported ${lrcFileName}`);
      } else {
        setStatusMessage(
          lrcFileName ? `Saved synced lyrics (${lrcFileName})` : 'Cleared track lyrics'
        );
      }
    },
    [currentTrackId, durationMs, elapsedMs, evaluateLyricsSync, tracks]
  );

  const handleClearLibrary = useCallback(async () => {
    await clearAllTracksFromDb();
    await clearDirectoryHandlesFromDb();
    audioRef.current?.pause();
    setTracks([]);
    setCurrentTrackId(null);
    setIsPlaying(false);
    setElapsedMs(0);
    setActiveLyricIndex(-1);
    setSettings((prev) => ({ ...prev, folderNames: [] }));
    setStatusMessage('Library cleared');
    await refreshPermissionStatus();
  }, [refreshPermissionStatus]);

  const cycleRepeat = useCallback(() => {
    setSettings((prev) => {
      const next: RepeatMode =
        prev.repeatMode === 'off' ? 'all' : prev.repeatMode === 'all' ? 'one' : 'off';
      return { ...prev, repeatMode: next };
    });
  }, []);

  const toggleTheme = useCallback(() => {
    setSettings((prev) => ({ ...prev, theme: getNextTheme(prev.theme) }));
  }, []);

  const selectTheme = useCallback((theme: ThemeMode) => {
    setSettings((prev) => ({ ...prev, theme }));
  }, []);

  const toggleGgnField = useCallback(() => {
    setSettings((prev) => {
      const next = !prev.ggnFieldEnabled;
      const dsp = ensureDspInitialized();
      dsp?.setEffects({
        fieldEnabled: next,
        spatialEnabled: prev.ggnSpatialEnabled,
      });
      setStatusMessage(next ? 'GGN Field Effect: ON' : 'GGN Field Effect: OFF');
      return { ...prev, ggnFieldEnabled: next };
    });
  }, [ensureDspInitialized]);

  const toggleGgnSpatial = useCallback(() => {
    setSettings((prev) => {
      const next = !prev.ggnSpatialEnabled;
      const dsp = ensureDspInitialized();
      dsp?.setEffects({
        fieldEnabled: prev.ggnFieldEnabled,
        spatialEnabled: next,
      });
      setStatusMessage(next ? 'GGN Spatial: ON' : 'GGN Spatial: OFF');
      return { ...prev, ggnSpatialEnabled: next };
    });
  }, [ensureDspInitialized]);

  const isLight = isLightSurface(settings.theme);

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={async (e) => {
        e.preventDefault();
        setIsDragOver(false);
        const entries = await scanDataTransferRecursively(e.dataTransfer);
        if (entries.length > 0) {
          void ingestScannedEntries(entries);
        }
      }}
      className={`w-screen h-[100dvh] flex flex-col relative overflow-hidden transition-colors duration-500 ${
        isLight
          ? 'bg-gradient-to-br from-[#E4EBFA] via-[#EEF3FC] to-[#DFE7FA] text-slate-900'
          : 'bg-[#070B14] text-white'
      }`}
    >
      {/* Ambient Adaptive Album Art Glow Backdrop */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <div
          style={
            artworkPalette
              ? {
                  backgroundColor: rgbCss(
                    artworkPalette.primary,
                    isLight ? 0.22 : 0.45
                  ),
                }
              : undefined
          }
          className="absolute -top-24 -left-20 w-[420px] h-[420px] rounded-full bg-indigo-600/35 blur-[110px] transition-colors duration-700"
        />
        <div
          style={
            artworkPalette
              ? {
                  backgroundColor: rgbCss(
                    artworkPalette.secondary,
                    isLight ? 0.20 : 0.38
                  ),
                }
              : undefined
          }
          className="absolute -bottom-24 -right-20 w-[460px] h-[460px] rounded-full bg-cyan-500/25 blur-[120px] transition-colors duration-700"
        />
      </div>

      {/* Hidden Mobile MP3 & Folder Inputs */}
      <input
        ref={folderInputRef}
        type="file"
        webkitdirectory=""
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) {
            void ingestScannedEntries(fromFileList(e.target.files));
          }
          e.target.value = '';
        }}
      />
      <input
        ref={filesInputRef}
        type="file"
        accept=".mp3,.flac,.wav,.m4a,.aac,.ogg,.opus,.lrc,audio/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) {
            void ingestScannedEntries(fromFileList(e.target.files)).then((added) => {
              if (!currentTrack && added.length > 0) {
                void playTrack(added[0]);
              }
            });
          }
          e.target.value = '';
        }}
      />

      {/* Drag-and-drop overlay */}
      {isDragOver && (
        <div className="fixed inset-0 z-50 bg-indigo-600/25 backdrop-blur-sm border-2 border-dashed border-indigo-400 flex items-center justify-center pointer-events-none p-4">
          <div className="px-6 py-4 rounded-2xl bg-[#10162B]/95 text-white text-sm font-semibold shadow-2xl border border-white/15 text-center">
            Drop MP3, audio &amp; matching .lrc files to index
          </div>
        </div>
      )}

      <UnifiedPlayer
        allTracks={tracks}
        tracks={filteredTracks}
        currentTrack={currentTrack}
        artworkPalette={artworkPalette}
        activeLyricIndex={activeLyricIndex}
        isPlaying={isPlaying}
        elapsedMs={elapsedMs}
        durationMs={durationMs}
        volume={settings.volume}
        isMuted={settings.isMuted}
        isShuffle={settings.isShuffle}
        repeatMode={settings.repeatMode}
        theme={settings.theme}
        activeTab={activeTab}
        libraryFilter={libraryFilter}
        playlists={playlists}
        selectedPlaylistId={selectedPlaylistId}
        searchQuery={searchQuery}
        folderNames={settings.folderNames}
        statusMessage={statusMessage}
        ggnFieldEnabled={settings.ggnFieldEnabled}
        ggnSpatialEnabled={settings.ggnSpatialEnabled}
        autoSyncOnStartup={settings.autoSyncOnStartup}
        keepScreenAwake={settings.keepScreenAwake}
        permissionStatus={permissionStatus}
        isOnline={isOnline}
        pwaInstallable={pwaInstall.isInstallable}
        pwaIsIOS={pwaInstall.isIOS}
        pwaIsInstalled={pwaInstall.isInstalled}
        onInstallPwa={() => void pwaInstall.install()}
        onSelectTab={setActiveTab}
        onSelectLibraryFilter={setLibraryFilter}
        onSelectPlaylist={setSelectedPlaylistId}
        onCreatePlaylist={handleCreatePlaylist}
        onDeletePlaylist={handleDeletePlaylist}
        onToggleTrackInPlaylist={handleToggleTrackInPlaylist}
        onSearchChange={setSearchQuery}
        onAddFolderClick={() => void handleAddFolderClick()}
        onAddFilesClick={() => void handleAddFilesClick()}
        onSyncAllPermissionsAndMusic={() => void handleSyncAllPermissionsAndMusic()}
        onRequestPersistentStorage={() => void handleRequestPersistentStorage()}
        onOpenAndroidAppSettings={openNativeAppSettings}
        onSelectTheme={selectTheme}
        onToggleTheme={toggleTheme}
        onToggleGgnField={toggleGgnField}
        onToggleGgnSpatial={toggleGgnSpatial}
        onToggleAutoSyncStartup={() =>
          setSettings((p) => ({ ...p, autoSyncOnStartup: !p.autoSyncOnStartup }))
        }
        onToggleKeepScreenAwake={() =>
          setSettings((p) => ({ ...p, keepScreenAwake: !p.keepScreenAwake }))
        }
        onPlayTrack={(t) => void playTrack(t)}
        onToggleFavorite={toggleFavorite}
        onTogglePlayPause={togglePlayPause}
        onPrevious={playPrevious}
        onNext={() => playNext(false)}
        onToggleShuffle={() => setSettings((p) => ({ ...p, isShuffle: !p.isShuffle }))}
        onCycleRepeat={cycleRepeat}
        onSeekMs={seekToMs}
        onSeekDragStart={() => {
          isSeekingRef.current = true;
        }}
        onSeekDragEnd={(ms) => {
          isSeekingRef.current = false;
          seekToMs(ms);
        }}
        onVolumeChange={(v) =>
          setSettings((p) => ({ ...p, volume: v, isMuted: v > 0 ? false : p.isMuted }))
        }
        onToggleMute={() => setSettings((p) => ({ ...p, isMuted: !p.isMuted }))}
        onDeleteTrack={(id) => void handleDeleteTrack(id)}
        onClearLibrary={() => void handleClearLibrary()}
        onSaveTrackLrc={handleSaveTrackLrc}
      />
    </div>
  );
}
