import { useSettings } from '../settings.ts';

/** Open-source software, models and data the app or its classifier uses (names are not translated). */
const CREDITS: readonly { name: string; license: string; url: string; role: string }[] = [
  { name: 'React', license: 'MIT', url: 'https://react.dev', role: 'UI' },
  { name: 'Vite', license: 'MIT', url: 'https://vite.dev', role: 'Build' },
  { name: 'Transformers.js', license: 'Apache-2.0', url: 'https://github.com/huggingface/transformers.js', role: 'In-browser model runtime' },
  { name: 'ONNX Runtime Web', license: 'MIT', url: 'https://onnxruntime.ai', role: 'WebAssembly inference' },
  { name: 'intfloat/multilingual-e5-small', license: 'MIT', url: 'https://huggingface.co/intfloat/multilingual-e5-small', role: 'Base model of the classifier' },
  { name: 'tldts', license: 'MIT', url: 'https://github.com/remusao/tldts', role: 'Domain parsing' },
  { name: 'linkifyjs', license: 'MIT', url: 'https://linkify.js.org', role: 'Link detection' },
  { name: 'libphonenumber-js', license: 'MIT', url: 'https://github.com/catamphetamine/libphonenumber-js', role: 'Phone number parsing' },
  { name: 'lz-string', license: 'MIT', url: 'https://github.com/pieroxy/lz-string', role: 'Compression of family share links' },
  { name: 'WebLLM', license: 'Apache-2.0', url: 'https://github.com/mlc-ai/web-llm', role: 'Optional in-browser language model runtime (WebGPU)' },
  { name: 'Qwen3.5-0.8B (mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC)', license: 'Apache-2.0', url: 'https://huggingface.co/mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC', role: 'Optional plain-words explanation model' },
  { name: 'Tesseract.js', license: 'Apache-2.0', url: 'https://github.com/naptha/tesseract.js', role: 'Screenshot text recognition (OCR)' },
  { name: 'Tesseract OCR traineddata (eng, kor, spa; tessdata_best int)', license: 'Apache-2.0', url: 'https://github.com/tesseract-ocr/tessdata_best', role: 'OCR language models' },
  { name: 'UCI SMS Spam Collection', license: 'CC BY 4.0', url: 'https://archive.ics.uci.edu/dataset/228/sms+spam+collection', role: 'Training and evaluation data' },
  { name: 'ealvaradob/phishing-dataset', license: 'Apache-2.0', url: 'https://huggingface.co/datasets/ealvaradob/phishing-dataset', role: 'Training and evaluation data' },
  { name: 'jmjmjm3/kor-smishing-message', license: 'CC BY-NC-SA 4.0', url: 'https://huggingface.co/datasets/jmjmjm3/kor-smishing-message', role: 'Evaluation only' },
  { name: 'DimensionV/KR-MOB-SMISHING-v1', license: 'CC BY-NC 4.0', url: 'https://huggingface.co/datasets/DimensionV/KR-MOB-SMISHING-v1', role: 'Evaluation only' },
  { name: 'SMS Spam Mexico (aldoivan)', license: 'CC BY-SA 4.0', url: 'https://www.kaggle.com/datasets/aldoivan/sms-spam-mexico-dataset-en-espaol-mexicano', role: 'Evaluation only' },
  { name: 'dbarbedillo/SMS_Spam_Multilingual_Collection_Dataset', license: 'GPL', url: 'https://huggingface.co/datasets/dbarbedillo/SMS_Spam_Multilingual_Collection_Dataset', role: 'Evaluation only' },
];

export function AboutScreen() {
  const { t } = useSettings();
  return (
    <section aria-labelledby="about-title" className="screen about">
      <h1 id="about-title" tabIndex={-1}>
        {t('about.title')}
      </h1>
      <p className="lead">{t('about.lead')}</p>

      <div className="card">
        <h2>{t('about.howTitle')}</h2>
        <ol className="steps">
          <li>{t('about.how1')}</li>
          <li>{t('about.how2')}</li>
          <li>{t('about.how3')}</li>
        </ol>
      </div>

      <div className="card" id="privacy">
        <h2>{t('about.privacyTitle')}</h2>
        <ul>
          <li>{t('about.privacy1')}</li>
          <li>{t('about.privacy2')}</li>
          <li>{t('about.privacy3')}</li>
        </ul>
      </div>

      <div className="card">
        <h2>{t('about.safetyTitle')}</h2>
        <p>{t('about.safety')}</p>
      </div>

      <div className="card">
        <h2>{t('about.limitsTitle')}</h2>
        <ul>
          <li>{t('about.limits1')}</li>
          <li>{t('about.limits2')}</li>
          <li>{t('about.limits3')}</li>
          <li>{t('about.limits4')}</li>
          <li>{t('about.limits5')}</li>
        </ul>
      </div>

      <div className="card" id="credits">
        <h2>{t('about.creditsTitle')}</h2>
        <p>{t('about.creditsIntro')}</p>
        <ul className="credits" lang="en">
          {CREDITS.map((c) => (
            <li key={c.name}>
              <a href={c.url} target="_blank" rel="noopener noreferrer">
                {c.name}
              </a>{' '}
              <span className="muted">
                ({c.license}) · {c.role}
              </span>
            </li>
          ))}
        </ul>
        <h3>{t('about.aiTitle')}</h3>
        <p>{t('about.ai')}</p>
      </div>
    </section>
  );
}
