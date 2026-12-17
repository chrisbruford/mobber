// Times are in seconds. "end" uses the recording clock so pauses don't age out the history.
export interface Batch {
  end: number;
  audio: number;
  processing: number;
  wait: number;
  ahead: number;
  factor: number;
}

export function recentBatches(batches: Batch[], seconds: number) {
  return batches.filter(batch => batch.end > seconds - 30 * 60);
}

export function p95Factor(batches: Batch[]) {
  const factors = batches.map(b => b.factor).sort((a, b) => a - b);
  return factors[Math.ceil(factors.length * 0.95) - 1];
}

export function formatFactor(value?: number) {
  if (value === undefined) return '—';
  return value < 0.01 ? '<0.01×' : value.toFixed(2) + '×';
}

export function trends(batches: Batch[]) {
  return (['processing', 'ahead'] as const).map(key => {
    const values = batches.map(b => b[key]);
    const peak = Math.max(0, ...values);
    return {
      label: key === 'processing' ? 'Processing' : 'Queue depth',
      peak: key === 'processing' ? peak.toFixed(2) + ' s' : String(peak),
      heights: values.map(value => peak ? value / peak : 0),
    };
  });
}
