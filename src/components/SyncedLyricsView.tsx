import React, { useEffect, useRef, useState } from 'react';
import { Download, FilePlus2, FolderPlus, Pencil, Timer } from 'lucide-react';
import { rgbCss, type ArtworkPalette } from '../engine/artworkColors';
import { buildLrcContent, formatLrcTimestamp, formatTimeMs } from '../engine/lrcParser';
import type { TrackItem } from '../types/player';

interface SyncedLyricsViewProps {
  currentTrack: TrackItem | null;
  artworkPalette: ArtworkPalette | null;
  activeLyricIndex: number;
  elapsedMs: number;
  durationMs: number;
  isLight: boolean;
  onSeekMs: (ms: number) => void;
  onSaveTrackLrc: (trackId: string, rawTypedLyrics: string, downloadFile?: boolean) => void;
  onAddMusicClick: () => void;
}

export const SyncedLyricsView: React.FC<SyncedLyricsViewProps> = ({
  currentTrack,
  artworkPalette,
  activeLyricIndex,
  elapsedMs,
  durationMs,
  isLight,
  onSeekMs,
  onSaveTrackLrc,
  onAddMusicClick,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollUnlockTimerRef = useRef<number | null>(null);

  const [isUserScrolling, setIsUserScrolling] = useState(false);
  const [isEditingLyrics, setIsEditingLyrics] = useState(false);
  const [draftLrcText, setDraftLrcText] = useState('');

  useEffect(() => {
    setIsEditingLyrics(false);
    setDraftLrcText(currentTrack?.lrcContent ?? '');
    setIsUserScrolling(false);
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [currentTrack?.id]);

  useEffect(() => {
    if (isUserScrolling || isEditingLyrics) return;
    const container = scrollRef.current;
    const activeEl = activeLineRef.current;
    if (!container || !activeEl) return;

    const frame = window.requestAnimationFrame(() => {
      const targetTop =
        activeEl.offsetTop - container.clientHeight / 2 + activeEl.clientHeight / 2;
      container.scrollTo({
        top: Math.max(0, targetTop),
        behavior: 'smooth',
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeLyricIndex, currentTrack?.id, isUserScrolling, isEditingLyrics]);

  useEffect(() => {
    return () => {
      if (scrollUnlockTimerRef.current) {
        window.clearTimeout(scrollUnlockTimerRef.current);
      }
    };
  }, []);

  const handleManualScrollIntent = () => {
    setIsUserScrolling(true);
    if (scrollUnlockTimerRef.current) {
      window.clearTimeout(scrollUnlockTimerRef.current);
    }
    scrollUnlockTimerRef.current = window.setTimeout(() => {
      setIsUserScrolling(false);
    }, 3000);
  };

  const handleJumpToCue = (timeMs: number) => {
    setIsUserScrolling(false);
    if (scrollUnlockTimerRef.current) {
      window.clearTimeout(scrollUnlockTimerRef.current);
    }
    onSeekMs(timeMs);
  };

  const openEditor = () => {
    setDraftLrcText(currentTrack?.lrcContent ?? '');
    setIsEditingLyrics(true);
  };

  const handleStampCurrentTime = () => {
    const textarea = textareaRef.current;
    const text = draftLrcText;
    const stamp = formatLrcTimestamp(elapsedMs);

    if (!textarea) {
      setDraftLrcText((prev) => (prev ? `${prev}\n${stamp}` : stamp));
      return;
    }

    const selStart = textarea.selectionStart ?? text.length;
    const lineStart = text.lastIndexOf('\n', Math.max(0, selStart - 1)) + 1;
    const nextNewline = text.indexOf('\n', selStart);
    const lineEnd = nextNewline === -1 ? text.length : nextNewline;
    const currentLine = text.slice(lineStart, lineEnd);

    const strippedLine = currentLine
      .replace(/^(\[\d{1,3}:\d{2}(?:\.\d{1,3})?\])+/, '')
      .trimStart();
    const stampedLine = `${stamp}${strippedLine}`;
    const updated = text.slice(0, lineStart) + stampedLine + text.slice(lineEnd);
    setDraftLrcText(updated);

    const afterStampedEnd = lineStart + stampedLine.length;
    const nextCursor = afterStampedEnd < updated.length ? afterStampedEnd + 1 : afterStampedEnd;
    window.requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(nextCursor, nextCursor);
      }
    });
  };

  const handleAutoTimestampDraft = () => {
    if (!currentTrack || !draftLrcText.trim()) return;
    const generated = buildLrcContent(draftLrcText, {
      title: currentTrack.title,
      artist: currentTrack.artist,
      durationMs: durationMs || currentTrack.durationMs,
    });
    setDraftLrcText(generated);
  };

  const handleSaveLrc = (downloadFile: boolean) => {
    if (!currentTrack) return;
    onSaveTrackLrc(currentTrack.id, draftLrcText, downloadFile);
    setIsEditingLyrics(false);
  };

  const cues = currentTrack?.cues ?? [];

  if (!currentTrack) {
    return (
      <div className="flex-1 min-h-0 flex flex-col items-center justify-center text-center px-6 py-8">
        <img
          src={
            isLight
              ? '/assets/beatsnetcher-logo-light.png'
              : '/assets/beatsnetcher-logo-dark.png'
          }
          alt="BeatSnetcher"
          referrerPolicy="no-referrer"
          className="h-28 sm:h-32 w-auto object-contain mb-4 select-none"
        />
        <h2 className="text-xl font-bold tracking-tight mb-1.5" style={{ textWrap: 'balance' }}>
          No song loaded yet
        </h2>
        <p className="text-sm opacity-65 max-w-xs mb-5">
          Fetch MP3 tracks or select your Android Music folder to play with synced lyrics.
        </p>
        <button
          type="button"
          onClick={onAddMusicClick}
          className="min-h-[46px] px-5 py-2.5 rounded-xl text-sm font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-600/30 flex items-center gap-2 transition active:scale-[0.98]"
        >
          <FolderPlus className="w-4 h-4" />
          <span>Fetch Mobile MP3s</span>
        </button>
      </div>
    );
  }

  if (isEditingLyrics) {
    return (
      <div className="flex-1 min-h-0 flex flex-col gap-2.5 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
          <span className="text-xs opacity-70">
            Paste lyrics (auto-timed) or tap Stamp while playing
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleStampCurrentTime}
              className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition ${
                isLight
                  ? 'bg-white/80 border-slate-300 text-slate-900 hover:bg-white'
                  : 'bg-white/10 border-white/15 text-white hover:bg-white/15'
              }`}
            >
              <Timer className="w-3.5 h-3.5" />
              <span>Stamp {formatLrcTimestamp(elapsedMs)}</span>
            </button>
            <button
              type="button"
              onClick={handleAutoTimestampDraft}
              className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold border transition ${
                isLight
                  ? 'bg-white/80 border-slate-300 text-slate-900 hover:bg-white'
                  : 'bg-white/10 border-white/15 text-white hover:bg-white/15'
              }`}
            >
              Auto-Time
            </button>
          </div>
        </div>

        <textarea
          ref={textareaRef}
          value={draftLrcText}
          onChange={(e) => setDraftLrcText(e.target.value)}
          placeholder={`Type or paste song lyrics (one line per lyric)...\n\nOr use Stamp while the song plays!`}
          className={`flex-1 min-h-0 w-full rounded-2xl p-3.5 text-sm font-mono leading-relaxed outline-none resize-none border melody-scroll ${
            isLight
              ? 'bg-white/90 border-slate-300 text-slate-900 placeholder:text-slate-400'
              : 'bg-black/30 border-white/15 text-white placeholder:text-white/35'
          }`}
        />

        <div className="flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setIsEditingLyrics(false)}
            className={`min-h-[44px] px-4 rounded-xl text-xs font-semibold border transition ${
              isLight
                ? 'bg-white/80 border-slate-300 text-slate-800'
                : 'bg-white/10 border-white/15 text-white'
            }`}
          >
            Cancel
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleSaveLrc(true)}
              disabled={!draftLrcText.trim()}
              className={`min-h-[44px] px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border disabled:opacity-40 transition ${
                isLight
                  ? 'bg-white/80 border-slate-300 text-slate-800'
                  : 'bg-white/10 border-white/15 text-white'
              }`}
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export .lrc</span>
            </button>
            <button
              type="button"
              onClick={() => handleSaveLrc(false)}
              className="min-h-[44px] px-4 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-md transition"
            >
              Save &amp; Sync
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (cues.length === 0) {
    return (
      <div className="flex-1 min-h-0 flex flex-col items-center justify-center text-center px-6 py-6">
        <p className="text-lg font-semibold opacity-75">No synced lyrics for this track</p>
        <p className="text-xs opacity-60 mt-1 max-w-xs mb-4">
          Place a matching .lrc file alongside your MP3 or create synced lyrics right here.
        </p>
        <button
          type="button"
          onClick={openEditor}
          className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white flex items-center gap-2 shadow-md transition"
        >
          <FilePlus2 className="w-4 h-4" />
          <span>Create .lrc Lyrics</span>
        </button>
      </div>
    );
  }

  const activeGlowColor = artworkPalette
    ? isLight
      ? rgbCss(artworkPalette.primary, 0.18)
      : rgbCss(artworkPalette.accentOnDark, 0.34)
    : isLight
      ? 'rgba(79, 70, 229, 0.14)'
      : 'rgba(165, 180, 252, 0.28)';

  return (
    <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Subtle floating LRC edit trigger in top-right of lyric stage */}
      <div className="absolute top-2 right-3 z-20">
        <button
          type="button"
          onClick={openEditor}
          title="Edit .lrc lyrics"
          aria-label="Edit .lrc lyrics"
          className={`min-h-[44px] min-w-[44px] px-2.5 rounded-xl flex items-center justify-center gap-1.5 text-xs font-medium backdrop-blur-md transition ${
            isLight
              ? 'bg-white/65 text-slate-700 hover:bg-white/90 border border-slate-900/10'
              : 'bg-white/10 text-white/75 hover:bg-white/20 hover:text-white border border-white/10'
          }`}
        >
          <Pencil className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Edit .lrc</span>
        </button>
      </div>

      {/* Expressive Lyric Stream: 3.5x-4x giant active line, played fade-out, upcoming fade-in, zero overlap */}
      <div
        ref={scrollRef}
        onWheel={handleManualScrollIntent}
        onTouchStart={handleManualScrollIntent}
        onTouchMove={handleManualScrollIntent}
        className="relative flex-1 min-h-0 overflow-y-auto no-scrollbar lyrics-edge-mask pl-5 pr-16 sm:pl-8 sm:pr-24 py-[26vh] space-y-4"
      >
        {cues.map((cue, idx) => {
          const isActive = idx === activeLyricIndex;
          const hasPlayed = activeLyricIndex >= 0 && idx < activeLyricIndex;
          const isUpcoming = activeLyricIndex < 0 ? idx >= 0 : idx > activeLyricIndex;
          const dist =
            activeLyricIndex < 0 ? idx + 1 : Math.abs(idx - activeLyricIndex);

          // Progressive fade-out for played lyrics & fade-in for upcoming lyrics
          let opacity = 1;
          let blurPx = 0;
          let translateY = 0;
          let scale = 1;

          if (isActive) {
            opacity = 1;
            blurPx = 0;
            translateY = 0;
            scale = 1;
          } else if (isUserScrolling) {
            opacity = hasPlayed ? 0.45 : 0.68;
            blurPx = 0;
            translateY = 0;
            scale = 1;
          } else if (hasPlayed) {
            // Played lyrics fade out smoothly upward
            if (dist === 1) {
              opacity = 0.28;
              blurPx = 0.6;
              translateY = -4;
              scale = 0.96;
            } else if (dist === 2) {
              opacity = 0.13;
              blurPx = 1.3;
              translateY = -8;
              scale = 0.92;
            } else if (dist === 3) {
              opacity = 0.05;
              blurPx = 2.0;
              translateY = -12;
              scale = 0.88;
            } else {
              opacity = 0.01;
              blurPx = 2.8;
              translateY = -16;
              scale = 0.84;
            }
          } else if (isUpcoming) {
            // Upcoming lyrics fade in smoothly as they approach active line
            if (dist === 1) {
              opacity = 0.74;
              blurPx = 0;
              translateY = 2;
              scale = 1;
            } else if (dist === 2) {
              opacity = 0.44;
              blurPx = 0.35;
              translateY = 5;
              scale = 0.97;
            } else if (dist === 3) {
              opacity = 0.22;
              blurPx = 0.9;
              translateY = 8;
              scale = 0.94;
            } else if (dist === 4) {
              opacity = 0.09;
              blurPx = 1.6;
              translateY = 11;
              scale = 0.91;
            } else {
              opacity = 0.02;
              blurPx = 2.4;
              translateY = 14;
              scale = 0.88;
            }
          }

          return (
            <button
              key={`${cue.timeMs}-${idx}`}
              ref={isActive ? activeLineRef : undefined}
              type="button"
              onClick={() => handleJumpToCue(cue.timeMs)}
              title={`Jump to ${formatTimeMs(cue.timeMs)}`}
              style={{
                opacity,
                filter: blurPx > 0 ? `blur(${blurPx}px)` : 'none',
                transform: `translate3d(0, ${translateY}px, 0) scale(${scale})`,
                transformOrigin: 'left center',
                fontSize: isActive ? 'clamp(2.35rem, 9.2vw, 3.25rem)' : '13px',
                lineHeight: isActive ? 1.22 : 1.5,
                textWrap: 'balance',
                overflowWrap: 'anywhere',
                textShadow: isActive ? `0 6px 28px ${activeGlowColor}` : 'none',
                transition:
                  'opacity 500ms cubic-bezier(0.16, 1, 0.3, 1), transform 500ms cubic-bezier(0.16, 1, 0.3, 1), filter 500ms ease',
              }}
              className={`lyric-line-transition block shrink-0 w-full min-h-[44px] px-1 text-left rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                isActive
                  ? isLight
                    ? 'font-extrabold text-slate-950 tracking-[-0.02em] py-4 my-2'
                    : 'font-extrabold text-white tracking-[-0.02em] py-4 my-2'
                  : isLight
                    ? 'font-medium text-slate-700 hover:text-slate-950 py-2'
                    : 'font-medium text-white/90 hover:text-white py-2'
              }`}
            >
              <span className="block">{cue.text || '♪  •  •  •'}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
