import assert from 'node:assert/strict';
import test from 'node:test';
import { formatFactor, p95Factor, recentBatches, trends, type Batch } from '../src/diagnostics.ts';

const batch: Batch = { end: 10, audio: 10, processing: 2, wait: 0, ahead: 0, factor: 0.2 };

test('diagnostics use the last 30 minutes on the recording clock, including silent intervals', () => {
  const second = { ...batch, end: 20, processing: 1, factor: 0.1, ahead: 2, wait: 5 };
  const both = [batch, second];
  assert.deepEqual(recentBatches(both, 1810), [second]);
  assert.deepEqual(recentBatches(both, 1820), []);
  assert.deepEqual(trends(both), [
    { label: 'Processing', peak: '2.00 s', heights: [1, 0.5] },
    { label: 'Queue depth', peak: '2', heights: [0, 1] },
  ]);
  assert.deepEqual(trends([batch])[1]?.heights, [0]);
});

test('the 95th percentile uses batch factors and leaves the newest batch last', () => {
  const batches = [{ ...batch, factor: 10 }, ...Array<Batch>(19).fill(batch)];
  assert.equal(p95Factor(batches), 0.2);
  assert.equal(batches.at(-1), batch);
  assert.equal(formatFactor(p95Factor([])), '—');
  assert.equal(formatFactor(0.002), '<0.01×');
  assert.equal(formatFactor(0.125), '0.13×');
});
