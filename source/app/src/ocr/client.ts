import type { Worker as TesseractWorker, WorkerParams } from 'tesseract.js';
import type { Lang } from '../engine/taxonomy.ts';
import { cleanOcrText } from './cleanup.ts';
import { binarizeLocalContrast } from './preprocess.ts';
import { OCR_ASSET_DIR, OCR_CORE_DIR, OCR_LANG_DIR, OCR_OEM, OCR_PARAMS, OCR_WORKER_FILE, ocrLanguages } from './config.ts';

/**
 * Screenshot text recognition with Tesseract.js. Everything loads on first
 * use: the library chunk, then its Web Worker, the WASM core and the
 * traineddata, all from this site (`public/ocr/`, never a CDN). The image is
 * passed to the worker in memory and never stored or sent anywhere.
 */

export type OcrPhase = 'preparing' | 'reading';
export type OcrProgress = (phase: OcrPhase, progress: number) => void;

export interface OcrResult {
  /** Cleaned text for the message box. */
  text: string;
  /** Raw Tesseract output, before cleanup. */
  raw: string;
}

let active: { key: string; worker: Promise<TesseractWorker> } | null = null;
let report: OcrProgress | null = null;

function assetUrl(path: string): string {
  return new URL(`${OCR_ASSET_DIR}/${path}`, new URL(import.meta.env.BASE_URL, document.baseURI)).href;
}

async function getWorker(langs: string[]): Promise<TesseractWorker> {
  const key = langs.join('+');
  if (active?.key === key) return active.worker;
  if (active) void discard();
  const worker = (async () => {
    // Dynamic import keeps Tesseract.js out of the startup bundle until a screenshot is used.
    const { createWorker } = await import('tesseract.js');
    const w = await createWorker(langs, OCR_OEM, {
      workerPath: assetUrl(OCR_WORKER_FILE),
      corePath: assetUrl(OCR_CORE_DIR),
      langPath: assetUrl(OCR_LANG_DIR),
      gzip: true,
      logger: (m) => {
        if (typeof m.progress !== 'number') return;
        report?.(m.status === 'recognizing text' ? 'reading' : 'preparing', m.progress);
      },
    });
    await w.setParameters({ ...OCR_PARAMS } as unknown as Partial<WorkerParams>);
    return w;
  })();
  active = { key, worker };
  // A failed start must not poison later attempts.
  worker.catch(() => {
    if (active?.worker === worker) active = null;
  });
  return worker;
}

/** Stop and release the worker (also used to cancel a running recognition). */
export async function discard(): Promise<void> {
  const current = active;
  active = null;
  if (!current) return;
  try {
    await (await current.worker).terminate();
  } catch {
    // The worker failed to start; nothing to release.
  }
}

/** Pixel budget for preprocessing and recognition (a 1170 x 2532 phone screenshot is about 3 MP). */
const MAX_PIXELS = 8_000_000;
/** Narrow images (resized by a messenger) are enlarged so text is tall enough for Tesseract. */
const MIN_WIDTH = 900;

type Canvas = OffscreenCanvas | HTMLCanvasElement;

/**
 * Decode the image, scale it into a useful size range and binarize it
 * (see `preprocess.ts`). Everything stays in memory.
 */
export async function prepareImage(image: Blob): Promise<Canvas> {
  const bitmap = await createImageBitmap(image);
  try {
    const pixels = bitmap.width * bitmap.height;
    let scale = bitmap.width < MIN_WIDTH ? Math.min(2, MIN_WIDTH / bitmap.width) : 1;
    if (pixels * scale * scale > MAX_PIXELS) scale = Math.sqrt(MAX_PIXELS / pixels);
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    let canvas: Canvas;
    if (typeof OffscreenCanvas !== 'undefined') canvas = new OffscreenCanvas(width, height);
    else {
      canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
    if (!ctx) throw new Error('2D canvas unavailable');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, width, height);
    const data = ctx.getImageData(0, 0, width, height);
    data.data.set(binarizeLocalContrast(data.data, width, height));
    ctx.putImageData(data, 0, 0);
    return canvas;
  } finally {
    bitmap.close();
  }
}

/**
 * Recognize the text in an image. Languages: the UI language first, plus
 * English. Rejects with an `AbortError` when `signal` aborts; the worker is
 * then terminated and the next call starts a fresh one.
 */
export async function recognizeImage(image: Blob, lang: Lang, onProgress: OcrProgress, signal?: AbortSignal): Promise<OcrResult> {
  const aborted = () => new DOMException('OCR cancelled', 'AbortError');
  if (signal?.aborted) throw aborted();
  report = onProgress;
  const onAbort = () => void discard();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const [worker, page] = await Promise.all([getWorker(ocrLanguages(lang)), prepareImage(image)]);
    if (signal?.aborted) throw aborted();
    const { data } = await worker.recognize(page);
    if (signal?.aborted) throw aborted();
    return { text: cleanOcrText(data.text), raw: data.text };
  } catch (err) {
    if (signal?.aborted) throw aborted();
    throw err;
  } finally {
    signal?.removeEventListener('abort', onAbort);
    if (report === onProgress) report = null;
  }
}
