/// <reference lib="webworker" />
/**
 * Classifier worker. Loads the fine-tuned scam classifier with
 * transformers.js (ONNX Runtime Web, WASM backend, one thread) from files
 * served by this site, and classifies text on request. Nothing is fetched
 * from third-party hosts: remote models are disabled and the ONNX Runtime
 * WASM files are bundled with the app.
 *
 * The worker downloads every file itself (one request each, with byte
 * progress) into a versioned Cache Storage bucket, and hands transformers.js
 * that bucket as its cache. Otherwise transformers.js 4.3 requests each
 * local file twice in parallel (an existence check and the real load).
 */
import asyncifyMjs from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';
import asyncifyWasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import plainMjs from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url';
import plainWasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import type { TextClassificationPipeline } from '@huggingface/transformers';
import type { WorkerRequest, WorkerResponse } from './protocol.ts';

declare const self: DedicatedWorkerGlobalScope;

/** Files of a transformers.js text-classification model with int8 weights. */
const MODEL_FILES = ['config.json', 'tokenizer_config.json', 'tokenizer.json', 'onnx/model_quantized.onnx'] as const;
const CACHE_PREFIX = 'second-look-model-';

let classifier: TextClassificationPipeline | null = null;
let loading: Promise<void> | null = null;

function post(message: WorkerResponse): void {
  self.postMessage(message);
}

/** Fetch a file and report decoded byte progress. */
async function fetchWithProgress(url: string, onProgress: (loaded: number) => void): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`${url}: HTTP ${res.status}`);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    onProgress(loaded);
  }
  const out = new Uint8Array(loaded);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out.buffer;
}

/**
 * Safari older than 26, from the user agent alone (`navigator.vendor` does
 * not exist in workers, so transformers.js's own check cannot see it here).
 */
function isSafariBelow26(): boolean {
  const ua = navigator.userAgent;
  if (!/Safari\//.test(ua) || /Chrome|Chromium|CriOS|FxiOS|EdgiOS|OPiOS|Android/i.test(ua)) return false;
  const version = ua.match(/Version\/(\d+)/);
  return version !== null && Number(version[1]) < 26;
}

/** Uncompressed size (null if unknown) and a change validator from a HEAD request. */
async function head(url: string): Promise<{ size: number | null; validator: string }> {
  try {
    const res = await fetch(url, { method: 'HEAD', cache: 'no-cache' });
    const n = Number(res.headers.get('content-length'));
    const size = res.ok && n > 0 && !res.headers.get('content-encoding') ? n : null;
    return { size, validator: res.headers.get('etag') ?? res.headers.get('last-modified') ?? String(size ?? '') };
  } catch {
    return { size: null, validator: '' };
  }
}

/**
 * Whether the model folder is deployed. Static servers with an SPA fallback
 * answer missing files with index.html, so the body must parse as a model config.
 */
async function modelPresent(configUrl: string): Promise<string | null> {
  try {
    const res = await fetch(configUrl, { cache: 'no-cache' });
    if (!res.ok) return null;
    const text = await res.text();
    const config: unknown = JSON.parse(text);
    return typeof config === 'object' && config !== null && 'id2label' in config ? text : null;
  } catch {
    return null;
  }
}

/** Short stable hash for cache names. */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

interface FileCache {
  match(key: string): Promise<Response | undefined>;
  put(key: string, response: Response): Promise<void>;
}

/**
 * Cache Storage bucket for one model version (older versions are deleted),
 * or an in-memory map where Cache Storage is unavailable (some private modes).
 */
async function openCache(version: string, keep: readonly string[]): Promise<FileCache> {
  const abs = (key: string) => new URL(key, self.location.href).href;
  try {
    const name = CACHE_PREFIX + version;
    for (const key of await caches.keys()) if (key.startsWith(CACHE_PREFIX) && key !== name) await caches.delete(key);
    const store = await caches.open(name);
    // Drop runtime binaries from earlier app builds (their URLs carry a content hash).
    for (const request of await store.keys()) if (!keep.includes(request.url)) await store.delete(request);
    return {
      match: async (key) => (await store.match(abs(key))) ?? undefined,
      put: (key, response) => store.put(abs(key), response),
    };
  } catch {
    const memory = new Map<string, Response>();
    return {
      match: async (key) => memory.get(abs(key))?.clone(),
      put: async (key, response) => {
        memory.set(abs(key), response);
      },
    };
  }
}

async function load(modelRoot: string, modelId: string): Promise<void> {
  if (typeof WebAssembly === 'undefined') {
    post({ type: 'unavailable', reason: 'unsupported' });
    return;
  }
  const modelDir = `${modelRoot}${modelId}/`;
  const config = await modelPresent(new URL(`${modelDir}config.json`, self.location.href).href);
  if (config === null) {
    post({ type: 'unavailable', reason: 'missing' });
    return;
  }

  // Safari before 26 without WebGPU cannot run the asyncify build (same rule as transformers.js).
  const plain = isSafariBelow26() && !('gpu' in navigator);
  const wasmUrl = new URL(plain ? plainWasm : asyncifyWasm, self.location.href).href;
  const mjsUrl = new URL(plain ? plainMjs : asyncifyMjs, self.location.href).href;
  const fileUrls = MODEL_FILES.map((f) => new URL(`${modelDir}${f}`, self.location.href).href);

  // Sizes for byte-weighted progress; the weights file's validator versions the cache.
  const heads = await Promise.all([wasmUrl, ...fileUrls].map(head));
  const cache = await openCache(hash(`${config}|${heads[heads.length - 1].validator}`), [wasmUrl, ...fileUrls]);
  const total = heads.reduce((sum, h) => sum + (h.size ?? 0), 0);
  let done = 0;
  let lastSent = -1;
  const report = (current: number) => {
    const percent = total > 0 ? Math.min(100, Math.floor(((done + current) / total) * 100)) : -1;
    if (percent === lastSent) return;
    lastSent = percent;
    post({ type: 'progress', progress: percent < 0 ? null : percent / 100 });
  };
  report(0);

  /** Make sure a file is cached, downloading it if needed; returns its bytes when asked to. */
  const obtain = async (url: string, size: number | null, needBytes: boolean): Promise<ArrayBuffer | null> => {
    const cached = await cache.match(url);
    let buffer: ArrayBuffer | null = null;
    if (cached) {
      if (needBytes) buffer = await cached.arrayBuffer();
    } else {
      // Files of unknown size count toward progress only once complete.
      buffer = await fetchWithProgress(url, size ? report : () => {});
      const type = url.endsWith('.json') ? 'application/json' : 'application/octet-stream';
      await cache.put(url, new Response(buffer, { headers: { 'content-type': type, 'content-length': String(buffer.byteLength) } }));
    }
    done += size ?? 0;
    report(0);
    return buffer;
  };

  const wasmBinary = await obtain(wasmUrl, heads[0].size, true);
  for (let i = 0; i < fileUrls.length; i++) await obtain(fileUrls[i], heads[i + 1].size, false);
  if (!wasmBinary) throw new Error('ONNX Runtime WASM binary is empty');

  // Dynamic import keeps transformers.js (about 1 MB) out of the worker's
  // first chunk, so a missing model costs only the small probe above.
  const { env, pipeline } = await import('@huggingface/transformers');
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  // A site-root path, not a URL: transformers.js 4.3 skips local existence checks for URLs.
  env.localModelPath = modelRoot;
  env.useBrowserCache = false;
  env.useCustomCache = true;
  env.customCache = cache;
  env.useWasmCache = false;
  const onnx = env.backends.onnx;
  if (!onnx.wasm) throw new Error('ONNX Runtime WASM backend is missing');
  // GitHub Pages cannot send COOP/COEP headers, so SharedArrayBuffer threads are unavailable.
  onnx.wasm.numThreads = 1;
  onnx.wasm.proxy = false;
  onnx.wasm.wasmPaths = { mjs: mjsUrl, wasm: wasmUrl };
  onnx.wasm.wasmBinary = wasmBinary;

  classifier = await pipeline('text-classification', modelId, { device: 'wasm', dtype: 'q8' });
  post({ type: 'ready', backend: plain ? 'wasm' : 'wasm-asyncify' });
}

const MODEL_INPUT_PREFIX = 'query: ';

async function classify(id: number, text: string): Promise<void> {
  if (loading) await loading;
  if (!classifier) {
    post({ type: 'error', id, message: 'Model not loaded' });
    return;
  }
  try {
    // The shipped model was fine-tuned with the multilingual-e5 "query: " prefix (see MODEL_CARD.md).
    const output = (await classifier(`${MODEL_INPUT_PREFIX}${text}`, { top_k: null })) as { label: string; score: number }[];
    const scam = output.find((o) => o.label.toLowerCase() === 'scam');
    const legit = output.find((o) => o.label.toLowerCase() === 'legit');
    const score = scam ? scam.score : legit ? 1 - legit.score : null;
    if (score === null) throw new Error(`Unexpected labels: ${output.map((o) => o.label).join(', ')}`);
    post({ type: 'result', id, scam: score });
  } catch (err) {
    post({ type: 'error', id, message: err instanceof Error ? err.message : String(err) });
  }
}

self.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  if (msg.type === 'load') {
    loading ??= load(msg.modelRoot, msg.modelId).catch((err: unknown) => {
      classifier = null;
      post({ type: 'unavailable', reason: 'error', detail: err instanceof Error ? err.message : String(err) });
    });
  } else {
    void classify(msg.id, msg.text);
  }
});
