import type { LyricCue } from '../types/player';

const TIMESTAMP_REGEX = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;
const OFFSET_REGEX = /^\s*\[offset\s*:\s*([+-]?\d+)\s*\]\s*$/i;

export function parseLrcText(rawContent: string | null | undefined): LyricCue[] {
  if (!rawContent) return [];

  // Strip UTF-8 BOM if present
  const content = rawContent.charCodeAt(0) === 0xfeff ? rawContent.slice(1) : rawContent;
  const lines = content.split(/\r?\n/);

  let offsetMs = 0;
  const rawCues: Array<{ rawTimeMs: number; order: number; text: string }> = [];
  let order = 0;

  for (const line of lines) {
    if (!line.trim()) continue;

    const offsetMatch = OFFSET_REGEX.exec(line);
    if (offsetMatch) {
      const parsed = Number.parseInt(offsetMatch[1], 10);
      if (Number.isFinite(parsed)) {
        offsetMs = parsed;
      }
      continue;
    }

    TIMESTAMP_REGEX.lastIndex = 0;
    const matches = Array.from(line.matchAll(TIMESTAMP_REGEX));
    if (matches.length === 0) continue;

    const text = line.replace(TIMESTAMP_REGEX, '').trim();

    for (const m of matches) {
      const minutes = Number.parseInt(m[1], 10);
      const seconds = Number.parseInt(m[2], 10);
      if (!Number.isFinite(minutes) || !Number.isFinite(seconds) || seconds >= 60) {
        continue;
      }

      let fracMs = 0;
      if (m[3]) {
        const fracVal = Number.parseInt(m[3], 10);
        if (!Number.isFinite(fracVal)) continue;
        if (m[3].length === 1) fracMs = fracVal * 100;
        else if (m[3].length === 2) fracMs = fracVal * 10;
        else fracMs = fracVal;
      }

      const rawTimeMs = (minutes * 60 + seconds) * 1000 + fracMs;
      rawCues.push({ rawTimeMs, order: order++, text });
    }
  }

  if (rawCues.length === 0) return [];

  rawCues.sort((a, b) => (a.rawTimeMs !== b.rawTimeMs ? a.rawTimeMs - b.rawTimeMs : a.order - b.order));

  return rawCues.map((item) => ({
    timeMs: Math.max(0, item.rawTimeMs + offsetMs),
    text: item.text,
  }));
}

/**
 * O(log N) binary search returning the largest cue index with timeMs <= positionMs.
 */
export function findActiveCueIndex(cues: LyricCue[], positionMs: number): number {
  if (cues.length === 0 || positionMs < cues[0].timeMs) {
    return -1;
  }

  let lo = 0;
  let hi = cues.length - 1;
  let result = -1;

  while (lo <= hi) {
    const mid = lo + ((hi - lo) >> 1);
    if (cues[mid].timeMs <= positionMs) {
      result = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  return result;
}

export function formatTimeMs(ms: number): string {
  const safeMs = Math.max(0, Math.floor(ms));
  const totalSeconds = Math.floor(safeMs / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatLrcTimestamp(ms: number): string {
  const safeMs = Math.max(0, Math.floor(ms));
  const totalSeconds = Math.floor(safeMs / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  const centis = Math.floor((safeMs % 1000) / 10);
  return `[${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}]`;
}

/**
 * Generates valid .lrc content from user-typed lines.
 * Preserves existing [mm:ss.xx] timestamps when present, and automatically
 * generates evenly spaced timestamps for plain untimed lyric lines.
 */
export function buildLrcContent(
  rawInput: string,
  meta: { title: string; artist: string; durationMs: number }
): string {
  const lines = rawInput
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) return '';

  const hasAnyCueTimestamps = lines.some((l) => {
    TIMESTAMP_REGEX.lastIndex = 0;
    return TIMESTAMP_REGEX.test(l);
  });

  const hasTitleTag = lines.some((l) => /^\[ti\s*:/i.test(l));
  const hasArtistTag = lines.some((l) => /^\[ar\s*:/i.test(l));

  const headerTags: string[] = [];
  if (!hasTitleTag && meta.title) headerTags.push(`[ti:${meta.title}]`);
  if (!hasArtistTag && meta.artist) headerTags.push(`[ar:${meta.artist}]`);

  if (hasAnyCueTimestamps) {
    const bodyLines: string[] = [];
    let lastTimestampMs = 0;

    for (const line of lines) {
      if (/^\[(ti|ar|al|by|offset)\s*:/i.test(line)) {
        bodyLines.push(line);
        continue;
      }
      TIMESTAMP_REGEX.lastIndex = 0;
      const matches = Array.from(line.matchAll(TIMESTAMP_REGEX));
      if (matches.length > 0) {
        const m = matches[0];
        const mins = Number.parseInt(m[1], 10);
        const secs = Number.parseInt(m[2], 10);
        const frac = m[3]
          ? m[3].length === 1
            ? Number.parseInt(m[3], 10) * 100
            : m[3].length === 2
              ? Number.parseInt(m[3], 10) * 10
              : Number.parseInt(m[3], 10)
          : 0;
        lastTimestampMs = (mins * 60 + secs) * 1000 + frac;
        bodyLines.push(line);
      } else {
        lastTimestampMs = Math.min(
          Math.max(meta.durationMs - 500, lastTimestampMs + 2500),
          lastTimestampMs + 2500
        );
        bodyLines.push(`${formatLrcTimestamp(lastTimestampMs)}${line}`);
      }
    }

    return [...headerTags, ...bodyLines].join('\n');
  }

  // Plain typed lyrics -> auto-distribute timestamps across track duration
  const totalMs = meta.durationMs > 8000 ? meta.durationMs : lines.length * 4000;
  const startMs = Math.min(2000, Math.floor(totalMs * 0.05));
  const usableSpanMs = Math.max(lines.length * 1500, totalMs - startMs - 2000);
  const stepMs = lines.length > 1 ? usableSpanMs / lines.length : 0;

  const timedLines = lines.map((line, index) => {
    const tMs = Math.round(startMs + index * stepMs);
    return `${formatLrcTimestamp(tMs)}${line}`;
  });

  return [...headerTags, ...timedLines].join('\n');
}

export function getSuggestedLrcFileName(audioFileName: string): string {
  const dot = audioFileName.lastIndexOf('.');
  const base = dot > 0 ? audioFileName.slice(0, dot) : audioFileName;
  return `${base}.lrc`;
}

