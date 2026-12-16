import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { HighlightedMessage } from '../components/HighlightedMessage.tsx';
import { RiskMeter } from '../components/RiskMeter.tsx';
import {
  analyze,
  describeLinkFlag,
  describePhoneFlag,
  doThisNow,
  explainTactic,
  fuseRisk,
  reportingResources,
  SUSPICIOUS_LINK_FLAGS,
  SUSPICIOUS_PHONE_FLAGS,
  type AnalysisResult,
  type Country,
} from '../engine/index.ts';
import { SAMPLE_MESSAGES } from '../engine/samples.ts';
import { TAXONOMY } from '../engine/taxonomy.ts';
import { defang, type Drill } from '../gym/index.ts';
import { focusAndReveal, useModelStatus } from '../hooks.ts';
import { modelBand } from '../model/band.ts';
import { classifier, type ModelStatus } from '../model/client.ts';
import { useSettings } from '../settings.ts';
import { ReadAloud } from '../components/ReadAloud.tsx';
import { PlainWords } from '../components/PlainWords.tsx';
import { llmAvailable } from '../llm/client.ts';
import { LOCALES, type Translate, type UiKey } from '../i18n/index.ts';
import type { OcrPhase } from '../ocr/client.ts';

const COUNTRIES: readonly Country[] = ['US', 'KR', 'ES', 'MX', 'OTHER'];

type OcrState =
  | { state: 'idle' }
  | { state: 'running'; phase: OcrPhase; progress: number }
  | { state: 'done' }
  | { state: 'error'; message: Extract<UiKey, 'ocr.noText' | 'ocr.error' | 'ocr.notImage' | 'ocr.loadError'> };

/** Longest text that is analyzed; longer input is cut with a notice. */
export const MAX_CHECK_LENGTH = 2000;

/** The text to analyze: at most `MAX_CHECK_LENGTH` UTF-16 units, never splitting a surrogate pair. */
function checkedPart(value: string): string {
  if (value.length <= MAX_CHECK_LENGTH) return value;
  const cut = /[\ud800-\udbff]/.test(value[MAX_CHECK_LENGTH - 1]) ? MAX_CHECK_LENGTH - 1 : MAX_CHECK_LENGTH;
  return value.slice(0, cut);
}

/** First image among dropped or pasted files. */
function firstImage(files: FileList | null | undefined): File | null {
  for (const file of files ?? []) if (file.type.startsWith('image/')) return file;
  return null;
}

interface Checked {
  id: number;
  text: string;
  result: AnalysisResult;
  /** Classifier P(scam), null until it arrives or when unavailable. */
  modelScore: number | null;
  /** The model was ready but failed on this message. */
  modelFailed: boolean;
  /** The input was longer than `MAX_CHECK_LENGTH` and only its start was analyzed. */
  truncated: boolean;
}

function modelLine(status: ModelStatus, checked: Checked, t: Translate): string {
  if (checked.modelScore !== null) return t(`model.band.${modelBand(checked.modelScore)}`);
  if (checked.modelFailed) return t('model.error');
  switch (status.state) {
    case 'idle':
      return t('model.idle');
    case 'loading':
      return status.progress === null ? t('model.loadingNoPct') : t('model.loading', { pct: Math.round(status.progress * 100) });
    case 'ready':
      return t('model.checking');
    case 'unavailable':
      // Missing files or a failed download (offline) versus a browser without workers or WebAssembly.
      return t(status.reason === 'unsupported' ? 'model.unavailable' : 'model.offline');
  }
}

function regionName(code: string | undefined, locale: string): string | undefined {
  if (!code) return undefined;
  try {
    return new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}

export function CheckScreen({ onPractice }: { onPractice: (drill: Drill) => void }) {
  const { t, settings, update } = useSettings();
  const lang = settings.lang;
  const status = useModelStatus();
  const [text, setText] = useState('');
  const [error, setError] = useState(false);
  const [samplesOpen, setSamplesOpen] = useState(false);
  const [checked, setChecked] = useState<Checked | null>(null);
  const nextId = useRef(1);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const textareaId = useId();
  const samplesId = useId();
  const ocrHintId = useId();
  const [ocr, setOcr] = useState<OcrState>({ state: 'idle' });
  const [preview, setPreview] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const ocrAbort = useRef<AbortController | null>(null);

  // The preview lives only in memory; release it when replaced or when leaving the screen.
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);
  useEffect(() => () => ocrAbort.current?.abort(), []);

  const readImage = async (file: File | null) => {
    if (!file || !file.type.startsWith('image/')) {
      setOcr({ state: 'error', message: 'ocr.notImage' });
      return;
    }
    ocrAbort.current?.abort();
    const controller = new AbortController();
    ocrAbort.current = controller;
    setPreview(URL.createObjectURL(file));
    setOcr({ state: 'running', phase: 'preparing', progress: 0 });
    // A failure before reading starts means the recognizer itself did not load (often offline).
    let reading = false;
    try {
      // Loaded on first use only: Tesseract.js, its worker, core and language data.
      const { recognizeImage } = await import('../ocr/client.ts');
      const result = await recognizeImage(
        file,
        lang,
        (phase, progress) => {
          reading = phase === 'reading';
          setOcr({ state: 'running', phase, progress });
        },
        controller.signal,
      );
      if (!result.text.trim()) {
        setOcr({ state: 'error', message: 'ocr.noText' });
        setPreview(null);
        return;
      }
      setText(result.text);
      setError(false);
      setOcr({ state: 'done' });
      run(result.text);
    } catch (err) {
      if (controller.signal.aborted) {
        setOcr({ state: 'idle' });
        setPreview(null);
      } else {
        console.error('OCR failed', err);
        setOcr({ state: 'error', message: reading ? 'ocr.error' : 'ocr.loadError' });
        setPreview(null);
      }
    } finally {
      if (ocrAbort.current === controller) ocrAbort.current = null;
    }
  };

  const run = (value: string) => {
    if (!value.trim()) {
      setError(true);
      return;
    }
    setError(false);
    const id = nextId.current++;
    const part = checkedPart(value);
    // Rules first: instant and always available.
    setChecked({ id, text: part, result: analyze(part), modelScore: null, modelFailed: false, truncated: part.length < value.length });
    classifier.start();
    void classifier.classify(part).then((score) => {
      const failed = score === null && classifier.getStatus().state === 'ready';
      setChecked((c) => (c && c.id === id ? { ...c, modelScore: score, modelFailed: failed } : c));
    });
  };

  const lastFocused = useRef(0);
  useEffect(() => {
    if (checked && lastFocused.current !== checked.id) {
      lastFocused.current = checked.id;
      focusAndReveal(resultHeading.current);
    }
  }, [checked]);

  const samples = SAMPLE_MESSAGES.filter((s) => s.lang === lang);

  return (
    <section aria-labelledby="check-title" className="screen">
      <h1 id="check-title" tabIndex={-1}>
        {t('check.title')}
      </h1>
      <p className="lead">{t('check.intro')}</p>

      <form
        className={`card check-form${dragging ? ' dragging' : ''}`}
        onSubmit={(e) => {
          e.preventDefault();
          run(text);
        }}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          setDragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return;
          e.preventDefault();
          setDragging(false);
          void readImage(firstImage(e.dataTransfer.files) ?? e.dataTransfer.files[0] ?? null);
        }}
        onPaste={(e) => {
          const image = firstImage(e.clipboardData.files);
          // Text on the clipboard wins: some apps copy a picture of the text along with it.
          if (!image || e.clipboardData.getData('text/plain').trim()) return;
          e.preventDefault();
          void readImage(image);
        }}
      >
        <label htmlFor={textareaId} className="field-label">
          {t('check.label')}
        </label>
        <textarea
          id={textareaId}
          value={text}
          rows={6}
          placeholder={t('check.placeholder')}
          aria-invalid={error || undefined}
          aria-describedby={[error ? `${textareaId}-err` : '', ocr.state === 'done' ? `${ocrHintId}-done` : ''].filter(Boolean).join(' ') || undefined}
          onChange={(e) => {
            setText(e.target.value);
            if (error) setError(false);
          }}
        />
        {error && (
          <p id={`${textareaId}-err`} className="field-error" role="alert">
            {t('check.empty')}
          </p>
        )}
        {dragging && (
          <p className="drop-hint" aria-hidden="true">
            {t('ocr.drop')}
          </p>
        )}
        <div className="ocr-row">
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0] ?? null;
              e.target.value = '';
              if (file) void readImage(file);
            }}
          />
          <button type="button" className="btn btn-secondary" aria-describedby={ocrHintId} disabled={ocr.state === 'running'} onClick={() => fileInput.current?.click()}>
            {t('ocr.upload')}
          </button>
          <p id={ocrHintId} className="muted">
            {t('ocr.hint')}
          </p>
        </div>
        <div role="status" className="ocr-status">
          {ocr.state === 'running' && (
            <div className="ocr-progress">
              <p>{t(ocr.phase === 'reading' ? 'ocr.reading' : 'ocr.preparing', { pct: Math.floor(ocr.progress * 10) * 10 })}</p>
              <progress max={1} value={ocr.progress} aria-hidden="true" />
              <button type="button" className="btn btn-quiet" onClick={() => ocrAbort.current?.abort()}>
                {t('ocr.cancel')}
              </button>
            </div>
          )}
          {ocr.state === 'done' && (
            <p id={`${ocrHintId}-done`} className="ocr-note">
              {t('ocr.done')}
            </p>
          )}
          {ocr.state === 'error' && <p className="field-error">{t(ocr.message)}</p>}
        </div>
        {preview && <img className="ocr-preview" src={preview} alt={t('ocr.preview')} />}
        <div className="button-row">
          <button type="submit" className="btn btn-primary">
            {t('check.analyze')}
          </button>
          <button type="button" className="btn btn-secondary" aria-expanded={samplesOpen} aria-controls={samplesId} onClick={() => setSamplesOpen((o) => !o)}>
            {samplesOpen ? t('check.samplesHide') : t('check.samples')}
          </button>
          {text && (
            <button
              type="button"
              className="btn btn-quiet"
              onClick={() => {
                ocrAbort.current?.abort();
                setText('');
                setChecked(null);
                setOcr({ state: 'idle' });
                setPreview(null);
              }}
            >
              {t('check.clear')}
            </button>
          )}
        </div>
        <div id={samplesId} hidden={!samplesOpen} className="samples">
          <p className="muted">{t('check.samplesHint')}</p>
          <ul className="sample-list">
            {samples.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  className="sample"
                  lang={s.lang}
                  onClick={() => {
                    setText(s.text);
                    setSamplesOpen(false);
                    run(s.text);
                  }}
                >
                  {s.text.length > 110 ? `${s.text.slice(0, 107)}…` : s.text}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </form>

      {checked && <ResultCard checked={checked} status={status} headingRef={resultHeading} onPractice={onPractice} country={settings.country} setCountry={(country) => update({ country })} />}
    </section>
  );
}

function ResultCard({
  checked,
  status,
  headingRef,
  onPractice,
  country,
  setCountry,
}: {
  checked: Checked;
  status: ModelStatus;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onPractice: (drill: Drill) => void;
  country: Country;
  setCountry: (c: Country) => void;
}) {
  const { t, settings } = useSettings();
  const lang = settings.lang;
  const { result, text } = checked;
  const fused = fuseRisk(result.ruleScore, checked.modelScore, result.lang);
  const action = doThisNow(result.tactics, fused.risk, lang);
  const countryId = useId();
  const modelLoading = status.state === 'loading' && checked.modelScore === null;

  const best = result.tactics.map((tactic) => ({
    tactic,
    text: result.spans.filter((s) => s.tactic === tactic).sort((a, b) => b.weight - a.weight || a.start - b.start)[0]?.text ?? '',
  }));
  const explanations = best.map(({ tactic, text: evidence }) => ({ tactic, text: explainTactic(tactic, lang, evidence) }));
  const summary = `${t(`risk.${fused.risk}`)}. ${t(`risk.${fused.risk}Desc`)} ${t('action.title')}: ${action}`;

  return (
    <section className="result" aria-labelledby="result-title">
      <h2 id="result-title" ref={headingRef} tabIndex={-1}>
        {t('result.title')}
      </h2>

      {checked.truncated && (
        <p className="card notice" role="note">
          {t('check.truncated', { n: MAX_CHECK_LENGTH.toLocaleString(LOCALES[lang]) })}
        </p>
      )}

      <div className="card result-summary">
        <div aria-live="polite">
          <RiskMeter risk={fused.risk} fused={checked.modelScore !== null} />
        </div>
        {/* Download progress is not announced percent by percent; the final score is. */}
        <p className={`model-line model-${checked.modelScore !== null ? 'done' : status.state}`} role="status" aria-live={modelLoading ? 'off' : 'polite'}>
          {modelLoading && (
            <span className="progress" aria-hidden="true">
              <span style={{ width: `${Math.round((status.progress ?? 0) * 100)}%` }} />
            </span>
          )}
          {modelLine(status, checked, t)}
        </p>
        <details className="info-tip">
          <summary>
            <span className="info-icon" aria-hidden="true">
              i
            </span>
            {t('model.infoLabel')}
          </summary>
          <p>{t('model.info')}</p>
        </details>
        <div className="action">
          <h3>{t('action.title')}</h3>
          <p className="action-text">{action}</p>
        </div>
        <ReadAloud text={summary} label={t('action.title')} />
      </div>

      <div className="card">
        <h3>{t('message.title')}</h3>
        {result.spans.length > 0 ? (
          <>
            <p className="muted">{t('message.hint')}</p>
            <p className="caution">{t('message.caution')}</p>
          </>
        ) : (
          <p className="muted">{t('message.none')}</p>
        )}
        <HighlightedMessage text={text} spans={result.spans} lang={result.lang} />
      </div>

      {explanations.length > 0 && (
        <div className="card">
          <h3>{t('tactics.title')}</h3>
          <ul className="tactic-list">
            {explanations.map(({ tactic, text: explanation }) => (
              <li key={tactic} className={`tactic-item t-${tactic}`}>
                <h4>
                  <span className={`chip t-${tactic}`}>{TAXONOMY[tactic].name[lang]}</span>
                </h4>
                <p>{explanation}</p>
                <p>
                  <strong>{t('tactics.whatToDo')}:</strong> {TAXONOMY[tactic].safeAction[lang]}
                </p>
                <ReadAloud text={`${TAXONOMY[tactic].name[lang]}. ${explanation} ${TAXONOMY[tactic].safeAction[lang]}`} label={TAXONOMY[tactic].name[lang]} />
              </li>
            ))}
          </ul>
          {llmAvailable() && (
            <PlainWords
              key={checked.id}
              input={{ lang, tactics: result.tactics, evidence: best.filter((b) => b.text) }}
              risk={fused.risk}
              template={explanations
                .slice(0, 2)
                .map((e) => e.text)
                .join(' ')}
            />
          )}
        </div>
      )}

      {(result.links.length > 0 || result.phones.length > 0) && (
        <div className="card">
          <h3>{t('links.title')}</h3>
          <p className="muted">{t('links.note')}</p>
          <ul className="finding-list">
            {result.links.map((link) => {
              const bad = link.flags.filter((f) => SUSPICIOUS_LINK_FLAGS[f]);
              const official = link.flags.includes('official_brand_domain');
              return (
                <li key={`l${link.start}`} className={bad.length ? 'finding warn' : 'finding'}>
                  <p className="finding-kind">
                    <span aria-hidden="true">{bad.length ? '⚠ ' : '✓ '}</span>
                    {t('links.link')}
                  </p>
                  <p className="finding-value">
                    <code>{link.url}</code>
                  </p>
                  {(link.registrable || link.domain) && <p>{t('links.site', { domain: link.registrable || link.domain })}</p>}
                  {bad.length > 0 ? (
                    <ul className="flag-list">
                      {bad.map((f) => (
                        <li key={f}>{describeLinkFlag(f, lang, link.brand)}</li>
                      ))}
                    </ul>
                  ) : (
                    <p>{official && link.brand ? t('links.official', { brand: link.brand }) : t('links.linkOk')}</p>
                  )}
                </li>
              );
            })}
            {result.phones.map((phone) => {
              const bad = phone.flags.filter((f) => SUSPICIOUS_PHONE_FLAGS[f]);
              const region = regionName(phone.country, lang);
              return (
                <li key={`p${phone.start}`} className={bad.length ? 'finding warn' : 'finding'}>
                  <p className="finding-kind">
                    <span aria-hidden="true">{bad.length ? '⚠ ' : '✓ '}</span>
                    {t('links.phone')}
                  </p>
                  <p className="finding-value">
                    <code>{phone.raw}</code>
                  </p>
                  {region && <p>{t('links.country', { country: region })}</p>}
                  {bad.length > 0 ? (
                    <ul className="flag-list">
                      {bad.map((f) => (
                        <li key={f}>{describePhoneFlag(f, lang)}</li>
                      ))}
                    </ul>
                  ) : (
                    <p>{t('links.phoneOk')}</p>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="card practice-cta">
        <p>{t('practice.ctaHint')}</p>
        <button type="button" className="btn btn-primary btn-large" onClick={() => onPractice(defang(text, result).drill)}>
          {t('practice.cta')}
        </button>
      </div>

      <div className="card">
        <h3>{t('report.title')}</h3>
        <div className="field-inline">
          <label htmlFor={countryId}>{t('report.country')}</label>
          <select id={countryId} value={country} onChange={(e) => setCountry(e.target.value as Country)}>
            {COUNTRIES.map((c) => (
              <option key={c} value={c}>
                {t(`country.${c}`)}
              </option>
            ))}
          </select>
        </div>
        <ul className="resource-list">
          {reportingResources(lang, country).map((r) => (
            <li key={r.name}>
              <p className="resource-name">{r.name}</p>
              <p>{r.description}</p>
              <p className="resource-links">
                {r.phone && (
                  <a className="btn btn-secondary btn-small" href={`tel:${r.phone.replace(/[^\d+]/g, '')}`}>
                    {t('report.call', { phone: r.phone })}
                  </a>
                )}
                {r.url && (
                  <a className="btn btn-secondary btn-small" href={r.url} target="_blank" rel="noopener noreferrer">
                    {r.url.replace(/^https?:\/\/(www\.)?/, '')}
                  </a>
                )}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
