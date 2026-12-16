import { useId, useMemo, useRef, useState } from 'react';
import type { Drill } from '../gym/index.ts';
import { encodeDrills, MAX_DRILLS, shareUrl } from '../share/drillLink.ts';
import { useSettings } from '../settings.ts';

type CopyState = 'idle' | 'copied' | 'failed';

/**
 * "Send this drill to family": packs the drill on screen (already defanged,
 * or a built-in drill) and, if the user wants, the other drills they made
 * from checked messages into a link. The original message is never included.
 */
export function SharePanel({ drill, others }: { drill: Drill; others: readonly Drill[] }) {
  const { t } = useSettings();
  const [open, setOpen] = useState(false);
  const [includeOthers, setIncludeOthers] = useState(false);
  const [copy, setCopy] = useState<CopyState>('idle');
  const panelId = useId();
  const linkId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const extra = useMemo(() => others.filter((d) => d.id !== drill.id).slice(0, MAX_DRILLS - 1), [others, drill.id]);
  const drills = useMemo(() => (includeOthers ? [drill, ...extra] : [drill]), [drill, extra, includeOthers]);
  const link = useMemo(() => {
    if (!open) return null;
    const enc = encodeDrills(drills);
    return enc.ok ? shareUrl(enc.encoded, window.location.href) : null;
  }, [open, drills]);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const copyLink = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopy('copied');
    } catch {
      // Clipboard API missing or blocked: select the text so the user can copy it.
      inputRef.current?.select();
      setCopy('failed');
    }
  };

  const shareLink = async () => {
    if (!link) return;
    try {
      await navigator.share({ title: 'Second Look', text: t('share.message'), url: link });
    } catch (err) {
      // Closing the share sheet rejects with AbortError; that is not a failure.
      if (!(err instanceof DOMException && err.name === 'AbortError')) setCopy('failed');
    }
  };

  return (
    <section className="card share-card" aria-labelledby={`${panelId}-title`}>
      <h2 id={`${panelId}-title`} className="sr-only">
        {t('share.button')}
      </h2>
      <button
        type="button"
        className="btn btn-secondary btn-large"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          setOpen((o) => !o);
          setCopy('idle');
        }}
      >
        <span aria-hidden="true" className="icon">
          ✉
        </span>{' '}
        {t('share.button')}
      </button>
      <div id={panelId} hidden={!open} className="share-panel">
        <p>{t('share.intro')}</p>
        {extra.length > 0 && (
          <label className="check-row">
            <input
              type="checkbox"
              checked={includeOthers}
              onChange={(e) => {
                setIncludeOthers(e.target.checked);
                setCopy('idle');
              }}
            />
            <span>{t('share.includeOthers', { n: extra.length })}</span>
          </label>
        )}
        {open &&
          (link ? (
            <>
              <p className="muted">{t('share.count', { n: drills.length })}</p>
              <label htmlFor={linkId} className="field-label">
                {t('share.linkLabel')}
              </label>
              <input ref={inputRef} id={linkId} className="share-link" type="text" readOnly value={link} onFocus={(e) => e.target.select()} />
              <div className="button-row">
                <button type="button" className="btn btn-primary" onClick={() => void copyLink()}>
                  {t('share.copy')}
                </button>
                {canShare && (
                  <button type="button" className="btn btn-secondary" onClick={() => void shareLink()}>
                    {t('share.native')}
                  </button>
                )}
              </div>
            </>
          ) : (
            <p className="field-error">{t('share.tooLong')}</p>
          ))}
        <p role="status" className="share-status">
          {copy === 'copied' ? t('share.copied') : copy === 'failed' ? t('share.copyFailed') : ''}
        </p>
      </div>
    </section>
  );
}
