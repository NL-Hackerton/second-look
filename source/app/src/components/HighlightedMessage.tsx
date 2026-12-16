import { useId } from 'react';
import { toSegments, type EvidenceSpan } from '../engine/index.ts';
import { TAXONOMY } from '../engine/taxonomy.ts';
import { useSettings } from '../settings.ts';

/**
 * The analyzed message with evidence spans highlighted by color, underline
 * and a tactic label chip. Each highlight is focusable and shows the
 * tactic's meaning as a tooltip (bottom sheet on narrow screens).
 */
/** `lang` is the message's language; tooltips use the UI language. */
export function HighlightedMessage({ text, spans, lang: messageLang }: { text: string; spans: readonly EvidenceSpan[]; lang: string }) {
  const { settings, t } = useSettings();
  const lang = settings.lang;
  const baseId = useId();
  const segments = toSegments(text, spans);

  return (
    <p className="message highlighted" lang={messageLang}>
      {segments.map((seg) => {
        if (seg.tactics.length === 0) return <span key={seg.start}>{seg.text}</span>;
        const primary = seg.tactics[0];
        const tipId = `${baseId}-tip-${seg.start}`;
        // A chip closes each span, after its last segment.
        const endingHere = [...new Set(spans.filter((s) => s.end === seg.end && seg.tactics.includes(s.tactic)).map((s) => s.tactic))];
        const names = seg.tactics.map((tactic) => TAXONOMY[tactic].name[lang]);
        return (
          <span key={seg.start} className="ev-wrap">
            <mark className={`ev t-${primary}${seg.tactics.length > 1 ? ' ev-multi' : ''}`} tabIndex={0} aria-describedby={tipId}>
              {seg.text}
              <span role="tooltip" id={tipId} className="tip" lang={lang}>
                <span className="sr-only">{t('message.sr', { names: names.join(', ') })} </span>
                {seg.tactics.map((tactic) => (
                  <span key={tactic} className="tip-row">
                    <strong aria-hidden="true">{TAXONOMY[tactic].name[lang]}: </strong>
                    {TAXONOMY[tactic].definition[lang]}
                  </span>
                ))}
              </span>
            </mark>
            {endingHere.map((tactic) => (
              <span key={tactic} className={`chip t-${tactic}`} lang={lang}>
                <span className="sr-only"> (</span>
                {TAXONOMY[tactic].name[lang]}
                <span className="sr-only">)</span>
              </span>
            ))}
          </span>
        );
      })}
    </p>
  );
}
