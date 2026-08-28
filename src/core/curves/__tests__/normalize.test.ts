import {
  bracketFor,
  canonicalGrid,
  medianCurve,
  normalizeRun,
  validateRun,
} from '../normalize';
import { isStrictlyIncreasing } from '../../numeric/monotonic';
import { STANDARD_WINDOWS, windowToMs } from '../../units';
import type { RawRun, RawSample } from '../rawRun';

const KMH = windowToMs(STANDARD_WINDOWS['kmh-100-200']);

/** A clean synthetic pull from 90 to 210 km/h taking `seconds` over 100-200. */
function makeSamples(seconds: number, step = 0.5, gamma = 0.8): RawSample[] {
  const samples: RawSample[] = [];
  // Speed rises as a power law in time; extend past both window edges.
  const total = seconds * 1.25;
  for (let t = 0; t <= total + 1e-9; t += step) {
    const u = t / seconds;
    samples.push({ t, speed: 100 + 100 * u ** gamma });
  }
  return samples;
}

function makeRun(over: Partial<RawRun> = {}): RawRun {
  return {
    id: 'test/run-1',
    mode: 'kmh-100-200',
    unit: 'kmh',
    source: { id: 'test/source', kind: 'dragy-graph', title: 'test' },
    extractionMethod: 'dragy-graph-digitized',
    curatedBy: 'tester',
    curatedDate: '2026-01-01',
    samples: makeSamples(10),
    ...over,
  };
}

describe('run validation', () => {
  it('accepts a clean run and measures its window time', () => {
    const result = validateRun(makeRun(), KMH);
    expect(result.ok).toBe(true);
    expect(result.windowSeconds).toBeCloseTo(10, 6);
    expect(result.errors).toHaveLength(0);
  });

  it('rejects a run missing its provenance fields', () => {
    for (const field of ['source', 'extractionMethod', 'curatedBy', 'curatedDate'] as const) {
      const run = makeRun();
      delete (run as unknown as Record<string, unknown>)[field];
      expect(validateRun(run, KMH).ok).toBe(false);
    }
  });

  it('rejects an incomplete pull that never reaches the end speed', () => {
    const run = makeRun({ samples: makeSamples(10).filter((s) => s.speed < 180) });
    const result = validateRun(run, KMH);
    expect(result.ok).toBe(false);
    expect(result.errors.join()).toMatch(/never reaches the window end speed/);
  });

  it('rejects a run that never reaches the start speed', () => {
    const run = makeRun({ samples: [{ t: 0, speed: 40 }, { t: 5, speed: 80 }] });
    expect(validateRun(run, KMH).errors.join()).toMatch(/never reaches the window start speed/);
  });

  it('rejects a run outside the 2.0-30.0 s limits', () => {
    expect(validateRun(makeRun({ samples: makeSamples(1.2, 0.1) }), KMH).errors.join()).toMatch(
      /below the 2s limit/,
    );
    expect(validateRun(makeRun({ samples: makeSamples(34, 1) }), KMH).errors.join()).toMatch(
      /above the 30s limit/,
    );
  });

  it('rejects a run with too few samples in the window', () => {
    const run = makeRun({
      samples: [
        { t: 0, speed: 95 },
        { t: 1, speed: 130 },
        { t: 5, speed: 175 },
        { t: 9, speed: 205 },
      ],
    });
    expect(validateRun(run, KMH).errors.join()).toMatch(/samples inside the window/);
  });

  it('rejects non-finite and negative samples', () => {
    expect(
      validateRun(makeRun({ samples: [{ t: 0, speed: Number.NaN }, { t: 1, speed: 120 }] }), KMH)
        .errors.join(),
    ).toMatch(/non-finite/);
    expect(
      validateRun(makeRun({ samples: [{ t: 0, speed: -5 }, { t: 1, speed: 120 }] }), KMH)
        .errors.join(),
    ).toMatch(/negative speed/);
  });

  it('rejects duplicate timestamps', () => {
    const samples = makeSamples(10);
    samples[4] = { ...samples[4], t: samples[3].t };
    expect(validateRun(makeRun({ samples }), KMH).errors.join()).toMatch(/duplicate timestamp/);
  });

  it('rejects a run with a large speed drop - not a clean pull', () => {
    const samples = makeSamples(10);
    samples[10] = { ...samples[10], speed: samples[10].speed - 15 };
    expect(validateRun(makeRun({ samples }), KMH).errors.join()).toMatch(/speed drops by/);
  });

  it('accepts a small shift dip but warns about it', () => {
    const samples = makeSamples(10, 0.25);
    // A 4 km/h (~1.1 m/s) notch: enough to reverse the sample-to-sample step,
    // but under the 1.5 m/s reject threshold - the size of a real gearshift.
    samples[12] = { ...samples[12], speed: samples[12].speed - 4 };
    const result = validateRun(makeRun({ samples }), KMH);
    expect(result.ok).toBe(true);
    expect(result.warnings.join()).toMatch(/backwards step/);
  });

  it('warns about coarse digitization', () => {
    const result = validateRun(makeRun({ samples: makeSamples(10, 1.4) }), KMH);
    expect(result.ok).toBe(true);
    expect(result.warnings.join()).toMatch(/coarse digitization/);
  });
});

describe('run normalization', () => {
  it('produces a canonical curve pinned to 0 and 1', () => {
    const normalized = normalizeRun(makeRun(), KMH);
    expect(normalized.u).toEqual(canonicalGrid());
    expect(normalized.p[0]).toBe(0);
    expect(normalized.p[normalized.p.length - 1]).toBe(1);
    expect(isStrictlyIncreasing(normalized.p)).toBe(true);
  });

  it('measures the window time between the interpolated crossings', () => {
    // The samples extend well past both window edges, so the window time must
    // come from the 100 and 200 km/h crossings, not the first and last sample.
    const normalized = normalizeRun(makeRun({ samples: makeSamples(7.5) }), KMH);
    expect(normalized.windowSeconds).toBeCloseTo(7.5, 4);
  });

  it('recovers the underlying shape', () => {
    // The source is p(u) = u^0.8 by construction.
    const normalized = normalizeRun(makeRun({ samples: makeSamples(10, 0.1, 0.8) }), KMH);
    for (const u of [0.25, 0.5, 0.75]) {
      const index = Math.round(u * (normalized.p.length - 1));
      expect(normalized.p[index]).toBeCloseTo(u ** 0.8, 2);
    }
  });

  it('is invariant to the time origin', () => {
    const shifted = makeSamples(10).map((s) => ({ ...s, t: s.t + 137.4 }));
    const a = normalizeRun(makeRun(), KMH);
    const b = normalizeRun(makeRun({ samples: shifted }), KMH);
    a.p.forEach((v, i) => expect(b.p[i]).toBeCloseTo(v, 9));
  });

  it('normalizes runs of different lengths onto a comparable shape', () => {
    // Alignment is by normalized progress, so a 4 s and a 12 s run of the same
    // shape produce the same normalized curve.
    const fast = normalizeRun(makeRun({ samples: makeSamples(4, 0.1) }), KMH);
    const slow = normalizeRun(makeRun({ samples: makeSamples(12, 0.3) }), KMH);
    fast.p.forEach((v, i) => expect(slow.p[i]).toBeCloseTo(v, 2));
  });

  it('removes a shift dip from a single run', () => {
    const samples = makeSamples(10, 0.25);
    samples[12] = { ...samples[12], speed: samples[12].speed - 2 };
    const normalized = normalizeRun(makeRun({ samples }), KMH);
    expect(isStrictlyIncreasing(normalized.p)).toBe(true);
  });

  it('handles mph runs', () => {
    const mphWindow = windowToMs(STANDARD_WINDOWS['mph-60-130']);
    const samples: RawSample[] = [];
    // Spans 60 to 130 mph, crossing both edges well inside the sample range.
    for (let t = 0; t <= 12; t += 0.4) samples.push({ t, speed: 55 + 11 * t ** 0.85 });
    const normalized = normalizeRun(
      makeRun({ mode: 'mph-60-130', unit: 'mph', samples }),
      mphWindow,
    );
    expect(normalized.p[0]).toBe(0);
    expect(isStrictlyIncreasing(normalized.p)).toBe(true);
  });

  it('throws when the run does not span the window', () => {
    const run = makeRun({ samples: [{ t: 0, speed: 50 }, { t: 4, speed: 80 }] });
    expect(() => normalizeRun(run, KMH)).toThrow(/does not span/);
  });

  it('rejects a non-increasing speed window', () => {
    expect(() => normalizeRun(makeRun(), { v0: 50, v1: 50 })).toThrow();
  });
});

describe('median curve across runs', () => {
  const runs = [0.75, 0.8, 0.85].map((gamma, i) =>
    normalizeRun(makeRun({ id: `run-${i}`, samples: makeSamples(10, 0.2, gamma) }), KMH),
  );

  it('produces a valid normalized curve', () => {
    const { u, p } = medianCurve(runs);
    expect(u).toEqual(canonicalGrid());
    expect(p[0]).toBe(0);
    expect(p[p.length - 1]).toBe(1);
    expect(isStrictlyIncreasing(p)).toBe(true);
  });

  it('lands between the contributing runs', () => {
    const { p } = medianCurve(runs);
    const mid = Math.floor(p.length / 2);
    const values = runs.map((r) => r.p[mid]).sort((a, b) => a - b);
    expect(p[mid]).toBeGreaterThanOrEqual(values[0] - 0.02);
    expect(p[mid]).toBeLessThanOrEqual(values[2] + 0.02);
  });

  it('rejects an outlier run rather than averaging it in', () => {
    const outlier = normalizeRun(
      makeRun({ id: 'outlier', samples: makeSamples(10, 0.2, 0.3) }),
      KMH,
    );
    const withOutlier = medianCurve([...runs, outlier, runs[0]]);
    const without = medianCurve(runs);
    const mid = Math.floor(without.p.length / 2);
    expect(Math.abs(withOutlier.p[mid] - without.p[mid])).toBeLessThan(0.05);
  });

  it('smooths a shift dip present in every run', () => {
    const dipped = [0, 1, 2].map((i) => {
      const samples = makeSamples(10, 0.2);
      samples[20] = { ...samples[20], speed: samples[20].speed - 1.2 };
      return normalizeRun(makeRun({ id: `dip-${i}`, samples }), KMH);
    });
    const { p } = medianCurve(dipped);
    expect(isStrictlyIncreasing(p)).toBe(true);
    // No flat spot survives: every step is a real increase.
    for (let i = 1; i < p.length; i += 1) {
      expect(p[i] - p[i - 1]).toBeGreaterThan(0);
    }
  });

  it('works with a single run', () => {
    const { p } = medianCurve([runs[0]]);
    expect(isStrictlyIncreasing(p)).toBe(true);
  });

  it('rejects no runs and ragged grids', () => {
    expect(() => medianCurve([])).toThrow(/no runs/);
    expect(() =>
      medianCurve([runs[0], { ...runs[1], u: [0, 1], p: [0, 1] }]),
    ).toThrow(/common grid/);
  });
});

describe('bracket assignment', () => {
  it('snaps to the nearest half second', () => {
    expect(bracketFor(8.0)).toBe(8);
    expect(bracketFor(8.2)).toBe(8);
    expect(bracketFor(8.3)).toBe(8.5);
    expect(bracketFor(8.74)).toBe(8.5);
    expect(bracketFor(8.76)).toBe(9);
  });

  it('clamps to the 2.0-30.0 range', () => {
    expect(bracketFor(1.1)).toBe(2);
    expect(bracketFor(45)).toBe(30);
  });

  it('returns clean half-second values without float drift', () => {
    for (let t = 2; t <= 30; t += 0.17) {
      const bracket = bracketFor(t);
      expect(bracket).toBe(Number(bracket.toFixed(1)));
      expect((bracket * 2) % 1).toBe(0);
    }
  });
});

describe('canonical grid', () => {
  it('is uniform from 0 to 1', () => {
    const grid = canonicalGrid();
    expect(grid).toHaveLength(101);
    expect(grid[0]).toBe(0);
    expect(grid[100]).toBe(1);
    expect(grid[50]).toBeCloseTo(0.5, 12);
  });
});
