// Dynamic Album Artwork Palette Extractor for Ceramic Wave & Lyrics Backdrops
// Handles vibrant covers, dark/black covers (obsidian mood), pastel/white covers, and CORS cache isolation

const VIBRANT_FALLBACK_PALETTES = [
  { c1: '#3B82F6', c2: '#8B5CF6', dark: false }, // Cobalt + Violet
  { c1: '#F59E0B', c2: '#EC4899', dark: false }, // Amber + Rose
  { c1: '#10B981', c2: '#0EA5E9', dark: false }, // Emerald + Cyan
  { c1: '#EF4444', c2: '#F97316', dark: false }, // Crimson + Sunset
  { c1: '#6366F1', c2: '#14B8A6', dark: false }, // Indigo + Teal
  { c1: '#1F242D', c2: '#525A6B', dark: true }   // Deep Slate Obsidian
];

function appendCorsParam(url) {
  if (!url || !url.startsWith('http')) return url;
  return url.includes('?') ? `${url}&musec=1` : `${url}?musec=1`;
}

export function extractCoverWavePalette(imgUrl, seedStr = '') {
  return new Promise((resolve) => {
    let hash = 0;
    for (let i = 0; i < seedStr.length; i++) {
      hash = ((hash << 5) - hash + seedStr.charCodeAt(i)) | 0;
    }
    const fallback = VIBRANT_FALLBACK_PALETTES[Math.abs(hash) % VIBRANT_FALLBACK_PALETTES.length];

    if (!imgUrl || imgUrl.startsWith('data:image/svg')) {
      resolve(fallback);
      return;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = setTimeout(() => resolve(fallback), 1800);

    img.onload = () => {
      clearTimeout(timer);
      try {
        const size = 24;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return resolve(fallback);
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;

        let lumSum = 0;
        let satSum = 0;
        let totalPx = 0;
        let darkPx = 0;
        let lightPx = 0;

        // Color histogram buckets (quantized to 24px coarse RGB steps)
        const buckets = new Map();

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          if (a < 180) continue;

          totalPx++;
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const sat = max === 0 ? 0 : (max - min) / max;
          const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;

          lumSum += lum;
          satSum += sat;
          if (lum < 50) darkPx++;
          if (lum > 210) lightPx++;

          // Bucket quantized colors weighted by vibrancy and coverage
          const qr = Math.round(r / 24) * 24;
          const qg = Math.round(g / 24) * 24;
          const qb = Math.round(b / 24) * 24;
          const key = `${qr},${qg},${qb}`;

          const weight = sat > 0.18 ? (1 + sat * 3.2) : 0.45;
          const entry = buckets.get(key) || { rSum: 0, gSum: 0, bSum: 0, count: 0, score: 0, satSum: 0, lumSum: 0 };
          entry.rSum += r;
          entry.gSum += g;
          entry.bSum += b;
          entry.count += 1;
          entry.score += weight;
          entry.satSum += sat;
          entry.lumSum += lum;
          buckets.set(key, entry);
        }

        if (totalPx < 10) return resolve(fallback);

        const avgLum = lumSum / totalPx;
        const avgSat = satSum / totalPx;
        const darkRatio = darkPx / totalPx;
        const lightRatio = lightPx / totalPx;

        // 1. True Monochrome / Deep Black Album Covers (never hijack deep saturated blues/reds/purples!)
        const chromaticBuckets = Array.from(buckets.values()).filter((b) => (b.satSum / b.count) >= 0.28);
        const isTrulyMonochrome = chromaticBuckets.length === 0 && (avgLum < 44 || (darkRatio > 0.72 && avgSat < 0.2));
        if (isTrulyMonochrome) {
          const sortedDark = Array.from(buckets.values()).sort((a, b) => b.count - a.count);
          const top = sortedDark[0];
          const avgR = top ? Math.round(top.rSum / top.count) : 34;
          const avgG = top ? Math.round(top.gSum / top.count) : 36;
          const avgB = top ? Math.round(top.bSum / top.count) : 44;

          const c1 = `rgb(${Math.max(24, Math.min(72, avgR + 12))}, ${Math.max(26, Math.min(74, avgG + 12))}, ${Math.max(30, Math.min(84, avgB + 16))})`;
          const c2 = `rgb(${Math.min(118, avgR + 54)}, ${Math.min(122, avgG + 56)}, ${Math.min(136, avgB + 64)})`;

          return resolve({ c1, c2, dark: true });
        }

        // 2. Pure White / Colorless Minimalist Covers -> Cool Silver & Slate Frost
        if (lightRatio > 0.78 && avgSat < 0.1 && chromaticBuckets.length === 0) {
          return resolve({ c1: '#8D99AE', c2: '#CBD5E1', dark: false });
        }

        // 3. Chromatic Covers -> Dominant Vivid Cluster + Contrasting Accent Cluster
        const sorted = Array.from(buckets.values())
          .map(b => {
            const c = b.count || 1;
            return {
              r: Math.round(b.rSum / c),
              g: Math.round(b.gSum / c),
              b: Math.round(b.bSum / c),
              lum: b.lumSum / c,
              sat: b.satSum / c,
              score: b.score * (1 + (b.satSum / c) * 1.4)
            };
          })
          .filter(b => b.lum > 14 && b.lum < 245 && (b.sat > 0.14 || avgSat < 0.16))
          .sort((a, b) => b.score - a.score);

        if (sorted.length === 0) return resolve(fallback);

        const liftChromaticForCeramic = (col) => {
          // Lift very dark vibrant colors slightly so they glow richly on ceramic instead of turning muddy grey
          let { r, g, b, lum } = col;
          if (lum < 78) {
            const boost = Math.min(2.1, 86 / Math.max(22, lum));
            r = Math.min(245, Math.round(r * boost));
            g = Math.min(245, Math.round(g * boost));
            b = Math.min(245, Math.round(b * boost));
          }
          return `rgb(${r}, ${g}, ${b})`;
        };

        const primary = sorted[0];
        let secondary = sorted.find((c, i) => {
          if (i === 0) return false;
          const dist = Math.abs(c.r - primary.r) + Math.abs(c.g - primary.g) + Math.abs(c.b - primary.b);
          return dist > 72 && c.sat > 0.18;
        }) || sorted[Math.min(1, sorted.length - 1)];

        resolve({
          c1: liftChromaticForCeramic(primary),
          c2: liftChromaticForCeramic(secondary),
          dark: avgLum < 88
        });
      } catch (e) {
        resolve(fallback);
      }
    };

    let triedRawFallback = false;
    img.onerror = () => {
      if (!triedRawFallback && img.src !== imgUrl && imgUrl.startsWith('http')) {
        triedRawFallback = true;
        img.src = imgUrl;
        return;
      }
      clearTimeout(timer);
      resolve(fallback);
    };

    // Bypass Chromium non-CORS image cache collisions cleanly
    img.src = appendCorsParam(imgUrl);
  });
}

