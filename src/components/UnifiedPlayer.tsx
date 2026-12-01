import React, { useState } from 'react';
import {
  Check,
  Download,
  FolderPlus,
  Heart,
  ListMusic,
  ListPlus,
  Moon,
  Music,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Repeat1,
  Search,
  Settings,
  ShieldCheck,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Smartphone,
  Sun,
  Trash2,
  Usb,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { rgbCss, type ArtworkPalette } from '../engine/artworkColors';
import type { AndroidPermissionStatus } from '../engine/androidMediaAccess';
import { formatTimeMs } from '../engine/lrcParser';
import { isLightSurface, THEME_OPTIONS } from '../engine/themes';
import type {
  AppTab,
  LibraryFilter,
  Playlist,
  RepeatMode,
  ThemeMode,
  TrackItem,
} from '../types/player';
import { SyncedLyricsView } from './SyncedLyricsView';

interface UnifiedPlayerProps {
  allTracks: TrackItem[];
  tracks: TrackItem[];
  currentTrack: TrackItem | null;
  artworkPalette: ArtworkPalette | null;
  activeLyricIndex: number;
  isPlaying: boolean;
  elapsedMs: number;
  durationMs: number;
  volume: number;
  isMuted: boolean;
  isShuffle: boolean;
  repeatMode: RepeatMode;
  theme: ThemeMode;
  activeTab: AppTab;
  libraryFilter: LibraryFilter;
  playlists: Playlist[];
  selectedPlaylistId: string | null;
  searchQuery: string;
  folderNames: string[];
  statusMessage: string;
  ggnFieldEnabled: boolean;
  ggnSpatialEnabled: boolean;
  autoSyncOnStartup: boolean;
  keepScreenAwake: boolean;
  permissionStatus: AndroidPermissionStatus;
  isOnline: boolean;
  pwaInstallable: boolean;
  pwaIsIOS: boolean;
  pwaIsInstalled: boolean;
  onInstallPwa: () => void;
  onSelectTab: (tab: AppTab) => void;
  onSelectLibraryFilter: (filter: LibraryFilter) => void;
  onSelectPlaylist: (playlistId: string) => void;
  onCreatePlaylist: (name: string, initialTrackId?: string) => void;
  onDeletePlaylist: (playlistId: string) => void;
  onToggleTrackInPlaylist: (playlistId: string, trackId: string) => void;
  onSearchChange: (q: string) => void;
  onAddFolderClick: () => void;
  onAddFilesClick: () => void;
  onSyncAllPermissionsAndMusic: () => void;
  onRequestPersistentStorage: () => void;
  onOpenAndroidAppSettings: () => void;
  onSelectTheme: (theme: ThemeMode) => void;
  onToggleTheme: () => void;
  onToggleGgnField: () => void;
  onToggleGgnSpatial: () => void;
  onToggleAutoSyncStartup: () => void;
  onToggleKeepScreenAwake: () => void;
  onPlayTrack: (track: TrackItem) => void;
  onToggleFavorite: (track: TrackItem) => void;
  onTogglePlayPause: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onSeekMs: (ms: number) => void;
  onSeekDragStart: () => void;
  onSeekDragEnd: (ms: number) => void;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onDeleteTrack: (trackId: string) => void;
  onClearLibrary: () => void;
  onSaveTrackLrc: (trackId: string, rawTypedLyrics: string, downloadFile?: boolean) => void;
}

export const UnifiedPlayer: React.FC<UnifiedPlayerProps> = ({
  allTracks,
  tracks,
  currentTrack,
  artworkPalette,
  activeLyricIndex,
  isPlaying,
  elapsedMs,
  durationMs,
  volume,
  isMuted,
  isShuffle,
  repeatMode,
  theme,
  activeTab,
  libraryFilter,
  playlists,
  selectedPlaylistId,
  searchQuery,
  folderNames,
  statusMessage,
  ggnFieldEnabled,
  ggnSpatialEnabled,
  autoSyncOnStartup,
  keepScreenAwake,
  permissionStatus,
  isOnline,
  pwaInstallable,
  pwaIsIOS,
  pwaIsInstalled,
  onInstallPwa,
  onSelectTab,
  onSelectLibraryFilter,
  onSelectPlaylist,
  onCreatePlaylist,
  onDeletePlaylist,
  onToggleTrackInPlaylist,
  onSearchChange,
  onAddFolderClick,
  onAddFilesClick,
  onSyncAllPermissionsAndMusic,
  onRequestPersistentStorage,
  onOpenAndroidAppSettings,
  onSelectTheme,
  onToggleTheme,
  onToggleGgnField,
  onToggleGgnSpatial,
  onToggleAutoSyncStartup,
  onToggleKeepScreenAwake,
  onPlayTrack,
  onToggleFavorite,
  onTogglePlayPause,
  onPrevious,
  onNext,
  onToggleShuffle,
  onCycleRepeat,
  onSeekMs,
  onSeekDragStart,
  onSeekDragEnd,
  onVolumeChange,
  onToggleMute,
  onDeleteTrack,
  onClearLibrary,
  onSaveTrackLrc,
}) => {
  const [showQueueDrawer, setShowQueueDrawer] = useState(false);
  const [showAudioControls, setShowAudioControls] = useState(false);
  const [showIOSInstallGuide, setShowIOSInstallGuide] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [playlistPickerTrackId, setPlaylistPickerTrackId] = useState<string | null>(null);
  const [inlinePlaylistName, setInlinePlaylistName] = useState('');
  const [showPlaylistAddModal, setShowPlaylistAddModal] = useState(false);

  const isLight = isLightSurface(theme);
  const safeDuration = Math.max(1, durationMs);
  const clampedElapsed = Math.min(elapsedMs, safeDuration);
  const remainingMs = Math.max(0, safeDuration - clampedElapsed);
  const progressPct = Math.min(100, Math.max(0, (clampedElapsed / safeDuration) * 100));
  const effectiveVolume = isMuted ? 0 : volume;
  const volPct = Math.round(effectiveVolume * 100);

  const selectedPlaylist = playlists.find((p) => p.id === selectedPlaylistId) ?? null;

  // Surface tokens for Dark Translucent & Light themes
  const shellSurfaceClass = isLight
    ? 'bg-white/75 backdrop-blur-2xl border-slate-900/10 text-slate-900 shadow-[0_20px_60px_rgba(15,23,42,0.10)]'
    : 'bg-[#0B1020]/62 backdrop-blur-2xl border-white/15 text-white shadow-[0_24px_70px_rgba(0,0,0,0.62)]';

  const cardSurfaceClass = isLight
    ? 'bg-white/70 border-slate-900/10 text-slate-900'
    : 'bg-white/[0.06] border-white/12 text-white';

  const subtleButtonClass = isLight
    ? 'bg-slate-900/[0.05] hover:bg-slate-900/[0.10] text-slate-800 border-slate-900/10'
    : 'bg-white/[0.08] hover:bg-white/[0.14] text-white border-white/12';

  const activeFillColor = artworkPalette
    ? isLight
      ? rgbCss(artworkPalette.accentOnLight, 0.95)
      : rgbCss(artworkPalette.accentOnDark, 0.95)
    : '#6366F1';

  const inactiveTrackColor = isLight ? 'rgba(15,23,42,0.16)' : 'rgba(255,255,255,0.20)';

  const handleCreatePlaylistSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newPlaylistName.trim();
    if (!trimmed) return;
    onCreatePlaylist(trimmed);
    setNewPlaylistName('');
  };

  // Reusable Track List Renderer (used in Mobile Library/Playlists AND Desktop Right Column)
  const renderLibraryPanel = (forPlaylistsTab = false) => {
    const displayedTracks = forPlaylistsTab
      ? selectedPlaylist
        ? selectedPlaylist.trackIds
            .map((id) => allTracks.find((t) => t.id === id))
            .filter((t): t is TrackItem => Boolean(t))
        : []
      : tracks;

    return (
      <div className="flex-1 min-h-0 flex flex-col">
        {/* Playlist Builder Header when in Playlists tab */}
        {forPlaylistsTab ? (
          <div className="px-4 pt-3 pb-2 space-y-2.5 shrink-0 border-b border-slate-900/10 dark:border-white/10">
            <form onSubmit={handleCreatePlaylistSubmit} className="flex gap-2">
              <input
                type="text"
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                placeholder="New playlist name..."
                className={`flex-1 min-h-[44px] px-3.5 rounded-xl text-sm outline-none border ${
                  isLight
                    ? 'bg-white/90 border-slate-900/12 text-slate-900 placeholder:text-slate-400'
                    : 'bg-white/[0.08] border-white/15 text-white placeholder:text-white/40'
                }`}
              />
              <button
                type="submit"
                className="min-h-[44px] px-4 rounded-xl text-sm font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shrink-0 transition"
              >
                Create
              </button>
            </form>

            {playlists.length > 0 && (
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                {playlists.map((pl) => {
                  const activePl = selectedPlaylistId === pl.id;
                  return (
                    <div
                      key={pl.id}
                      className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold flex items-center gap-2 shrink-0 border transition ${
                        activePl
                          ? 'bg-indigo-600 text-white border-transparent'
                          : subtleButtonClass
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectPlaylist(pl.id)}
                        className="truncate max-w-[140px] whitespace-nowrap py-1"
                      >
                        {pl.name} ({pl.trackIds.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeletePlaylist(pl.id)}
                        aria-label={`Delete ${pl.name}`}
                        className="opacity-70 hover:opacity-100 p-1"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {selectedPlaylist && (
              <div className="flex items-center justify-between pt-1">
                <span className="text-xs font-medium opacity-70 truncate">
                  {selectedPlaylist.name} · {displayedTracks.length} track(s)
                </span>
                <button
                  type="button"
                  onClick={() => setShowPlaylistAddModal((v) => !v)}
                  className="min-h-[36px] px-3 rounded-lg text-xs font-semibold text-indigo-500 dark:text-indigo-300 hover:bg-indigo-500/10 whitespace-nowrap"
                >
                  {showPlaylistAddModal ? 'Done' : '+ Add Songs'}
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="px-4 pt-3 pb-2 space-y-2.5 shrink-0 border-b border-slate-900/10 dark:border-white/10">
            {/* Search & Fetch Controls */}
            <div className="flex items-center gap-2">
              <div
                className={`flex-1 min-h-[44px] rounded-xl px-3 flex items-center gap-2 border ${
                  isLight
                    ? 'bg-white/90 border-slate-900/12 text-slate-900'
                    : 'bg-white/[0.08] border-white/15 text-white'
                }`}
              >
                <Search className="w-4 h-4 opacity-55 shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder="Search songs or artists..."
                  className="w-full bg-transparent text-sm outline-none placeholder:opacity-50"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => onSearchChange('')}
                    aria-label="Clear search"
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center opacity-60 hover:opacity-100"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={onAddFilesClick}
                title="Fetch MP3 files from phone"
                className="min-h-[44px] px-3.5 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white flex items-center gap-1.5 shrink-0 whitespace-nowrap transition active:scale-[0.98]"
              >
                <Plus className="w-4 h-4" />
                <span>Fetch MP3s</span>
              </button>
            </div>

            {/* Filter Segmented Control + Folder Sync */}
            <div className="flex items-center justify-between gap-2">
              <div
                className={`flex items-center gap-1 p-1 rounded-xl border ${
                  isLight
                    ? 'bg-slate-900/[0.04] border-slate-900/10'
                    : 'bg-white/[0.05] border-white/10'
                }`}
              >
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'recent', label: 'Recent' },
                    { id: 'favorites', label: 'Favorites' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => onSelectLibraryFilter(tab.id)}
                    className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                      libraryFilter === tab.id
                        ? isLight
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'bg-white/15 text-white shadow-sm'
                        : 'opacity-65 hover:opacity-100'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={onAddFolderClick}
                title="Link music folder for auto-sync"
                className={`min-h-[40px] px-3 rounded-xl text-xs font-medium flex items-center gap-1.5 border whitespace-nowrap shrink-0 transition ${subtleButtonClass}`}
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>Folder</span>
              </button>
            </div>
          </div>
        )}

        {/* Track List or Playlist Picker */}
        {forPlaylistsTab && selectedPlaylist && showPlaylistAddModal ? (
          <div className="flex-1 min-h-0 overflow-y-auto melody-scroll p-3 space-y-1.5">
            {allTracks.length === 0 ? (
              <div className="text-center py-10 text-sm opacity-60">
                Fetch MP3 songs in Library first.
              </div>
            ) : (
              allTracks.map((track) => {
                const inPlaylist = selectedPlaylist.trackIds.includes(track.id);
                return (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => onToggleTrackInPlaylist(selectedPlaylist.id, track.id)}
                    className={`w-full min-h-[54px] px-3 py-2 rounded-xl flex items-center gap-3 text-left transition ${
                      inPlaylist
                        ? isLight
                          ? 'bg-indigo-50 border border-indigo-200 text-slate-900'
                          : 'bg-indigo-500/20 border border-indigo-400/30 text-white'
                        : isLight
                          ? 'hover:bg-slate-900/5 border border-transparent'
                          : 'hover:bg-white/[0.07] border border-transparent'
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-md flex items-center justify-center border shrink-0 ${
                        inPlaylist
                          ? 'bg-indigo-600 border-indigo-600 text-white'
                          : isLight
                            ? 'border-slate-300'
                            : 'border-white/30'
                      }`}
                    >
                      {inPlaylist && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold truncate">{track.title}</div>
                      <div className="text-xs opacity-60 truncate">{track.artist}</div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        ) : displayedTracks.length === 0 ? (
          <div className="flex-1 min-h-0 flex flex-col items-center justify-center text-center px-6 py-8">
            <Music className="w-10 h-10 opacity-30 mb-3" />
            <p className="text-sm font-semibold mb-1">
              {forPlaylistsTab
                ? selectedPlaylist
                  ? 'This playlist has no songs'
                  : 'Create a playlist above'
                : allTracks.length === 0
                  ? 'Your mobile library is empty'
                  : 'No matching tracks'}
            </p>
            <p className="text-xs opacity-60 max-w-xs mb-4">
              {forPlaylistsTab && selectedPlaylist
                ? 'Tap "+ Add Songs" to add tracks from your library.'
                : 'Fetch MP3 files from your Android storage or pick your Music folder.'}
            </p>
            {!forPlaylistsTab && allTracks.length === 0 && (
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={onAddFilesClick}
                  className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-md"
                >
                  Fetch Phone MP3s
                </button>
                <button
                  type="button"
                  onClick={onAddFolderClick}
                  className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold border ${subtleButtonClass}`}
                >
                  Select Music Folder
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto melody-scroll p-3 space-y-1">
            {displayedTracks.map((track) => {
              const active = currentTrack?.id === track.id;
              const pickerOpen = playlistPickerTrackId === track.id;
              return (
                <div key={track.id} className="relative">
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => onPlayTrack(track)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onPlayTrack(track);
                      }
                    }}
                    className={`min-h-[60px] px-3 py-2 rounded-2xl flex items-center gap-3 cursor-pointer transition border ${
                      active
                        ? 'bg-indigo-600 border-indigo-500 text-white shadow-md'
                        : isLight
                          ? 'border-transparent hover:bg-slate-900/[0.05]'
                          : 'border-transparent hover:bg-white/[0.07]'
                    }`}
                  >
                    {track.artworkDataUrl ? (
                      <img
                        src={track.artworkDataUrl}
                        alt={track.title}
                        referrerPolicy="no-referrer"
                        className="w-11 h-11 rounded-xl object-cover shrink-0 shadow-sm"
                      />
                    ) : (
                      <div
                        className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                          active
                            ? 'bg-white/20 text-white'
                            : isLight
                              ? 'bg-slate-900/10 text-slate-700'
                              : 'bg-white/10 text-white/80'
                        }`}
                      >
                        <Music className="w-5 h-5" />
                      </div>
                    )}

                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold truncate leading-tight">
                        {track.title}
                      </div>
                      <div
                        className={`text-xs truncate mt-0.5 flex items-center gap-1.5 ${
                          active ? 'text-indigo-100' : 'opacity-60'
                        }`}
                      >
                        <span className="truncate">{track.artist}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-tabular shrink-0">
                          {formatTimeMs(track.durationMs)}
                        </span>
                        {track.cues.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="shrink-0">LRC</span>
                          </>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(track);
                      }}
                      aria-label="Toggle favorite"
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl shrink-0 hover:bg-black/10"
                    >
                      <Heart
                        className={`w-4 h-4 ${
                          track.isFavorite
                            ? 'fill-rose-500 text-rose-500'
                            : active
                              ? 'text-white/75'
                              : 'opacity-45'
                        }`}
                      />
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setPlaylistPickerTrackId(pickerOpen ? null : track.id);
                      }}
                      aria-label="Add to playlist"
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl shrink-0 hover:bg-black/10"
                    >
                      <ListPlus className="w-4 h-4 opacity-75" />
                    </button>
                  </div>

                  {pickerOpen && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className={`mt-1 mb-2 mx-1 p-3 rounded-2xl border text-xs space-y-2 z-30 ${
                        isLight
                          ? 'bg-white border-slate-200 text-slate-900 shadow-lg'
                          : 'bg-[#10172B] border-white/15 text-white shadow-2xl'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold opacity-75">Playlist &amp; Track Actions</span>
                        <button
                          type="button"
                          onClick={() => {
                            if (forPlaylistsTab && selectedPlaylist) {
                              onToggleTrackInPlaylist(selectedPlaylist.id, track.id);
                            } else {
                              onDeleteTrack(track.id);
                            }
                            setPlaylistPickerTrackId(null);
                          }}
                          className="min-h-[36px] px-2.5 rounded-lg text-rose-500 hover:bg-rose-500/10 font-medium flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>
                            {forPlaylistsTab && selectedPlaylist ? 'Remove' : 'Delete Track'}
                          </span>
                        </button>
                      </div>

                      {playlists.map((pl) => {
                        const inPl = pl.trackIds.includes(track.id);
                        return (
                          <button
                            key={pl.id}
                            type="button"
                            onClick={() => onToggleTrackInPlaylist(pl.id, track.id)}
                            className={`w-full min-h-[40px] px-2.5 py-1.5 rounded-xl flex items-center justify-between text-left ${
                              isLight ? 'hover:bg-slate-100' : 'hover:bg-white/10'
                            }`}
                          >
                            <span className="truncate">{pl.name}</span>
                            {inPl && <Check className="w-4 h-4 text-emerald-500 shrink-0" />}
                          </button>
                        );
                      })}

                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const trimmed = inlinePlaylistName.trim();
                          if (!trimmed) return;
                          onCreatePlaylist(trimmed, track.id);
                          setInlinePlaylistName('');
                          setPlaylistPickerTrackId(null);
                        }}
                        className="flex gap-1.5 pt-1"
                      >
                        <input
                          type="text"
                          value={inlinePlaylistName}
                          onChange={(e) => setInlinePlaylistName(e.target.value)}
                          placeholder="New playlist..."
                          className={`flex-1 min-h-[40px] px-2.5 rounded-xl text-xs outline-none border ${
                            isLight
                              ? 'bg-slate-50 border-slate-200 text-slate-900'
                              : 'bg-white/10 border-white/15 text-white'
                          }`}
                        />
                        <button
                          type="submit"
                          className="min-h-[40px] px-3 rounded-xl text-xs font-semibold bg-indigo-600 text-white"
                        >
                          Add
                        </button>
                      </form>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  // Reusable Settings & Android Permissions View
  const renderSettingsPanel = () => (
    <div className="flex-1 min-h-0 overflow-y-auto melody-scroll p-4 sm:p-6 space-y-6">
      {/* Brand Logo Showcase (adapts automatically between Light & Dark Translucent themes) */}
      <div className={`rounded-2xl border px-5 py-4 flex items-center justify-center ${cardSurfaceClass}`}>
        <img
          src={
            isLight
              ? '/assets/beatsnetcher-logo-light.png'
              : '/assets/beatsnetcher-logo-dark.png'
          }
          alt="BeatSnetcher"
          referrerPolicy="no-referrer"
          className="h-24 w-auto object-contain select-none"
        />
      </div>

      {/* Theme Selection: Dark Translucent & Light */}
      <section className="space-y-2.5">
        <h2 className="text-sm font-bold tracking-tight">Theme</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {THEME_OPTIONS.map((opt) => {
            const selected = (theme === 'light' ? 'light' : 'translucent') === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onSelectTheme(opt.id)}
                className={`min-h-[60px] p-3.5 rounded-2xl border text-left transition flex items-center justify-between gap-3 ${
                  selected
                    ? 'bg-indigo-600 border-indigo-500 text-white shadow-md'
                    : cardSurfaceClass
                }`}
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold">{opt.label}</div>
                  <div className={`text-xs mt-0.5 ${selected ? 'text-indigo-100' : 'opacity-65'}`}>
                    {opt.subtitle}
                  </div>
                </div>
                {opt.id === 'light' ? (
                  <Sun className="w-5 h-5 shrink-0" />
                ) : (
                  <Moon className="w-5 h-5 shrink-0" />
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* Android Permissions & Automatic MP3 Fetching */}
      <section className={`rounded-2xl border p-4 space-y-3.5 ${cardSurfaceClass}`}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-indigo-500 dark:text-indigo-300" />
              <span>Android Storage &amp; Auto-Fetch</span>
            </h2>
            <p className="text-xs opacity-65 mt-1">
              Authorize device storage &amp; music folder access so MP3 files sync automatically on launch.
            </p>
          </div>
          <button
            type="button"
            onClick={onSyncAllPermissionsAndMusic}
            className="min-h-[44px] px-3.5 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white flex items-center gap-1.5 shrink-0 whitespace-nowrap transition"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Auto-Fetch Now</span>
          </button>
        </div>

        <div className="divide-y divide-slate-900/10 dark:divide-white/10 text-xs">
          {permissionStatus.isNativeApk && (
            <div className="py-2.5 flex items-center justify-between gap-3">
              <div>
                <div className="font-semibold">Android Music &amp; Audio Permission</div>
                <div className="opacity-60">
                  {permissionStatus.nativeAudioPermissionGranted
                    ? 'READ_MEDIA_AUDIO granted — automatic MP3 scan active'
                    : 'Allow Music & Audio in Android Settings to fetch all phone MP3s'}
                </div>
              </div>
              {permissionStatus.nativeAudioPermissionGranted ? (
                <span className="font-semibold text-emerald-500 flex items-center gap-1 shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                  <span>Granted</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={onOpenAndroidAppSettings}
                  className={`min-h-[38px] px-3 rounded-lg font-semibold border shrink-0 ${subtleButtonClass}`}
                >
                  App Settings
                </button>
              )}
            </div>
          )}

          <div className="py-2.5 flex items-center justify-between gap-3">
            <div>
              <div className="font-semibold">Persistent Offline Audio Storage</div>
              <div className="opacity-60">Keeps fetched MP3s cached locally across restarts</div>
            </div>
            {permissionStatus.storagePersisted ? (
              <span className="font-semibold text-emerald-500 flex items-center gap-1 shrink-0">
                <ShieldCheck className="w-4 h-4" />
                <span>Granted</span>
              </span>
            ) : (
              <button
                type="button"
                onClick={onRequestPersistentStorage}
                className={`min-h-[38px] px-3 rounded-lg font-semibold border shrink-0 ${subtleButtonClass}`}
              >
                Allow Storage
              </button>
            )}
          </div>

          <div className="py-2.5 flex items-center justify-between gap-3">
            <div>
              <div className="font-semibold">Linked Music Folders</div>
              <div className="opacity-60">
                {permissionStatus.grantedFolderCount} granted · {permissionStatus.promptFolderCount} waiting permission
              </div>
            </div>
            <button
              type="button"
              onClick={onAddFolderClick}
              className={`min-h-[38px] px-3 rounded-lg font-semibold border shrink-0 ${subtleButtonClass}`}
            >
              Link Folder
            </button>
          </div>

          <div className="py-2.5 flex items-center justify-between gap-3">
            <div>
              <div className="font-semibold">Auto-Sync Saved Folders on Startup</div>
              <div className="opacity-60">Automatically scans linked folders for new MP3s</div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoSyncOnStartup}
              onClick={onToggleAutoSyncStartup}
              className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
                autoSyncOnStartup ? 'bg-indigo-600' : isLight ? 'bg-slate-300' : 'bg-white/20'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                  autoSyncOnStartup ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="py-2.5 flex items-center justify-between gap-3">
            <div>
              <div className="font-semibold">Keep Screen Awake During Lyrics</div>
              <div className="opacity-60">
                {permissionStatus.wakeLockSupported
                  ? 'Prevents Android display sleep while singing'
                  : 'Wake Lock not supported in this browser'}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={keepScreenAwake}
              onClick={onToggleKeepScreenAwake}
              className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
                keepScreenAwake ? 'bg-indigo-600' : isLight ? 'bg-slate-300' : 'bg-white/20'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                  keepScreenAwake ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            onClick={onAddFilesClick}
            className="min-h-[44px] px-4 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white"
          >
            Fetch MP3 Files from Device
          </button>
          <button
            type="button"
            onClick={onAddFolderClick}
            className={`min-h-[44px] px-4 rounded-xl text-xs font-semibold border ${subtleButtonClass}`}
          >
            Pick Folder Recursively
          </button>
          {allTracks.length > 0 && (
            <button
              type="button"
              onClick={onClearLibrary}
              className="min-h-[44px] px-4 rounded-xl text-xs font-semibold text-rose-500 hover:bg-rose-500/10 flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Library</span>
            </button>
          )}
        </div>

        {folderNames.length > 0 && (
          <div className="pt-2 text-xs opacity-70">
            Indexed folders: {folderNames.join(' · ')}
          </div>
        )}
      </section>

      {/* Audio DSP Modes */}
      <section className={`rounded-2xl border p-4 space-y-3 ${cardSurfaceClass}`}>
        <h2 className="text-sm font-bold">Audio Output DSP</h2>

        <div className="flex items-center justify-between gap-3 py-1">
          <div className="min-w-0">
            <div className="text-sm font-semibold">GGN Field Effect</div>
            <div className="text-xs opacity-60">
              Panoramic surround virtualizer · studio reverb &amp; V-shape EQ
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={ggnFieldEnabled}
            onClick={onToggleGgnField}
            className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
              ggnFieldEnabled ? 'bg-indigo-600' : isLight ? 'bg-slate-300' : 'bg-white/20'
            }`}
          >
            <span
              className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                ggnFieldEnabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 py-1 border-t border-slate-900/10 dark:border-white/10 pt-3">
          <div className="min-w-0">
            <div className="text-sm font-semibold">GGN Spatial</div>
            <div className="text-xs opacity-60">
              3D binaural crossfeed · Haas stereo halo &amp; hall reflections
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={ggnSpatialEnabled}
            onClick={onToggleGgnSpatial}
            className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${
              ggnSpatialEnabled ? 'bg-sky-500' : isLight ? 'bg-slate-300' : 'bg-white/20'
            }`}
          >
            <span
              className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                ggnSpatialEnabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </section>

      {/* Install on Android Home Screen */}
      {!permissionStatus.isNativeApk && !pwaIsInstalled && (pwaInstallable || pwaIsIOS) && (
        <section className={`rounded-2xl border p-4 flex items-center justify-between gap-3 ${cardSurfaceClass}`}>
          <div>
            <div className="text-sm font-bold">Install as Android App</div>
            <div className="text-xs opacity-65">
              Standalone full-screen mode &amp; offline MP3 file handling
            </div>
          </div>
          <button
            type="button"
            onClick={() => (pwaIsIOS ? setShowIOSInstallGuide(true) : onInstallPwa())}
            className="min-h-[44px] px-4 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shrink-0"
          >
            Install
          </button>
        </section>
      )}

      {/* Install Native APK via USB Cable */}
      {!permissionStatus.isNativeApk && (
        <section className={`rounded-2xl border p-4 space-y-3 ${cardSurfaceClass}`}>
          <div className="flex items-start gap-2.5">
            <Usb className="w-4 h-4 text-indigo-500 dark:text-indigo-300 mt-0.5 shrink-0" />
            <div>
              <h2 className="text-sm font-bold">Install on Android via USB Cable</h2>
              <p className="text-xs opacity-65 mt-0.5">
                Native Android APK project is ready in the <code className="font-mono-tabular">/android</code> folder with automatic MediaStore MP3 access.
              </p>
            </div>
          </div>
          <ol className="text-xs opacity-80 space-y-1.5 list-decimal list-inside">
            <li>Enable <strong>Developer Options &rarr; USB Debugging</strong> on your Android phone and plug in the USB cable.</li>
            <li>
              Run <code className="font-mono-tabular">android\install-usb.bat</code> (Windows) or{' '}
              <code className="font-mono-tabular">./android/install-usb.sh</code> (Mac/Linux), or open <code className="font-mono-tabular">/android</code> in Android Studio and press <strong>Run</strong>.
            </li>
            <li>
              For instant live USB browser testing without building an APK, run{' '}
              <code className="font-mono-tabular">adb reverse tcp:3000 tcp:3000</code> and open{' '}
              <code className="font-mono-tabular">http://localhost:3000</code> on your phone.
            </li>
          </ol>
        </section>
      )}
    </div>
  );

  // Unified Now Playing Stage (combines Mini UI focus + Big UI controls)
  const renderNowPlayingStage = () => (
    <div className="flex-1 min-h-0 flex flex-col">
      {/* Compact Track Header Strip */}
      <div className="px-4 sm:px-6 pt-3 pb-2 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          {currentTrack?.artworkDataUrl ? (
            <img
              src={currentTrack.artworkDataUrl}
              alt={currentTrack.title}
              referrerPolicy="no-referrer"
              className={`w-12 h-12 rounded-xl object-cover shrink-0 shadow-md border ${
                isLight ? 'border-slate-900/10' : 'border-white/20'
              }`}
            />
          ) : (
            <div
              className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 border ${
                isLight
                  ? 'bg-slate-900/5 border-slate-900/10 text-slate-700'
                  : 'bg-white/10 border-white/15 text-white'
              }`}
            >
              <Music className="w-5 h-5" />
            </div>
          )}

          <div className="min-w-0 flex-1">
            <h1 className="text-base sm:text-lg font-bold truncate leading-tight">
              {currentTrack ? currentTrack.title : 'Ready for Music'}
            </h1>
            <p className="text-xs opacity-65 truncate mt-0.5">
              {currentTrack
                ? `${currentTrack.artist} · ${allTracks.length} track(s)`
                : statusMessage}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {currentTrack && (
            <button
              type="button"
              onClick={() => onToggleFavorite(currentTrack)}
              aria-label="Favorite track"
              className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center hover:bg-slate-900/5 dark:hover:bg-white/10 transition"
            >
              <Heart
                className={`w-5 h-5 ${
                  currentTrack.isFavorite ? 'fill-rose-500 text-rose-500' : 'opacity-60'
                }`}
              />
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowAudioControls((v) => !v)}
            aria-label="Volume and DSP controls"
            className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition ${
              showAudioControls
                ? 'bg-indigo-600 text-white'
                : 'hover:bg-slate-900/5 dark:hover:bg-white/10'
            }`}
          >
            <Sliders className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => setShowQueueDrawer(true)}
            aria-label="Open playback queue"
            className="lg:hidden min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center hover:bg-slate-900/5 dark:hover:bg-white/10 transition"
          >
            <ListMusic className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Expandable Inline Audio Volume & DSP Quick Strip */}
      {showAudioControls && (
        <div
          className={`mx-4 sm:mx-6 mb-2 px-3.5 py-2.5 rounded-2xl border flex flex-wrap items-center justify-between gap-3 shrink-0 ${cardSurfaceClass}`}
        >
          <div className="flex items-center gap-2 flex-1 min-w-[180px]">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={isMuted ? 'Unmute' : 'Mute'}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl"
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="w-4 h-4" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={effectiveVolume}
              onChange={(e) => onVolumeChange(Number.parseFloat(e.target.value))}
              aria-label="Volume"
              className="melody-slider flex-1"
              style={{
                background: `linear-gradient(to right, ${activeFillColor} 0%, ${activeFillColor} ${volPct}%, ${inactiveTrackColor} ${volPct}%, ${inactiveTrackColor} 100%)`,
                borderRadius: '9999px',
                height: '5px',
              }}
            />
            <span className="font-mono-tabular text-xs opacity-65 w-9 text-right">
              {volPct}%
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleGgnField}
              className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold border transition ${
                ggnFieldEnabled
                  ? 'bg-indigo-600 border-indigo-500 text-white'
                  : subtleButtonClass
              }`}
            >
              Field DSP
            </button>
            <button
              type="button"
              onClick={onToggleGgnSpatial}
              className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold border transition ${
                ggnSpatialEnabled
                  ? 'bg-sky-500 border-sky-400 text-white'
                  : subtleButtonClass
              }`}
            >
              3D Spatial
            </button>
          </div>
        </div>
      )}

      {/* Giant 3.5x–4x Expressive Synced Lyrics Stage */}
      <SyncedLyricsView
        currentTrack={currentTrack}
        artworkPalette={artworkPalette}
        activeLyricIndex={activeLyricIndex}
        elapsedMs={elapsedMs}
        durationMs={durationMs}
        isLight={isLight}
        onSeekMs={onSeekMs}
        onSaveTrackLrc={onSaveTrackLrc}
        onAddMusicClick={onAddFilesClick}
      />

      {/* Thumb-Zone Scrubber & Transport Controls */}
      <div className="px-4 sm:px-6 pt-2 pb-3 shrink-0 space-y-2.5 border-t border-slate-900/10 dark:border-white/10">
        <div className="flex items-center gap-3">
          <span className="font-mono-tabular text-[11px] opacity-65 w-10 text-left shrink-0">
            {formatTimeMs(clampedElapsed)}
          </span>
          <input
            type="range"
            min={0}
            max={safeDuration}
            step={100}
            value={clampedElapsed}
            onPointerDown={onSeekDragStart}
            onChange={(e) => onSeekMs(Number.parseFloat(e.target.value))}
            onPointerUp={(e) =>
              onSeekDragEnd(Number.parseFloat((e.target as HTMLInputElement).value))
            }
            onPointerCancel={() => onSeekDragEnd(clampedElapsed)}
            aria-label="Track progress"
            className="melody-slider flex-1"
            style={{
              background: `linear-gradient(to right, ${activeFillColor} 0%, ${activeFillColor} ${progressPct}%, ${inactiveTrackColor} ${progressPct}%, ${inactiveTrackColor} 100%)`,
              borderRadius: '9999px',
              height: '5px',
            }}
          />
          <span className="font-mono-tabular text-[11px] opacity-65 w-11 text-right shrink-0">
            -{formatTimeMs(remainingMs)}
          </span>
        </div>

        <div className="flex items-center justify-between max-w-sm mx-auto">
          <button
            type="button"
            onClick={onToggleShuffle}
            aria-label="Toggle shuffle"
            className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition ${
              isShuffle
                ? 'text-indigo-500 dark:text-indigo-300 bg-indigo-500/15'
                : 'opacity-55 hover:opacity-100'
            }`}
          >
            <Shuffle className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onPrevious}
            aria-label="Previous track"
            className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center opacity-85 hover:opacity-100 active:scale-95 transition"
          >
            <SkipBack className="w-6 h-6 fill-current" />
          </button>

          <button
            type="button"
            onClick={onTogglePlayPause}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            style={
              artworkPalette
                ? {
                    backgroundColor: isLight
                      ? rgbCss(artworkPalette.accentOnLight, 0.96)
                      : rgbCss(artworkPalette.primary, 0.9),
                    boxShadow: `0 8px 24px ${rgbCss(artworkPalette.primary, 0.42)}`,
                  }
                : undefined
            }
            className="w-[54px] h-[54px] rounded-full bg-indigo-600 text-white flex items-center justify-center shadow-lg active:scale-95 transition"
          >
            {isPlaying ? (
              <Pause className="w-6 h-6 fill-current" />
            ) : (
              <Play className="w-6 h-6 fill-current ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={onNext}
            aria-label="Next track"
            className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center opacity-85 hover:opacity-100 active:scale-95 transition"
          >
            <SkipForward className="w-6 h-6 fill-current" />
          </button>

          <button
            type="button"
            onClick={onCycleRepeat}
            aria-label={`Repeat: ${repeatMode}`}
            className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition ${
              repeatMode !== 'off'
                ? 'text-indigo-500 dark:text-indigo-300 bg-indigo-500/15'
                : 'opacity-55 hover:opacity-100'
            }`}
          >
            {repeatMode === 'one' ? (
              <Repeat1 className="w-4 h-4" />
            ) : (
              <Repeat className="w-4 h-4" />
            )}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="relative z-10 w-full h-full flex flex-col pt-safe pb-safe">
      {/* Unified Mobile & Desktop Shell */}
      <div
        className={`flex-1 min-h-0 w-full max-w-[1440px] mx-auto lg:my-3 lg:rounded-3xl border-b lg:border flex flex-col overflow-hidden transition-colors duration-500 ${shellSurfaceClass}`}
      >
        {/* TOP BAR: Strictly 3 clean zones (Brand — Nav on desktop — 1 primary action/theme) */}
        <header className="h-[52px] px-4 sm:px-6 flex items-center justify-between gap-4 shrink-0 border-b border-slate-900/10 dark:border-white/10">
          <div className="flex items-center gap-2 whitespace-nowrap shrink-0">
            <img
              src={
                isLight
                  ? '/assets/beatsnetcher-icon-light.png'
                  : '/assets/beatsnetcher-icon-dark.png'
              }
              alt="BeatSnetcher icon"
              referrerPolicy="no-referrer"
              className="w-7 h-7 object-contain shrink-0"
            />
            <span className="text-base font-extrabold tracking-tight">
              BeatSnetcher
            </span>
          </div>

          <div className="hidden lg:flex items-center gap-6 text-xs font-semibold">
            <button
              type="button"
              onClick={() => onSelectTab('player')}
              className={`whitespace-nowrap shrink-0 transition ${
                activeTab === 'player' ? 'text-indigo-500 dark:text-indigo-300' : 'opacity-65 hover:opacity-100'
              }`}
            >
              Now Playing
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('library')}
              className={`whitespace-nowrap shrink-0 transition ${
                activeTab === 'library' ? 'text-indigo-500 dark:text-indigo-300' : 'opacity-65 hover:opacity-100'
              }`}
            >
              Library
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('playlists')}
              className={`whitespace-nowrap shrink-0 transition ${
                activeTab === 'playlists' ? 'text-indigo-500 dark:text-indigo-300' : 'opacity-65 hover:opacity-100'
              }`}
            >
              Playlists
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('settings')}
              className={`whitespace-nowrap shrink-0 transition ${
                activeTab === 'settings' ? 'text-indigo-500 dark:text-indigo-300' : 'opacity-65 hover:opacity-100'
              }`}
            >
              Settings
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!isOnline && (
              <span className="text-[11px] font-medium opacity-70 mr-1 whitespace-nowrap">
                Offline
              </span>
            )}

            {!pwaIsInstalled && (pwaInstallable || pwaIsIOS) && (
              <button
                type="button"
                onClick={() => (pwaIsIOS ? setShowIOSInstallGuide(true) : onInstallPwa())}
                className="min-h-[40px] px-3 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white flex items-center gap-1.5 whitespace-nowrap transition"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Install</span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleTheme}
              title={`Switch to ${isLight ? 'Dark Translucent' : 'Light'} theme`}
              aria-label="Switch theme"
              className={`min-h-[44px] px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 border whitespace-nowrap transition ${subtleButtonClass}`}
            >
              {isLight ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
              <span>{isLight ? 'Dark' : 'Light'}</span>
            </button>
          </div>
        </header>

        {/* MAIN CONTENT: Unified Single-Screen Mobile Tabs + Multi-Column Desktop View */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* Desktop Left Rail: Playlists + Quick Android Sync */}
          <aside className="hidden lg:flex w-[260px] shrink-0 flex-col border-r border-slate-900/10 dark:border-white/10 p-4 justify-between">
            <div className="flex-1 min-h-0 flex flex-col">
              <div className="text-xs font-bold opacity-60 mb-2">Playlists</div>
              <div className="flex-1 overflow-y-auto melody-scroll space-y-1">
                {playlists.length === 0 ? (
                  <p className="text-xs opacity-50 py-2">No playlists created yet</p>
                ) : (
                  playlists.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => {
                        onSelectPlaylist(pl.id);
                        onSelectTab('playlists');
                      }}
                      className={`w-full min-h-[42px] px-3 rounded-xl flex items-center justify-between text-xs font-semibold transition ${
                        activeTab === 'playlists' && selectedPlaylistId === pl.id
                          ? 'bg-indigo-600 text-white'
                          : isLight
                            ? 'hover:bg-slate-900/5 text-slate-700'
                            : 'hover:bg-white/10 text-white/80'
                      }`}
                    >
                      <span className="truncate">{pl.name}</span>
                      <span className="font-mono-tabular opacity-65">{pl.trackIds.length}</span>
                    </button>
                  ))
                )}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-900/10 dark:border-white/10 space-y-2">
              <button
                type="button"
                onClick={onAddFilesClick}
                className="w-full min-h-[44px] px-3 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white flex items-center justify-center gap-2 transition"
              >
                <Plus className="w-4 h-4" />
                <span>Fetch MP3 Files</span>
              </button>
              <button
                type="button"
                onClick={onAddFolderClick}
                className={`w-full min-h-[44px] px-3 rounded-xl text-xs font-semibold border flex items-center justify-center gap-2 transition ${subtleButtonClass}`}
              >
                <FolderPlus className="w-4 h-4" />
                <span>Sync Music Folder</span>
              </button>
              <div className="text-[11px] opacity-60 truncate text-center">{statusMessage}</div>
            </div>
          </aside>

          {/* Center Main Area (Mobile switches between 4 tabs; Desktop shows Player or Settings) */}
          <main className="flex-1 min-w-0 min-h-0 flex flex-col">
            <div className="flex-1 min-h-0 flex flex-col lg:hidden">
              {activeTab === 'player' && renderNowPlayingStage()}
              {activeTab === 'library' && renderLibraryPanel(false)}
              {activeTab === 'playlists' && renderLibraryPanel(true)}
              {activeTab === 'settings' && renderSettingsPanel()}
            </div>

            <div className="hidden lg:flex flex-1 min-h-0 flex-col">
              {activeTab === 'settings' ? renderSettingsPanel() : renderNowPlayingStage()}
            </div>
          </main>

          {/* Desktop Right Rail: Always-visible Library & Playlists Queue */}
          <aside className="hidden lg:flex w-[360px] shrink-0 flex-col border-l border-slate-900/10 dark:border-white/10">
            {activeTab === 'playlists' ? renderLibraryPanel(true) : renderLibraryPanel(false)}
          </aside>
        </div>

        {/* PERSISTENT MINI-PLAYER BAR ON MOBILE WHEN BROWSING LIBRARY / PLAYLISTS / SETTINGS */}
        {activeTab !== 'player' && currentTrack && (
          <div
            onClick={() => onSelectTab('player')}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelectTab('player');
              }
            }}
            className={`lg:hidden px-3 py-2 flex items-center gap-3 border-t cursor-pointer shrink-0 transition ${
              isLight
                ? 'bg-white/90 border-slate-900/10 text-slate-900'
                : 'bg-white/[0.08] border-white/12 text-white'
            }`}
          >
            {currentTrack.artworkDataUrl ? (
              <img
                src={currentTrack.artworkDataUrl}
                alt={currentTrack.title}
                referrerPolicy="no-referrer"
                className="w-10 h-10 rounded-xl object-cover shrink-0"
              />
            ) : (
              <div className="w-10 h-10 rounded-xl bg-indigo-600/20 flex items-center justify-center shrink-0">
                <Music className="w-4 h-4 text-indigo-500" />
              </div>
            )}

            <div className="flex-1 min-w-0">
              <div className="text-xs font-bold truncate">{currentTrack.title}</div>
              <div className="text-[11px] opacity-65 truncate">
                {currentTrack.artist} · Tap for Lyrics
              </div>
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onTogglePlayPause();
              }}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="min-h-[44px] min-w-[44px] rounded-full bg-indigo-600 text-white flex items-center justify-center shrink-0"
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onNext();
              }}
              aria-label="Next track"
              className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center shrink-0 opacity-80"
            >
              <SkipForward className="w-4 h-4 fill-current" />
            </button>
          </div>
        )}

        {/* MOBILE BOTTOM THUMB NAVIGATION BAR */}
        <nav
          aria-label="Primary mobile navigation"
          className={`lg:hidden h-[56px] grid grid-cols-4 items-center border-t shrink-0 ${
            isLight
              ? 'bg-white/85 border-slate-900/10 text-slate-700'
              : 'bg-[#090D1A]/80 border-white/12 text-white/75'
          }`}
        >
          {(
            [
              { id: 'player', label: 'Lyrics', icon: <Music className="w-5 h-5" /> },
              { id: 'library', label: 'Songs', icon: <ListMusic className="w-5 h-5" /> },
              { id: 'playlists', label: 'Playlists', icon: <ListPlus className="w-5 h-5" /> },
              { id: 'settings', label: 'Settings', icon: <Settings className="w-5 h-5" /> },
            ] as const
          ).map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 transition ${
                  active
                    ? 'text-indigo-500 dark:text-indigo-300 font-bold'
                    : 'opacity-65 hover:opacity-100 font-medium'
                }`}
              >
                {item.icon}
                <span className="text-[10px] tracking-tight whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* MOBILE QUEUE BOTTOM SHEET DRAWER */}
      {showQueueDrawer && (
        <div
          onClick={() => setShowQueueDrawer(false)}
          className="lg:hidden fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-end"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full h-[72dvh] rounded-t-3xl border-t flex flex-col overflow-hidden pb-safe ${
              isLight
                ? 'bg-[#F4F7FF] border-slate-200 text-slate-900'
                : 'bg-[#0E1426]/95 border-white/15 text-white'
            }`}
          >
            <div className="pt-3 pb-2 px-4 flex items-center justify-between border-b border-slate-900/10 dark:border-white/10 shrink-0">
              <div className="w-10 h-1.5 rounded-full bg-slate-400/40 absolute left-1/2 -translate-x-1/2 top-2" />
              <span className="text-sm font-bold">Up Next Queue ({tracks.length})</span>
              <button
                type="button"
                onClick={() => setShowQueueDrawer(false)}
                aria-label="Close queue"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderLibraryPanel(false)}
          </div>
        </div>
      )}

      {/* iOS SAFARI INSTALL GUIDE MODAL */}
      {showIOSInstallGuide && (
        <div
          onClick={() => setShowIOSInstallGuide(false)}
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-3xl border p-6 space-y-3 shadow-2xl ${
              isLight ? 'bg-white border-slate-200 text-slate-900' : 'bg-[#101629] border-white/15 text-white'
            }`}
          >
            <h3 className="text-base font-bold">Add BeatSnetcher to Home Screen</h3>
            <p className="text-sm opacity-75">
              1. Tap the <strong>Share</strong> button in your browser toolbar.<br />
              2. Scroll down and tap <strong>Add to Home Screen</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSInstallGuide(false)}
              className="w-full min-h-[44px] rounded-xl text-sm font-semibold bg-indigo-600 text-white"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
