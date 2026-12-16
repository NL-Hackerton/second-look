import { useMemo, useSyncExternalStore } from 'react';
import { TAXONOMY } from '../engine/taxonomy.ts';
import type { Drill } from '../gym/index.ts';
import { LANG_NAMES } from '../i18n/index.ts';
import { decodeDrills, payloadFromHash } from '../share/drillLink.ts';
import { useSettings } from '../settings.ts';

function subscribeHash(listener: () => void): () => void {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

/** Landing screen for a family share link (`#/drill?d=...`). Nothing is opened until the user asks. */
export function ReceiveScreen({ onOpen, onDecline }: { onOpen: (drills: Drill[]) => void; onDecline: () => void }) {
  const { t, settings } = useSettings();
  const hash = useSyncExternalStore(
    subscribeHash,
    () => window.location.hash,
    () => '',
  );
  const decoded = useMemo(() => decodeDrills(payloadFromHash(hash)), [hash]);

  if (!decoded.ok) {
    return (
      <section aria-labelledby="receive-title" className="screen">
        <h1 id="receive-title" tabIndex={-1}>
          {t('receive.badTitle')}
        </h1>
        <p className="card notice" role="alert">
          {t(`receive.bad.${decoded.reason}`)}
        </p>
        <div className="button-row">
          <button type="button" className="btn btn-primary btn-large" onClick={onDecline}>
            {t('receive.practice')}
          </button>
        </div>
      </section>
    );
  }

  const { drills } = decoded;
  const langs = [...new Set(drills.map((d) => d.lang))].map((l) => LANG_NAMES[l].label).join(', ');
  const tactics = [...new Set(drills.flatMap((d) => d.spans.map((s) => s.tactic)))];
  return (
    <section aria-labelledby="receive-title" className="screen">
      <h1 id="receive-title" tabIndex={-1}>
        {t('receive.title')}
      </h1>
      <div className="card receive-card">
        <p className="lead">{t('receive.intro')}</p>
        <p>
          {t('receive.count', { n: drills.length })}
          {' · '}
          {t('receive.langs', { langs })}
        </p>
        {tactics.length > 0 && (
          <ul className="chip-row" aria-label={t('tactics.title')}>
            {tactics.map((tactic) => (
              <li key={tactic}>
                <span className={`chip t-${tactic}`}>{TAXONOMY[tactic].name[settings.lang]}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="button-row">
          <button type="button" className="btn btn-primary btn-large" onClick={() => onOpen(drills)}>
            {t('receive.open')}
          </button>
        </div>
      </div>
    </section>
  );
}
