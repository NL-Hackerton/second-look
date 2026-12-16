import type { WebWorkerMLCEngine } from '@mlc-ai/web-llm';
import type { RiskLevel } from '../engine/index.ts';
import { buildMessages, LLM_MODEL_ID, recordOutcome, validateExplanation, type DiscardReason, type ExplainInput } from './explain.ts';

/**
 * Optional WebLLM explanation layer. Off unless the page is opened with
 * `?webllm=1` (it has not been verified end to end in a WebGPU-capable
 * headless run), and only offered when the browser exposes WebGPU. The
 * library, its worker and the model (about 430 MB) load only after the user
 * asks for an explanation.
 */
export function llmAvailable(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('webllm') === '1' && 'gpu' in navigator;
}

export type LlmResult = { ok: true; text: string } | { ok: false; reason: DiscardReason | 'load_failed' };

let engine: Promise<WebWorkerMLCEngine> | null = null;

function loadEngine(onProgress: (fraction: number) => void): Promise<WebWorkerMLCEngine> {
  engine ??= (async () => {
    // Loaded on demand only: the library is several megabytes and most visitors never ask.
    const { CreateWebWorkerMLCEngine } = await import('@mlc-ai/web-llm');
    const worker = new Worker(new URL('./llm.worker.ts', import.meta.url), { type: 'module', name: 'second-look-llm' });
    return CreateWebWorkerMLCEngine(worker, LLM_MODEL_ID, { initProgressCallback: (r) => onProgress(r.progress) });
  })();
  engine.catch(() => {
    engine = null;
  });
  return engine;
}

/** Generate and validate a plain-words explanation; never throws. */
export async function explainInPlainWords(input: ExplainInput, risk: RiskLevel, onProgress: (fraction: number) => void): Promise<LlmResult> {
  let llm: WebWorkerMLCEngine;
  try {
    llm = await loadEngine(onProgress);
  } catch (err) {
    console.info('Second Look: language model unavailable', err);
    return { ok: false, reason: 'load_failed' };
  }
  try {
    const reply = await llm.chat.completions.create({
      messages: buildMessages(input),
      temperature: 0.3,
      frequency_penalty: 0.6,
      presence_penalty: 0.3,
      max_tokens: 180,
      extra_body: { enable_thinking: false },
    });
    const choice = reply.choices[0];
    // An answer cut off at the token limit is incomplete: treat it as too long.
    const result = choice?.finish_reason === 'length' ? ({ ok: false, reason: 'too_long' } as const) : validateExplanation(choice?.message?.content ?? '', input, risk);
    recordOutcome(result);
    // Stays on this device (developer console only), for checking why outputs are discarded.
    if (!result.ok) console.info(`Second Look: plain-words output discarded (${result.reason}):`, choice?.message?.content ?? '');
    return result;
  } catch (err) {
    console.info('Second Look: language model generation failed', err);
    return { ok: false, reason: 'load_failed' };
  }
}
