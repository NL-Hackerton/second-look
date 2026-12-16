import { useState } from 'react';
import type { RiskLevel } from '../engine/index.ts';
import { explainInPlainWords } from '../llm/client.ts';
import type { DiscardReason, ExplainInput } from '../llm/explain.ts';
import { useSettings } from '../settings.ts';

type State =
  | { state: 'idle' }
  | { state: 'loading'; progress: number }
  | { state: 'done'; text: string; discarded: DiscardReason | null }
  | { state: 'failed' };

/**
 * "Explain in plain words": optional on-device language model. Shown only
 * when `llmAvailable()`; nothing loads before the click, and the rule-based
 * explanations stay on screen whatever happens.
 */
export function PlainWords({ input, risk, template }: { input: ExplainInput; risk: RiskLevel; template: string }) {
  const { t } = useSettings();
  const [s, setS] = useState<State>({ state: 'idle' });

  const run = async () => {
    setS({ state: 'loading', progress: 0 });
    const result = await explainInPlainWords(input, risk, (progress) => setS({ state: 'loading', progress }));
    if (result.ok) setS({ state: 'done', text: result.text, discarded: null });
    else if (result.reason === 'load_failed') setS({ state: 'failed' });
    else setS({ state: 'done', text: template, discarded: result.reason });
  };

  return (
    <div className="plain-words">
      {s.state === 'idle' && (
        <button type="button" className="btn btn-secondary" onClick={() => void run()}>
          {t('llm.button')}
        </button>
      )}
      <div role="status">
        {s.state === 'loading' && (
          <p>{s.progress < 1 ? t('llm.loading', { pct: Math.floor(s.progress * 100) }) : t('llm.writing')}</p>
        )}
        {s.state === 'failed' && <p className="notice">{t('llm.failed')}</p>}
      </div>
      {s.state === 'done' && (
        <div className="plain-words-result" lang={input.lang} data-discard-reason={s.discarded ?? undefined}>
          <h4>{t('llm.title')}</h4>
          <p>{s.text}</p>
          <p className="muted">{s.discarded ? t('llm.discarded') : t('llm.note')}</p>
        </div>
      )}
    </div>
  );
}
