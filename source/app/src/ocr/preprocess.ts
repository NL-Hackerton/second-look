/**
 * Screenshot preprocessing for OCR. Chat apps draw text inside colored
 * bubbles on tinted or dark backgrounds; Tesseract's page layout analysis can
 * mistake a bubble on a colored background for a picture and skip its text.
 * This is a polarity-aware local threshold: where the wider neighborhood is
 * light, pixels clearly darker than their local mean are ink; where it is
 * dark, pixels clearly lighter are ink. Dark-on-light and light-on-dark text
 * both become black text on a white page, and flat areas (backgrounds,
 * bubbles, avatars) turn white. Pure function: runs in the browser on canvas
 * pixels and in Node for the evaluation script.
 */

export interface PreprocessOptions {
  /** Half-width of the local window in pixels; default scales with the image (≈1.6% of the shorter side). */
  radius?: number;
  /** Minimum gray-level difference from the local mean to count as ink (default 40). */
  threshold?: number;
}

/**
 * Convert RGBA pixels to a black-and-white RGBA image (same size). Uses an
 * integral image, so the cost is linear in the number of pixels.
 */
export function binarizeLocalContrast(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number, options: PreprocessOptions = {}): Uint8ClampedArray {
  const n = width * height;
  const radius = options.radius ?? Math.max(8, Math.round(Math.min(width, height) * 0.016));
  const threshold = options.threshold ?? 40;
  // The polarity window is wide enough to see the bubble or page around a line of text.
  const wide = radius * 4;
  const gray = new Uint8Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    // Composite over white so transparent pixels count as background.
    const a = rgba[p + 3] / 255;
    const y = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
    gray[i] = Math.round(y * a + 255 * (1 - a));
  }
  // Summed-area table with a zero row and column.
  const w1 = width + 1;
  const sat = new Float64Array(w1 * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += gray[y * width + x];
      sat[(y + 1) * w1 + x + 1] = sat[y * w1 + x + 1] + row;
    }
  }
  const out = new Uint8ClampedArray(n * 4);
  const meanAround = (x: number, y: number, r: number): number => {
    const x0 = Math.max(0, x - r);
    const x1 = Math.min(width, x + r + 1);
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(height, y + r + 1);
    return (sat[y1 * w1 + x1] - sat[y0 * w1 + x1] - sat[y1 * w1 + x0] + sat[y0 * w1 + x0]) / ((x1 - x0) * (y1 - y0));
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const g = gray[y * width + x];
      const mean = meanAround(x, y, radius);
      const lightPage = meanAround(x, y, wide) >= 128;
      const ink = lightPage ? g < mean - threshold : g > mean + threshold;
      const v = ink ? 0 : 255;
      const p = (y * width + x) * 4;
      out[p] = v;
      out[p + 1] = v;
      out[p + 2] = v;
      out[p + 3] = 255;
    }
  }
  return out;
}
