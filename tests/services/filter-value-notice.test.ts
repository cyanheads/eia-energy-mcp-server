/**
 * @fileoverview CPU growth of the caller-supplied numeric filter comparison.
 * @module tests/services/filter-value-notice.test
 */
import { expect, it } from 'vitest';
import { filterValueNotices } from '@/services/eia/filter-value-notice.js';

function bestCpuMs(value: string): number {
  const rows = [{ plantCode: value }, { plantCode: '2' }];
  let best = Number.POSITIVE_INFINITY;
  for (let trial = 0; trial < 4; trial++) {
    const start = process.threadCpuUsage();
    let result: string[] = [];
    for (let i = 0; i < 8; i++) {
      result = filterValueNotices(
        'electricity/facility-fuel',
        'plantCode',
        [value, '2'],
        rows,
        true,
        undefined,
      );
    }
    const cpu = process.threadCpuUsage(start);
    expect(result).toEqual([]);
    best = Math.min(best, (cpu.user + cpu.system) / 8000);
  }
  return best;
}

it.each([
  ['long zeros', (n: number) => `1${'0'.repeat(n)}`],
  ['invalid suffix', (n: number) => `${'0'.repeat(n)}x`],
  ['final line break', (n: number) => `${'1'.repeat(n)}\ny`],
  ['breaks throughout', (n: number) => '  \r\n'.repeat(n / 4)],
] as const)(
  'compares numeric IDs in linear time on %s',
  (_label, shape) => {
    let growth = Number.POSITIVE_INFINITY;
    for (let n = 5000; n <= 320000; n *= 2) {
      expect(bestCpuMs(shape(n))).toBeLessThan(50);
    }
    for (let pair = 0; pair < 3; pair++) {
      const baseline = bestCpuMs(shape(5000));
      growth = Math.min(growth, bestCpuMs(shape(320000)) / baseline);
    }
    expect(growth).toBeLessThan(256);
  },
  0,
);
