import { useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react';
import { TACTIC_IDS, TAXONOMY, type TacticId } from '../engine/taxonomy.ts';
import {
  ALL_DRILLS,
  createMastery,
  gradeDrill,
  loadMastery,
  MAX_BOX,
  memoryStore,
  nextDrill,
  recordResult,
  saveMastery,
  tokenRanges,
  type Drill,
  type GradeResult,
  type KeyValueStore,
  type MasteryState,
  type PhraseKind,
  type TacticStatus,
} from '../gym/index.ts';
import { focusAndReveal } from '../hooks.ts';
import { endsRun, inheritedTactic, marksToSelections, runAround, type Marks } from '../practice/selection.ts';
import { useSettings } from '../settings.ts';
import { ReadAloud } from '../components/ReadAloud.tsx';
import { SharePanel } from '../components/SharePanel.tsx';

const SOURCE_LABEL = { bank: 'practice.fromBank', from_message: 'practice.fromMessage', shared: 'practice.fromFamily' } as const;

/** Grading tolerance for tapped words: a word or two inside a longer phrase still counts. */
const GRADE_OPTIONS = { minOverlapOfLonger: 0.1 } as const;

const fallbackStore = memoryStore();
function masteryStore(): KeyValueStore {
  try {
    return typeof localStorage === 'undefined' ? fallbackStore : localStorage;
  } catch {
    return fallbackStore;
  }
}

interface PracticeProps {
  drill: Drill | null;
  setDrill: (drill: Drill | null) => void;
  /** Drills still to come from a family share link. */
  queue: readonly Drill[];
  setQueue: (queue: Drill[]) => void;
  /** Drills made from checked messages this session, offered for sharing. */
  made: readonly Drill[];
}

export function PracticeScreen({ drill, setDrill, queue, setQueue, made }: PracticeProps) {
  const { t, settings } = useSettings();
  const [mastery, setMastery] = useState<MasteryState>(() => loadMastery(masteryStore()));
  const [round, setRound] = useState(0);
  // Read through a ref so that grading (a mastery change) never replaces the drill on screen.
  const masteryRef = useRef(mastery);
  useEffect(() => {
    masteryRef.current = mastery;
  }, [mastery]);

  // Pick a bank drill when there is none, or when the current bank drill is in another language.
  useEffect(() => {
    if (!drill || (drill.source === 'bank' && drill.lang !== settings.lang)) {
      setDrill(nextDrill(ALL_DRILLS, masteryRef.current, { lang: settings.lang }));
    }
  }, [drill, settings.lang, setDrill]);

  const record = (d: Drill, result: GradeResult) => {
    const next = recordResult(mastery, d, result);
    saveMastery(masteryStore(), next);
    setMastery(next);
  };

  return (
    <section aria-labelledby="practice-title" className="screen">
      <h1 id="practice-title" tabIndex={-1}>
        {t('practice.title')}
      </h1>
      <p className="lead">{t('practice.intro')}</p>
      {drill ? (
        <DrillBoard
          key={`${round}:${drill.id}`}
          drill={drill}
          onGraded={record}
          queued={queue.length}
          onNext={() => {
            setRound((r) => r + 1);
            if (queue.length > 0) {
              setDrill(queue[0]);
              setQueue(queue.slice(1));
            } else {
              setDrill(nextDrill(ALL_DRILLS, mastery, { lang: settings.lang }));
            }
          }}
        />
      ) : (
        <p className="card">{t('practice.none')}</p>
      )}
      {drill && <SharePanel key={drill.id} drill={drill} others={made} />}
      <MasteryView
        mastery={mastery}
        onReset={() => {
          const fresh = createMastery();
          saveMastery(masteryStore(), fresh);
          setMastery(fresh);
        }}
      />
    </section>
  );
}

function DrillBoard({ drill, queued, onGraded, onNext }: { drill: Drill; queued: number; onGraded: (d: Drill, r: GradeResult) => void; onNext: () => void }) {
  const { t, settings } = useSettings();
  const lang = settings.lang;
  const tokens = useMemo(() => tokenRanges(drill.text), [drill.text]);
  const [marks, setMarks] = useState<Marks>(new Map());
  const [active, setActive] = useState<number | null>(null);
  const [graded, setGraded] = useState<{ result: GradeResult; marks: Marks } | null>(null);
  const wordRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const chooserRef = useRef<HTMLDivElement>(null);
  const resultRef = useRef<HTMLHeadingElement>(null);
  const chooserTitleId = useId();

  useEffect(() => {
    if (active !== null) chooserRef.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"], button')?.focus();
  }, [active]);
  useEffect(() => {
    if (graded) focusAndReveal(resultRef.current);
  }, [graded]);

  const closeChooser = (returnTo: number | null) => {
    setActive(null);
    if (returnTo !== null) wordRefs.current[returnTo]?.focus();
  };

  const tapWord = (i: number) => {
    if (!marks.has(i)) {
      const next = new Map(marks);
      next.set(i, inheritedTactic(i, marks));
      setMarks(next);
    }
    setActive(i);
  };

  const label = (i: number, tactic: TacticId | null) => {
    // Relabel the whole phrase the word belongs to.
    const next = new Map(marks);
    for (const j of runAround(i, tokens.length, marks)) next.set(j, tactic);
    setMarks(next);
    closeChooser(i);
  };

  const unmark = (i: number) => {
    const next = new Map(marks);
    next.delete(i);
    setMarks(next);
    closeChooser(i);
  };

  const grade = (verdict: boolean | undefined) => {
    const selections = marksToSelections(tokens, marks);
    const result = gradeDrill(drill, selections, verdict, GRADE_OPTIONS);
    setActive(null);
    setGraded({ result, marks });
    onGraded(drill, result);
  };

  const activeTactic = active !== null ? (marks.get(active) ?? null) : null;

  return (
    <div className="drill">
      <div className="card">
        <p className="drill-meta">
          <span className="badge">{t(SOURCE_LABEL[drill.source])}</span>
          {drill.source === 'bank' && <span className="muted">{t('practice.difficulty', { n: drill.difficulty })}</span>}
          {queued > 0 && <span className="muted">{t('practice.queue', { n: queued })}</span>}
        </p>

        {graded ? (
          <RevealedMessage drill={drill} tokens={tokens} marks={graded.marks} />
        ) : (
          <>
            <p className="message words" role="group" aria-label={t('practice.messageLabel')} lang={drill.lang}>
              {tokens.map((tok, i) => {
                const gap = drill.text.slice(i === 0 ? 0 : tokens[i - 1].end, tok.start);
                const marked = marks.has(i);
                const tactic = marks.get(i) ?? null;
                const name = tactic ? TAXONOMY[tactic].name[lang] : null;
                return (
                  <span key={tok.start}>
                    {gap}
                    <button
                      type="button"
                      ref={(el) => {
                        wordRefs.current[i] = el;
                      }}
                      className={`word${marked ? ` marked${tactic ? ` t-${tactic}` : ' t-unsure'}` : ''}${active === i ? ' active' : ''}`}
                      aria-pressed={marked}
                      onClick={() => tapWord(i)}
                    >
                      {tok.text}
                      {marked && (
                        <span className="sr-only" lang={lang}>
                          {' '}
                          ({name ? t('practice.srMarkedAs', { name }) : t('practice.srMarked')})
                        </span>
                      )}
                    </button>
                    {marked && endsRun(i, marks) && (
                      <span className={`chip ${tactic ? `t-${tactic}` : 't-unsure'}`} aria-hidden="true" lang={lang}>
                        {name ?? '?'}
                      </span>
                    )}
                    {i === tokens.length - 1 && drill.text.slice(tok.end)}
                  </span>
                );
              })}
            </p>
            <p className="muted" aria-live="polite">
              {t('practice.markedCount', { n: marks.size })}
            </p>

            {active !== null && (
              <div className="chooser" ref={chooserRef} role="group" aria-labelledby={chooserTitleId}>
                <h2 id={chooserTitleId} className="chooser-title">
                  {t('practice.choose', { word: tokens[active].text })}
                </h2>
                <div className="chip-grid">
                  {TACTIC_IDS.map((tactic) => (
                    <button
                      key={tactic}
                      type="button"
                      className={`btn btn-chip t-${tactic}`}
                      aria-pressed={activeTactic === tactic}
                      aria-describedby={`${chooserTitleId}-${tactic}`}
                      onClick={() => label(active, tactic)}
                    >
                      <span className="swatch" aria-hidden="true" />
                      {TAXONOMY[tactic].name[lang]}
                      <span id={`${chooserTitleId}-${tactic}`} className="chip-desc">
                        {TAXONOMY[tactic].definition[lang]}
                      </span>
                    </button>
                  ))}
                </div>
                <div className="button-row">
                  <button type="button" className="btn btn-secondary" aria-pressed={activeTactic === null} onClick={() => label(active, null)}>
                    {t('practice.notSure')}
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={() => unmark(active)}>
                    {t('practice.remove')}
                  </button>
                  <button type="button" className="btn btn-quiet" onClick={() => closeChooser(active)}>
                    {t('practice.doneMarking')}
                  </button>
                </div>
              </div>
            )}

            <div className="button-row drill-actions">
              <button type="button" className="btn btn-primary btn-large" onClick={() => grade(marks.size > 0 ? true : undefined)}>
                {t('practice.check')}
              </button>
              <button type="button" className="btn btn-secondary btn-large" onClick={() => grade(false)}>
                {t('practice.safe')}
              </button>
            </div>
          </>
        )}
      </div>

      {graded && (
        <Feedback
          drill={drill}
          result={graded.result}
          headingRef={resultRef}
          onRetry={() => {
            setGraded(null);
            setMarks(new Map());
          }}
          onNext={onNext}
        />
      )}
    </div>
  );
}

/** The drill after grading: real warning signs colored, the user's marks boxed. */
function RevealedMessage({ drill, tokens, marks }: { drill: Drill; tokens: readonly { start: number; end: number; text: string }[]; marks: Marks }) {
  const { t, settings } = useSettings();
  const lang = settings.lang;
  const goldAt = (start: number, end: number) => drill.spans.find((s) => s.start < end && s.end > start);
  return (
    <>
      <p className="muted">{t('practice.legend')}</p>
      <p className="message revealed" lang={drill.lang}>
        {tokens.map((tok, i) => {
          const prevEnd = i === 0 ? 0 : tokens[i - 1].end;
          const gap = drill.text.slice(prevEnd, tok.start);
          const gold = goldAt(tok.start, tok.end);
          const gapGold = gold && i > 0 && goldAt(tokens[i - 1].start, tokens[i - 1].end) === gold ? gold : undefined;
          const nextGold = i + 1 < tokens.length ? goldAt(tokens[i + 1].start, tokens[i + 1].end) : undefined;
          const mine = marks.has(i);
          return (
            <span key={tok.start}>
              {gapGold ? <span className={`ev t-${gapGold.tactic}`}>{gap}</span> : gap}
              <span className={`${gold ? `ev t-${gold.tactic}` : ''}${mine ? ' mine' : ''}`}>
                {tok.text}
                {mine && (
                  <span className="sr-only" lang={lang}>
                    {' '}
                    ({t('practice.srMarked')})
                  </span>
                )}
              </span>
              {gold && nextGold !== gold && (
                <span className={`chip t-${gold.tactic}`} lang={lang}>
                  {TAXONOMY[gold.tactic].name[lang]}
                </span>
              )}
              {i === tokens.length - 1 && drill.text.slice(tok.end)}
            </span>
          );
        })}
      </p>
    </>
  );
}

function Feedback({
  drill,
  result,
  headingRef,
  onRetry,
  onNext,
}: {
  drill: Drill;
  result: GradeResult;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onRetry: () => void;
  onNext: () => void;
}) {
  const { t, settings } = useSettings();
  const lang = settings.lang;
  const verdictText = drill.isScam ? t('practice.isScam') : t('practice.isLegit');
  const name = (tactic: TacticId) => TAXONOMY[tactic].name[lang];

  // Missed tricks first: they are what the user needs to learn.
  const order: Record<TacticStatus, number> = { missed: 0, partial: 1, spotted: 2 };
  const groups = [...result.tactics].sort((a, b) => order[a.status] - order[b.status]);
  const kind: Record<TacticStatus, 'good' | 'bad' | 'partial'> = { spotted: 'good', missed: 'bad', partial: 'partial' };
  const statusLabel: Record<TacticStatus, string> = {
    spotted: t('practice.status.spotted'),
    partial: t('practice.fb.wrong'),
    missed: t('practice.fb.missed'),
  };
  const phraseLabel: Record<PhraseKind, string> = { found: t('practice.fb.found'), missed: t('practice.fb.missed'), wrong_tactic: t('practice.fb.wrong') };
  const icon = { good: '✓', bad: '✗', partial: '◐' } as const;
  const phraseIcon: Record<PhraseKind, string> = { found: icon.good, missed: icon.bad, wrong_tactic: icon.partial };

  const summary = drill.isScam ? t('practice.summaryScam', { spotted: result.spotted, total: result.total }) : t('practice.summaryLegit');
  const verdictLine =
    result.verdictCorrect === null ? null : result.verdictCorrect ? t('practice.verdictRight', { verdict: verdictText }) : t('practice.verdictWrong', { verdict: verdictText });
  const spoken = [summary, verdictLine, ...groups.map((g) => `${statusLabel[g.status]}: ${name(g.tactic)}`), result.falseFlags.length > 0 ? t('practice.falseFlags', { n: result.falseFlags.length }) : null]
    .filter(Boolean)
    .join('. ');

  return (
    <div className="card feedback">
      <h2 ref={headingRef} tabIndex={-1}>
        {t('practice.resultTitle')}
      </h2>
      <div aria-live="polite">
        <p className="feedback-summary">{summary}</p>
        {verdictLine && (
          <p className={`fb-verdict fb-${result.verdictCorrect ? 'good' : 'bad'}`}>
            <span className="fb-icon" aria-hidden="true">
              {result.verdictCorrect ? icon.good : icon.bad}
            </span>{' '}
            {verdictLine}
          </p>
        )}
        {result.falseFlags.length > 0 && <p>{t('practice.falseFlags', { n: result.falseFlags.length })}</p>}
      </div>
      <ReadAloud text={spoken} label={t('practice.resultTitle')} />
      <ul className="feedback-list">
        {groups.map((g) => (
          <li key={g.tactic} className={`fb fb-${kind[g.status]} t-${g.tactic}`}>
            <p className="fb-title">
              <span className="fb-icon" aria-hidden="true">
                {icon[kind[g.status]]}
              </span>
              {statusLabel[g.status]}: {name(g.tactic)}
            </p>
            {g.status !== 'spotted' && <p>{TAXONOMY[g.tactic].whyItWorks[lang]}</p>}
            <details className="fb-details">
              <summary>{t('practice.phrases', { n: g.phrases.length })}</summary>
              <ul className="fb-phrases">
                {g.phrases.map((p) => (
                  <li key={p.start}>
                    <span className="fb-icon" aria-hidden="true">
                      {phraseIcon[p.kind]}
                    </span>{' '}
                    <span className="sr-only">{phraseLabel[p.kind]}: </span>
                    <span className="fb-quote" lang={drill.lang}>
                      “{p.text}”
                    </span>
                    {p.kind === 'wrong_tactic' && p.chosenTactic && <> — {t('practice.fb.chosen', { name: name(p.chosenTactic), right: name(g.tactic) })}</>}
                  </li>
                ))}
              </ul>
              {g.status === 'spotted' && <p>{TAXONOMY[g.tactic].whyItWorks[lang]}</p>}
            </details>
          </li>
        ))}
        {result.falseFlags.length > 0 && (
          <li className="fb fb-bad">
            <p className="fb-title">
              <span className="fb-icon" aria-hidden="true">
                {icon.bad}
              </span>
              {t('practice.fb.false')}
            </p>
            {!drill.isScam && <p>{t('practice.fb.legitNote')}</p>}
            <details className="fb-details">
              <summary>{t('practice.phrases', { n: result.falseFlags.length })}</summary>
              <ul className="fb-phrases">
                {result.falseFlags.map((f) => (
                  <li key={f.start}>
                    <span className="fb-quote" lang={drill.lang}>
                      “{f.text}”
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          </li>
        )}
      </ul>
      <div className="button-row">
        <button type="button" className="btn btn-primary btn-large" onClick={onNext}>
          {t('practice.next')}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onRetry}>
          {t('practice.again')}
        </button>
      </div>
    </div>
  );
}

function MasteryView({ mastery, onReset }: { mastery: MasteryState; onReset: () => void }) {
  const { t, settings } = useSettings();
  const lang = settings.lang;
  return (
    <section className="card progress-card" aria-labelledby="progress-title">
      <h2 id="progress-title">{t('progress.title')}</h2>
      <p className="muted">{t('progress.intro')}</p>
      <ul className="mastery-list">
        {TACTIC_IDS.map((tactic) => {
          const box = mastery.tactics[tactic].box;
          return (
            <li key={tactic} className="mastery-row">
              <span className="mastery-name">
                <span className={`swatch t-${tactic}`} aria-hidden="true" />
                {TAXONOMY[tactic].name[lang]}
              </span>
              <span className="mastery-boxes" aria-hidden="true">
                {Array.from({ length: MAX_BOX }, (_, i) => (
                  <span key={i} className={`box${i < box ? ' on' : ''}`} />
                ))}
              </span>
              <span className="mastery-level">{t('progress.level', { n: box })}</span>
            </li>
          );
        })}
      </ul>
      <p>
        {t('progress.drills', { n: mastery.step })}
        {mastery.legit.attempts > 0 && (
          <>
            {' · '}
            {t('progress.legit', { correct: mastery.legit.correct, attempts: mastery.legit.attempts })}
          </>
        )}
      </p>
      <button
        type="button"
        className="btn btn-quiet"
        onClick={() => {
          if (window.confirm(t('progress.resetConfirm'))) onReset();
        }}
      >
        {t('progress.reset')}
      </button>
    </section>
  );
}
