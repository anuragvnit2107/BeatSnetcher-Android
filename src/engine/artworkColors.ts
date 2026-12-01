export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface ArtworkPalette {
  primary: RgbColor;
  secondary: RgbColor;
  accentOnDark: RgbColor;
  accentOnLight: RgbColor;
}

const paletteCache = new Map<string, ArtworkPalette>();

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;

  if (max === min) {
    return { h: 0, s: 0, l };
  }

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;

  return { h: h / 6, s, l };
}

function hslToRgb(h: number, s: number, l: number): RgbColor {
  if (s === 0) {
    const v = clampByte(l * 255);
    return { r: v, g: v, b: v };
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return {
    r: clampByte(hue2rgb(p, q, h + 1 / 3) * 255),
    g: clampByte(hue2rgb(p, q, h) * 255),
    b: clampByte(hue2rgb(p, q, h - 1 / 3) * 255),
  };
}

function colorDistance(a: RgbColor, b: RgbColor): number {
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

export function rgbCss(c: RgbColor, alpha = 1): string {
  return alpha >= 1
    ? `rgb(${c.r}, ${c.g}, ${c.b})`
    : `rgba(${c.r}, ${c.g}, ${c.b}, ${alpha})`;
}

export async function extractArtworkPalette(
  artworkDataUrl: string | null | undefined
): Promise<ArtworkPalette | null> {
  if (!artworkDataUrl) return null;

  const cached = paletteCache.get(artworkDataUrl);
  if (cached) return cached;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const size = 28;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(null);
          return;
        }

        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        interface Bucket {
          sumR: number;
          sumG: number;
          sumB: number;
          weight: number;
        }
        const buckets = new Map<string, Bucket>();

        let totalR = 0;
        let totalG = 0;
        let totalB = 0;
        let pixelCount = 0;

        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          if (a < 128) continue;

          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          totalR += r;
          totalG += g;
          totalB += b;
          pixelCount++;

          const { s, l } = rgbToHsl(r, g, b);
          // Skip extreme crushed blacks and blown-out whites when picking vibrant colors
          if (l < 0.08 || l > 0.92) continue;

          // Quantize into 6x6x6 RGB buckets; boost saturated mid-tone pixels
          const qr = r >> 5;
          const qg = g >> 5;
          const qb = b >> 5;
          const key = `${qr}-${qg}-${qb}`;
          const weight = 0.35 + s * 2.4 + (1 - Math.abs(l - 0.52)) * 0.6;

          const existing = buckets.get(key);
          if (existing) {
            existing.sumR += r * weight;
            existing.sumG += g * weight;
            existing.sumB += b * weight;
            existing.weight += weight;
          } else {
            buckets.set(key, {
              sumR: r * weight,
              sumG: g * weight,
              sumB: b * weight,
              weight,
            });
          }
        }

        if (pixelCount === 0) {
          resolve(null);
          return;
        }

        const sorted = Array.from(buckets.values())
          .sort((a, b) => b.weight - a.weight)
          .map((b) => ({
            r: clampByte(b.sumR / b.weight),
            g: clampByte(b.sumG / b.weight),
            b: clampByte(b.sumB / b.weight),
          }));

        const avgFallback: RgbColor = {
          r: clampByte(totalR / pixelCount),
          g: clampByte(totalG / pixelCount),
          b: clampByte(totalB / pixelCount),
        };

        const rawPrimary = sorted[0] ?? avgFallback;
        const primaryHsl = rgbToHsl(rawPrimary.r, rawPrimary.g, rawPrimary.b);
        const primary = hslToRgb(
          primaryHsl.h,
          Math.max(0.32, Math.min(0.9, primaryHsl.s * 1.15)),
          Math.max(0.32, Math.min(0.62, primaryHsl.l))
        );

        let rawSecondary = sorted.find((c) => colorDistance(c, primary) > 68);
        if (!rawSecondary) {
          // Synthesize harmonious analogous shift if cover art is monochrome
          rawSecondary = hslToRgb(
            (primaryHsl.h + 0.09) % 1,
            Math.max(0.3, primaryHsl.s),
            Math.max(0.24, Math.min(0.55, primaryHsl.l * 0.85))
          );
        }
        const secHsl = rgbToHsl(rawSecondary.r, rawSecondary.g, rawSecondary.b);
        const secondary = hslToRgb(
          secHsl.h,
          Math.max(0.28, Math.min(0.88, secHsl.s * 1.1)),
          Math.max(0.28, Math.min(0.58, secHsl.l))
        );

        const accentOnDark = hslToRgb(
          primaryHsl.h,
          Math.max(0.55, Math.min(0.95, primaryHsl.s * 1.25)),
          0.68
        );
        const accentOnLight = hslToRgb(
          primaryHsl.h,
          Math.max(0.55, Math.min(0.92, primaryHsl.s * 1.2)),
          0.42
        );

        const palette: ArtworkPalette = {
          primary,
          secondary,
          accentOnDark,
          accentOnLight,
        };
        paletteCache.set(artworkDataUrl, palette);
        resolve(palette);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = artworkDataUrl;
  });
}
