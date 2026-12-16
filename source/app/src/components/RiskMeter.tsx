import type { RiskLevel } from '../engine/index.ts';
import { useSettings } from '../settings.ts';

const LEVELS: readonly RiskLevel[] = ['low', 'medium', 'high'];
const ICONS: Record<RiskLevel, string> = { low: '✓', medium: '!', high: '⚠' };

/** Risk shown as text, icon and a three-step bar, so color is never the only cue. */
export function RiskMeter({ risk, fused }: { risk: RiskLevel; fused: boolean }) {
  const { t } = useSettings();
  const level = LEVELS.indexOf(risk);
  return (
    <div className={`risk risk-${risk}`}>
      <p className="risk-label">
        <span className="risk-icon" aria-hidden="true">
          {ICONS[risk]}
        </span>
        {t(`risk.${risk}`)}
      </p>
      <div className="meter" role="img" aria-label={`${t('risk.scale')}: ${t(`risk.${risk}`)}`}>
        {LEVELS.map((l, i) => (
          <span key={l} className={`meter-step${i <= level ? ' on' : ''}`}>
            <span className="meter-bar" />
            <span className="meter-text" aria-hidden="true">
              {t(`meter.${l}`)}
            </span>
          </span>
        ))}
      </div>
      <p className="risk-desc">
        {t(`risk.${risk}Desc`)} <span className="muted">{fused ? t('risk.basisFused') : t('risk.basisRules')}</span>
      </p>
    </div>
  );
}
