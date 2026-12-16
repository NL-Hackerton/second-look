import type { Lang } from '../engine/taxonomy.ts';

/**
 * Tesseract configuration shared by the browser client and the Node
 * evaluation script (`scripts/ocr-eval/`), so the measured error rate is the
 * error rate of the shipped setup. Pure module: no DOM, no imports at runtime.
 */

/** Tesseract traineddata code per UI language. */
export const TESSERACT_CODES: Record<Lang, string> = { en: 'eng', ko: 'kor', es: 'spa' };

/** Recognition languages: the UI language first, plus English (links, brand names). */
export function ocrLanguages(lang: Lang): string[] {
  const primary = TESSERACT_CODES[lang];
  return primary === 'eng' ? ['eng'] : [primary, 'eng'];
}

/** OEM 1 = LSTM only: smallest core build and the `best_int` models. */
export const OCR_OEM = 1;

/** Page segmentation and output parameters. */
export const OCR_PARAMS = {
  // 4 = a single column of text of variable sizes: one chat thread. On the synthetic
  // screenshot set it lowered Korean CER from 10.8% (3, automatic) to 4.3% with equal
  // or lower CER for English and Spanish (docs/eval/OCR.md).
  tessedit_pageseg_mode: '4',
  // Keep spacing between Korean words as rendered.
  preserve_interword_spaces: '1',
} as const;

/** Paths relative to the app base URL; files are copied by `scripts/copy-ocr-assets.mjs`. */
export const OCR_ASSET_DIR = 'ocr';
export const OCR_WORKER_FILE = 'worker.min.js';
export const OCR_CORE_DIR = 'core';
export const OCR_LANG_DIR = 'lang';
