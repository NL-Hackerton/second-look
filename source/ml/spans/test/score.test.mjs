// Scorer check on two tiny hand-made annotation files: node --test ml/spans/test/
// The engine is stubbed so the expected numbers do not move when lexicons change.
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { cohenKappa, matchSpans, readJsonl, score } from '../score.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TACTICS = [
  'urgency',
  'authority_impersonation',
  'payment_request',
  'secrecy_isolation',
  'link_or_app_install',
  'credential_request',
  'prize_or_too_good',
  'emotional_hook',
];

const corpus = readJsonl(path.join(HERE, 'fake_corpus.jsonl'));
const textOf = (id) => corpus.find((r) => r.id === id).text;
const span = (id, quote, tactic) => {
  const start = textOf(id).indexOf(quote);
  return { start, end: start + quote.length, tactic };
};
const STUB = {
  'en-uci-L3261': {
    risk: 'medium',
    spans: [span('en-uci-L3261', 'Congratulations', 'prize_or_too_good'), span('en-uci-L3261', 'prize', 'prize_or_too_good')],
  },
  'en-uci-L3615': { risk: 'low', spans: [] },
  'en-uci-L2707': { risk: 'low', spans: [span('en-uci-L2707', 'chase', 'authority_impersonation')] },
  'en-uci-L2482': { risk: 'medium', spans: [span('en-uci-L2482', 'Urgent', 'urgency')] },
};
const analyze = (text) => STUB[corpus.find((r) => r.text === text).id];

const result = score({
  corpus,
  annotA: readJsonl(path.join(HERE, 'fake_annot_A.jsonl')),
  annotB: readJsonl(path.join(HERE, 'fake_annot_B.jsonl')),
  analyze,
  tacticIds: TACTICS,
});
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-4, `${actual} != ${expected}`);

test('unusable annotations are logged, not scored', () => {
  const problems = result.annotations.problems.map((p) => p.problem).sort();
  assert.deepEqual(problems, ['quote_not_found', 'unknown_id', 'unknown_tactic']);
  assert.equal(result.annotations.shared_messages, 4);
});

test('inter-annotator span F1 and kappa', () => {
  const o = result.agreement.overall;
  assert.deepEqual([o.spans_a, o.spans_b, o.matched], [6, 6, 5]);
  close(o.span_f1, 10 / 12);
  // 32 message x tactic pairs, 5 positives each, 2 disagreements.
  close(o.kappa_pooled, (30 / 32 - 754 / 1024) / (1 - 754 / 1024));
  const k = result.agreement.per_tactic;
  assert.equal(k.prize_or_too_good.kappa, 1);
  assert.equal(k.payment_request.kappa, 0);
  assert.equal(k.emotional_hook.kappa, 0);
  assert.equal(k.secrecy_isolation.kappa, null);
});

test('engine spans against the consensus', () => {
  const e = result.engine_spans;
  assert.equal(e.consensus_spans, 5);
  assert.deepEqual([e.overall.tp, e.overall.fp, e.overall.fn], [3, 1, 2]);
  close(e.overall.f1, 6 / 9);
  assert.deepEqual([e.per_tactic.prize_or_too_good.tp, e.per_tactic.prize_or_too_good.fn], [2, 1]);
  assert.equal(e.per_tactic.authority_impersonation.fp, 1);
  assert.equal(e.per_lang.ko.tp + e.per_lang.ko.fp + e.per_lang.ko.fn, 0);
});

test('message-level detection', () => {
  const d = result.detection.en;
  assert.deepEqual([d.tp, d.fp, d.fn, d.tn], [2, 0, 0, 2]);
  assert.equal(d.fpr, 0);
});

test('matching is one-to-one and needs half of the shorter span', () => {
  const t = 'urgency';
  assert.equal(matchSpans([{ start: 0, end: 10, tactic: t }], [{ start: 5, end: 30, tactic: t }]).length, 1);
  assert.equal(matchSpans([{ start: 0, end: 10, tactic: t }], [{ start: 6, end: 30, tactic: t }]).length, 0);
  assert.equal(matchSpans([{ start: 0, end: 10, tactic: t }], [{ start: 0, end: 10, tactic: 'urgency' }, { start: 0, end: 9, tactic: t }]).length, 1);
  assert.equal(matchSpans([{ start: 0, end: 10, tactic: t }], [{ start: 0, end: 10, tactic: 'payment_request' }]).length, 0);
  assert.equal(cohenKappa([true, false], [true, false]), 1);
});
