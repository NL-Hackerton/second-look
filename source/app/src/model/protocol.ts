/** Messages between the UI thread and the classifier worker. */

export type WorkerRequest =
  | {
      type: 'load';
      /**
       * Path (from the site root, no origin) of the folder that holds model
       * folders, ending in `/`. transformers.js 4.3 only checks for local
       * tokenizer files when `localModelPath` is a path rather than a URL.
       */
      modelRoot: string;
      /** Model folder name inside `modelRoot`. */
      modelId: string;
    }
  | { type: 'classify'; id: number; text: string };

/** `missing`: no model files deployed; `unsupported`: no WebAssembly; `error`: load failed. */
export type UnavailableReason = 'missing' | 'unsupported' | 'error';

export type WorkerResponse =
  | { type: 'progress'; /** 0..1, or null when total sizes are unknown. */ progress: number | null }
  | { type: 'ready'; backend: string }
  | { type: 'unavailable'; reason: UnavailableReason; detail?: string }
  | { type: 'result'; id: number; scam: number }
  | { type: 'error'; id: number; message: string };
