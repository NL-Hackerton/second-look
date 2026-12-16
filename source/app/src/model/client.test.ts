import { describe, expect, it } from 'vitest';
import { ClassifierClient, type ModelStatus } from './client.ts';
import type { WorkerRequest, WorkerResponse } from './protocol.ts';

/** In-memory stand-in for the classifier worker. */
class FakeWorker {
  sent: WorkerRequest[] = [];
  terminated = false;
  private listeners: ((e: { data: WorkerResponse }) => void)[] = [];
  postMessage(msg: WorkerRequest) {
    this.sent.push(msg);
  }
  addEventListener(type: string, fn: (e: { data: WorkerResponse }) => void) {
    if (type === 'message') this.listeners.push(fn);
  }
  terminate() {
    this.terminated = true;
  }
  reply(data: WorkerResponse) {
    for (const l of this.listeners) l({ data });
  }
}

function setup() {
  const worker = new FakeWorker();
  const client = new ClassifierClient(() => worker as unknown as Worker, () => '/app/models/');
  const seen: ModelStatus[] = [];
  client.subscribe(() => seen.push(client.getStatus()));
  return { worker, client, seen };
}

describe('ClassifierClient', () => {
  it('reports progress, then classifies once ready', async () => {
    const { worker, client, seen } = setup();
    client.start();
    client.start();
    expect(worker.sent).toEqual([{ type: 'load', modelRoot: '/app/models/', modelId: 'second-look-classifier' }]);
    worker.reply({ type: 'progress', progress: 0.5 });
    worker.reply({ type: 'ready', backend: 'wasm' });
    expect(seen.map((s) => s.state)).toEqual(['loading', 'loading', 'ready']);
    expect(seen[1]).toEqual({ state: 'loading', progress: 0.5 });

    const pending = client.classify('Pay now with gift cards');
    const request = worker.sent[1];
    expect(request).toMatchObject({ type: 'classify', text: 'Pay now with gift cards' });
    worker.reply({ type: 'result', id: request.type === 'classify' ? request.id : -1, scam: 0.87 });
    await expect(pending).resolves.toBe(0.87);
  });

  it('a request made while loading resolves to null if the model turns out to be missing', async () => {
    const { worker, client } = setup();
    client.start();
    const pending = client.classify('hello');
    worker.reply({ type: 'unavailable', reason: 'missing' });
    await expect(pending).resolves.toBeNull();
    expect(client.getStatus()).toEqual({ state: 'unavailable', reason: 'missing' });
    expect(worker.terminated).toBe(true);
    await expect(client.classify('again')).resolves.toBeNull();
  });

  it('is unavailable without Worker support', async () => {
    const client = new ClassifierClient(() => null, () => '');
    client.start();
    expect(client.getStatus()).toEqual({ state: 'unavailable', reason: 'unsupported' });
    await expect(client.classify('x')).resolves.toBeNull();
  });
});
