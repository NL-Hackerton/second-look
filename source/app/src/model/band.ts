/**
 * Classifier scores are shown as bands, never as a percentage: the score is
 * a similarity to the training data, not a calibrated probability.
 * Cut points from `ml/RESULTS.md`: 0.5 is the "suspicious" cut and 0.89 the
 * threshold chosen for the browser runtime (8-bit ONNX on WASM).
 */
export const MODEL_BAND_CUTS = { somewhat: 0.5, very: 0.89 } as const;

export type ModelBand = 'high' | 'medium' | 'low';

export function modelBand(score: number): ModelBand {
  if (score >= MODEL_BAND_CUTS.very) return 'high';
  if (score >= MODEL_BAND_CUTS.somewhat) return 'medium';
  return 'low';
}
