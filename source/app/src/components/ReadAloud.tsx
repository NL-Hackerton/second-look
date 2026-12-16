import { useEffect, useState } from 'react';
import { useSettings } from '../settings.ts';
import { canSpeak, speak, stopSpeaking } from '../speech.ts';

/** "Read aloud" toggle button for one block of text, in the UI language. */
export function ReadAloud({ text, label }: { text: string; label?: string }) {
  const { t, settings } = useSettings();
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => () => stopSpeaking(), []);
  if (!canSpeak()) return null;

  return (
    <button
      type="button"
      className="btn btn-quiet btn-small read-aloud"
      aria-pressed={speaking}
      aria-label={label ? `${speaking ? t('speech.stop') : t('speech.read')}: ${label}` : undefined}
      onClick={() => {
        if (speaking) {
          stopSpeaking();
          setSpeaking(false);
        } else {
          setSpeaking(true);
          speak(text, settings.lang, () => setSpeaking(false));
        }
      }}
    >
      <span aria-hidden="true" className="icon">
        {speaking ? '■' : '▶'}
      </span>{' '}
      {speaking ? t('speech.stop') : t('speech.read')}
    </button>
  );
}
