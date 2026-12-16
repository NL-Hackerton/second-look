import type { UnavailableReason, WorkerRequest, WorkerResponse } from './protocol.ts';

/** Folder under `public/models/` that holds the transformers.js model files. */
export const MODEL_ID = 'second-look-classifier';

export type ModelStatus =
  | { state: 'idle' }
  | { state: 'loading'; progress: number | null }
  | { state: 'ready' }
  | { state: 'unavailable'; reason: UnavailableReason };

type WorkerLike = Pick<Worker, 'postMessage' | 'addEventListener' | 'terminate'>;

/**
 * UI-side handle for the classifier worker. Loading is lazy and never blocks
 * the rule engine: `classify` resolves to null whenever the model is not
 * usable, and the caller keeps its rules-only result.
 */
export class ClassifierClient {
  private status: ModelStatus = { state: 'idle' };
  private readonly listeners = new Set<() => void>();
  private worker: WorkerLike | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, (score: number | null) => void>();
  private readonly createWorker: () => WorkerLike | null;
  private readonly modelRoot: () => string;

  constructor(createWorker: () => WorkerLike | null, modelRoot: () => string) {
    this.createWorker = createWorker;
    this.modelRoot = modelRoot;
  }

  getStatus = (): ModelStatus => this.status;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private setStatus(status: ModelStatus): void {
    this.status = status;
    for (const l of this.listeners) l();
  }

  /** Start loading the model; safe to call more than once. */
  start(): void {
    if (this.status.state !== 'idle') return;
    let worker: WorkerLike | null = null;
    try {
      worker = this.createWorker();
    } catch {
      worker = null;
    }
    if (!worker) {
      this.setStatus({ state: 'unavailable', reason: 'unsupported' });
      return;
    }
    this.worker = worker;
    worker.addEventListener('message', (event: MessageEvent<WorkerResponse>) => this.onMessage(event.data));
    worker.addEventListener('error', () => this.fail('error'));
    this.setStatus({ state: 'loading', progress: null });
    this.send({ type: 'load', modelRoot: this.modelRoot(), modelId: MODEL_ID });
  }

  /** P(scam) from the classifier, or null when the model is unavailable or fails. */
  classify(text: string): Promise<number | null> {
    if (!this.worker || this.status.state === 'unavailable') return Promise.resolve(null);
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      this.send({ type: 'classify', id, text });
    });
  }

  private send(message: WorkerRequest): void {
    this.worker?.postMessage(message);
  }

  private fail(reason: UnavailableReason): void {
    this.setStatus({ state: 'unavailable', reason });
    for (const resolve of this.pending.values()) resolve(null);
    this.pending.clear();
    this.worker?.terminate();
    this.worker = null;
  }

  private onMessage(msg: WorkerResponse): void {
    switch (msg.type) {
      case 'progress':
        this.setStatus({ state: 'loading', progress: msg.progress });
        break;
      case 'ready':
        this.setStatus({ state: 'ready' });
        break;
      case 'unavailable':
        if (msg.detail) console.info(`Second Look: AI model unavailable (${msg.reason}): ${msg.detail}`);
        this.fail(msg.reason);
        break;
      case 'result':
      case 'error': {
        if (msg.type === 'error') console.warn(`Second Look: AI model check failed: ${msg.message}`);
        const resolve = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        resolve?.(msg.type === 'result' ? msg.scam : null);
        break;
      }
    }
  }
}

function browserWorker(): WorkerLike | null {
  if (typeof Worker === 'undefined') return null;
  return new Worker(new URL('./classifier.worker.ts', import.meta.url), { type: 'module', name: 'second-look-classifier' });
}

/** Site-root path of `public/models/`, resolved against the page so it works under any base path. */
function browserModelRoot(): string {
  return new URL(`${import.meta.env.BASE_URL}models/`, document.baseURI).pathname;
}

export const classifier = new ClassifierClient(browserWorker, browserModelRoot);
