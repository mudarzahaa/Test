import {
  axisMapper,
  fromGraphTrace,
  fromTimeslipPoints,
  fromVideoFrames,
  parseDigitizerExport,
  type RunIdentity,
} from '../digitize';
import { buildDataset, confidenceForRunCount, PROVISIONAL_SOURCE } from '../build';
import { compressBrackets, renderCoverageReport, summarizeDataset } from '../coverage';
import {
  generateProvisionalCurve,
  minimumViablePower,
  modelAcceleration,
  solveSpecificPower,
  windowTimeForPower,
} from '../provisional';
import { validateDataset } from '../../../src/core/curves/schema';
import { isStrictlyIncreasing } from '../../../src/core/numeric/monotonic';
import { STANDARD_WINDOWS, windowToMs } from '../../../src/core/units';
import type { RawRun } from '../../../src/core/curves/rawRun';

const KMH = windowToMs(STANDARD_WINDOWS['kmh-100-200']);

const identity: RunIdentity = {
  id: 'test/digitized-1',
  mode: 'kmh-100-200',
  unit: 'kmh',
  source: { id: 'test/graph', kind: 'dragy-graph', title: 'test graph' },
  curatedBy: 'tester',
  curatedDate: '2026-01-01',
};

describe('digitization utility', () => {
  describe('axis calibration', () => {
    it('maps pixels to values affinely', () => {
      const map = axisMapper({ pixelA: 100, valueA: 0, pixelB: 600, valueB: 10 });
      expect(map(100)).toBeCloseTo(0, 12);
      expect(map(600)).toBeCloseTo(10, 12);
      expect(map(350)).toBeCloseTo(5, 12);
      // Extrapolates outside the calibration ticks.
      expect(map(50)).toBeCloseTo(-1, 12);
    });

    it('handles an inverted axis, as a top-left pixel origin produces', () => {
      const map = axisMapper({ pixelA: 640, valueA: 80, pixelB: 90, valueB: 220 });
      expect(map(640)).toBeCloseTo(80, 12);
      expect(map(90)).toBeCloseTo(220, 12);
      expect(map(365)).toBeCloseTo(150, 12);
    });

    it('rejects duplicate calibration pixels', () => {
      expect(() => axisMapper({ pixelA: 10, valueA: 0, pixelB: 10, valueB: 5 })).toThrow(
        /distinct pixel/,
      );
    });
  });

  it('converts a traced graph into a run', () => {
    const xAxis = { pixelA: 100, valueA: 0, pixelB: 600, valueB: 10 };
    const yAxis = { pixelA: 500, valueA: 100, pixelB: 100, valueB: 200 };
    const points = [
      { x: 100, y: 500 },
      { x: 350, y: 300 },
      { x: 600, y: 100 },
    ];
    const run = fromGraphTrace(identity, points, xAxis, yAxis);
    expect(run.extractionMethod).toBe('dragy-graph-digitized');
    expect(run.samples[0]).toEqual({ t: 0, speed: 100 });
    expect(run.samples[2].t).toBeCloseTo(10, 12);
    expect(run.samples[2].speed).toBeCloseTo(200, 12);
  });

  it('sorts traced points by time', () => {
    const run = fromGraphTrace(
      identity,
      [
        { x: 600, y: 100 },
        { x: 100, y: 500 },
      ],
      { pixelA: 100, valueA: 0, pixelB: 600, valueB: 10 },
      { pixelA: 500, valueA: 100, pixelB: 100, valueB: 200 },
    );
    expect(run.samples[0].t).toBeLessThan(run.samples[1].t);
  });

  it('converts timeslip points', () => {
    const run = fromTimeslipPoints(identity, [
      { speed: 100, cumulativeSeconds: 4.2 },
      { speed: 150, cumulativeSeconds: 8.1 },
      { speed: 200, cumulativeSeconds: 14.5 },
    ]);
    expect(run.extractionMethod).toBe('dragy-timeslip-points');
    expect(run.samples).toHaveLength(3);
    expect(run.samples[2].speed).toBe(200);
  });

  it('converts video frames, timing relative to the first frame', () => {
    const run = fromVideoFrames(identity, 30, [
      { frameIndex: 300, speed: 100 },
      { frameIndex: 330, speed: 130 },
      { frameIndex: 450, speed: 200 },
    ]);
    expect(run.extractionMethod).toBe('speed-overlay-video-frames');
    expect(run.samples[0].t).toBe(0);
    expect(run.samples[1].t).toBeCloseTo(1, 12);
    expect(run.samples[2].t).toBeCloseTo(5, 12);
  });

  it('rejects an unattributed or under-specified run', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ];
    const axis = { pixelA: 0, valueA: 0, pixelB: 1, valueB: 1 };
    expect(() =>
      fromGraphTrace({ ...identity, source: undefined as never }, points, axis, axis),
    ).toThrow(/no source reference/);
    expect(() =>
      fromGraphTrace({ ...identity, curatedBy: '' }, points, axis, axis),
    ).toThrow(/no curatedBy/);
  });

  it('rejects too-short inputs', () => {
    const axis = { pixelA: 0, valueA: 0, pixelB: 1, valueB: 1 };
    expect(() => fromGraphTrace(identity, [{ x: 0, y: 0 }], axis, axis)).toThrow(/at least 2/);
    expect(() => fromTimeslipPoints(identity, [{ speed: 1, cumulativeSeconds: 1 }])).toThrow(
      /at least 2/,
    );
    expect(() => fromVideoFrames(identity, 0, [])).toThrow(/fps must be positive/);
  });

  describe('digitizer export parsing', () => {
    it('parses comma, semicolon and tab separated rows', () => {
      expect(parseDigitizerExport('1,2\n3;4\n5\t6')).toEqual([
        { x: 1, y: 2 },
        { x: 3, y: 4 },
        { x: 5, y: 6 },
      ]);
    });

    it('skips comments, blank lines and header rows', () => {
      const text = '# comment\n\nx,y\n1.5,2.5\n  \n3,4\n';
      expect(parseDigitizerExport(text)).toEqual([
        { x: 1.5, y: 2.5 },
        { x: 3, y: 4 },
      ]);
    });

    it('returns nothing for empty input', () => {
      expect(parseDigitizerExport('')).toEqual([]);
    });
  });
});

describe('provisional road-load model', () => {
  it('has positive acceleration only above the viable power floor', () => {
    const floor = minimumViablePower(KMH);
    expect(modelAcceleration(KMH.v1, floor)).toBeCloseTo(0, 9);
    expect(modelAcceleration(KMH.v1, floor * 1.5)).toBeGreaterThan(0);
    expect(windowTimeForPower(KMH, floor)).toBe(Number.POSITIVE_INFINITY);
  });

  it('window time decreases monotonically with power', () => {
    const floor = minimumViablePower(KMH);
    let previous = Number.POSITIVE_INFINITY;
    for (const multiple of [1.05, 1.5, 3, 10, 50]) {
      const t = windowTimeForPower(KMH, floor * multiple);
      expect(t).toBeLessThan(previous);
      previous = t;
    }
  });

  it('solves for the power that hits a target bracket time', () => {
    for (const target of [2, 5.5, 10, 21.5, 30]) {
      const power = solveSpecificPower(KMH, target);
      expect(windowTimeForPower(KMH, power)).toBeCloseTo(target, 6);
    }
  });

  it('generates a valid normalized curve for every bracket', () => {
    for (const bracket of [2, 6.5, 15, 30]) {
      const { u, p } = generateProvisionalCurve(KMH, bracket);
      expect(u[0]).toBe(0);
      expect(u[u.length - 1]).toBe(1);
      expect(p[0]).toBe(0);
      expect(p[p.length - 1]).toBe(1);
      expect(isStrictlyIncreasing(p)).toBe(true);
    }
  });

  it('shows acceleration decaying as speed rises', () => {
    // Progress in the first half of the window exceeds progress in the second:
    // the car covers more of the speed range early on.
    const { p } = generateProvisionalCurve(KMH, 10);
    const mid = p[Math.floor((p.length - 1) / 2)];
    expect(mid).toBeGreaterThan(0.5);
  });

  it('makes slower cars fall off harder, as drag dictates', () => {
    // A lower-powered car spends relatively more of its budget fighting drag,
    // so its normalized curve is more front-loaded.
    const fast = generateProvisionalCurve(KMH, 3).p[50];
    const slow = generateProvisionalCurve(KMH, 25).p[50];
    expect(slow).toBeGreaterThan(fast);
  });

  it('is deterministic', () => {
    const a = generateProvisionalCurve(KMH, 8);
    const b = generateProvisionalCurve(KMH, 8);
    expect(a.p).toEqual(b.p);
    expect(a.specificPower).toBe(b.specificPower);
  });
});

describe('dataset builder', () => {
  const buildOptions = { curatedDate: '2026-01-01', generatedAt: '2026-01-01T00:00:00.000Z' };

  it('marks every bracket provisional when there are no runs', () => {
    const report = buildDataset('kmh-100-200', [], buildOptions);
    expect(report.dataset.curves).toHaveLength(57);
    expect(report.provisionalBrackets).toBe(57);
    expect(report.measuredBrackets).toBe(0);
    expect(validateDataset(report.dataset)).toEqual([]);
    for (const curve of report.dataset.curves) {
      expect(curve.metadata.status).toBe('provisional');
      expect(curve.metadata.sourceRunCount).toBe(0);
      expect(curve.metadata.sources[0].id).toBe(PROVISIONAL_SOURCE.id);
      expect(curve.metadata.extractionMethod).toBe('physics-model-provisional');
    }
  });

  it('derives measured status from real runs and interpolates the gaps', () => {
    // Three runs land in the 8.0 s bracket, one in the 12.0 s bracket.
    const runs = [8, 8, 8, 12].map((seconds, i) => syntheticRun(`run-${i}`, seconds));
    const report = buildDataset('kmh-100-200', runs, buildOptions);
    expect(report.acceptedRuns).toBe(4);
    expect(validateDataset(report.dataset)).toEqual([]);

    const at8 = report.dataset.curves.find((c) => c.metadata.bracketSeconds === 8)!;
    expect(at8.metadata.status).toBe('measured');
    expect(at8.metadata.sourceRunCount).toBe(3);
    expect(at8.metadata.confidence).toBe('medium');

    const at10 = report.dataset.curves.find((c) => c.metadata.bracketSeconds === 10)!;
    expect(at10.metadata.status).toBe('interpolated');
    expect(at10.metadata.interpolatedFrom).toEqual([8, 12]);
    expect(at10.metadata.sourceRunCount).toBe(0);

    // Outside the measured span the nearest measured shape is held.
    const at2 = report.dataset.curves.find((c) => c.metadata.bracketSeconds === 2)!;
    expect(at2.metadata.status).toBe('interpolated');
    expect(at2.metadata.interpolatedFrom).toEqual([8]);

    // Nothing is provisional once real runs exist for the mode.
    expect(report.provisionalBrackets).toBe(0);
  });

  it('interpolates monotonically between measured brackets', () => {
    const runs = [syntheticRun('a', 8, 0.9), syntheticRun('b', 12, 0.6)];
    const report = buildDataset('kmh-100-200', runs, buildOptions);
    for (const curve of report.dataset.curves) {
      expect(isStrictlyIncreasing(curve.p)).toBe(true);
      expect(curve.p[0]).toBe(0);
      expect(curve.p[curve.p.length - 1]).toBe(1);
    }
  });

  it('reports rejected runs without letting them into the dataset', () => {
    const good = syntheticRun('good', 9);
    const bad: RawRun = { ...syntheticRun('bad', 9), samples: [{ t: 0, speed: 10 }] };
    const report = buildDataset('kmh-100-200', [good, bad], buildOptions);
    expect(report.acceptedRuns).toBe(1);
    expect(report.rejectedRuns).toBe(1);
    expect(report.validations.find((v) => v.runId === 'bad')?.ok).toBe(false);
    const at9 = report.dataset.curves.find((c) => c.metadata.bracketSeconds === 9)!;
    expect(at9.metadata.sourceRunCount).toBe(1);
  });

  it('ignores runs belonging to the other mode', () => {
    const report = buildDataset(
      'mph-60-130',
      [syntheticRun('kmh-run', 9)],
      buildOptions,
    );
    expect(report.acceptedRuns).toBe(0);
    expect(report.provisionalBrackets).toBe(57);
  });

  it('is deterministic and reproducible', () => {
    const runs = [syntheticRun('a', 7), syntheticRun('b', 11)];
    const first = buildDataset('kmh-100-200', runs, buildOptions);
    const second = buildDataset('kmh-100-200', runs, buildOptions);
    expect(JSON.stringify(first.dataset)).toBe(JSON.stringify(second.dataset));
  });

  it('scales confidence with the run count, conservatively', () => {
    expect(confidenceForRunCount(0)).toBe('none');
    expect(confidenceForRunCount(1)).toBe('low');
    expect(confidenceForRunCount(2)).toBe('low');
    expect(confidenceForRunCount(3)).toBe('medium');
    expect(confidenceForRunCount(5)).toBe('high');
  });
});

describe('schema validation guards the integrity contract', () => {
  const buildOptions = { curatedDate: '2026-01-01', generatedAt: '2026-01-01T00:00:00.000Z' };
  const dataset = buildDataset('kmh-100-200', [], buildOptions).dataset;

  it('accepts a well-formed dataset', () => {
    expect(validateDataset(dataset)).toEqual([]);
  });

  it('rejects a "measured" curve with no source runs', () => {
    const tampered = structuredClone(dataset);
    tampered.curves[0].metadata.status = 'measured';
    expect(validateDataset(tampered).join()).toMatch(/requires at least one source run/);
  });

  it('rejects a "provisional" curve claiming source runs', () => {
    const tampered = structuredClone(dataset);
    tampered.curves[0].metadata.sourceRunCount = 4;
    expect(validateDataset(tampered).join()).toMatch(/must not claim source runs/);
  });

  it('rejects an "interpolated" curve with no origin brackets', () => {
    const tampered = structuredClone(dataset);
    tampered.curves[0].metadata.status = 'interpolated';
    expect(validateDataset(tampered).join()).toMatch(/requires interpolatedFrom/);
  });

  it('rejects a non-monotone or unpinned curve', () => {
    const tampered = structuredClone(dataset);
    tampered.curves[0].p[10] = tampered.curves[0].p[9];
    expect(validateDataset(tampered).join()).toMatch(/p not strictly increasing/);

    const unpinned = structuredClone(dataset);
    unpinned.curves[0].p[0] = 0.01;
    expect(validateDataset(unpinned).join()).toMatch(/p\(0\) must be exactly 0/);
  });

  it('rejects missing provenance fields', () => {
    const tampered = structuredClone(dataset);
    tampered.curves[0].metadata.curatedDate = '';
    expect(validateDataset(tampered).join()).toMatch(/missing curatedDate/);
  });

  it('rejects an unsupported schema version', () => {
    const tampered = structuredClone(dataset);
    tampered.schemaVersion = 99;
    expect(validateDataset(tampered).join()).toMatch(/unsupported schemaVersion/);
  });
});

describe('coverage report', () => {
  const buildOptions = { curatedDate: '2026-01-01', generatedAt: '2026-01-01T00:00:00.000Z' };

  it('summarizes an all-provisional dataset', () => {
    const dataset = buildDataset('kmh-100-200', [], buildOptions).dataset;
    const summary = summarizeDataset(dataset);
    expect(summary.provisional).toBe(57);
    expect(summary.measured).toBe(0);
    expect(summary.measuredFraction).toBe(0);
    expect(summary.totalSourceRuns).toBe(0);
    // The physics model is not counted as a real source.
    expect(summary.distinctSources).toBe(0);
    expect(summary.unmeasuredBrackets).toHaveLength(57);
  });

  it('counts real sources once runs exist', () => {
    const dataset = buildDataset(
      'kmh-100-200',
      [syntheticRun('a', 9), syntheticRun('b', 9)],
      buildOptions,
    ).dataset;
    const summary = summarizeDataset(dataset);
    expect(summary.measured).toBe(1);
    expect(summary.totalSourceRuns).toBe(2);
    expect(summary.distinctSources).toBe(1);
  });

  it('compresses bracket lists into readable ranges', () => {
    expect(compressBrackets([2, 2.5, 3, 8, 9, 9.5])).toBe('2.0-3.0, 8.0, 9.0-9.5');
    expect(compressBrackets([])).toBe('none');
    expect(compressBrackets([7])).toBe('7.0');
  });

  it('leads with the no-measured-data warning when nothing is measured', () => {
    const datasets = [
      buildDataset('kmh-100-200', [], buildOptions).dataset,
      buildDataset('mph-60-130', [], buildOptions).dataset,
    ];
    const report = renderCoverageReport({ datasets, validations: {} });
    expect(report).toMatch(/No measured data in this build/);
    expect(report).toMatch(/not from any Dragy\s+measurement/);
    expect(report).toMatch(/\| `provisional` \| 0 \| low \|/);
  });

  it('lists rejected runs so a curator can fix them', () => {
    const bad: RawRun = { ...syntheticRun('bad', 9), samples: [{ t: 0, speed: 10 }] };
    const built = buildDataset('kmh-100-200', [bad], buildOptions);
    const report = renderCoverageReport({
      datasets: [built.dataset],
      validations: { 'kmh-100-200': built.validations },
    });
    expect(report).toMatch(/Rejected runs:/);
    expect(report).toMatch(/`bad`/);
  });
});

/**
 * A clean synthetic run whose 100 -> 200 km/h crossing takes EXACTLY
 * `windowSeconds`, with lead-in and lead-out samples outside the window so the
 * builder has to interpolate the crossings rather than read the first and last
 * sample.
 */
function syntheticRun(id: string, windowSeconds: number, gamma = 0.8): RawRun {
  const LEAD = 0.5;
  const samples: { t: number; speed: number }[] = [];

  // Lead-in: 92 -> 100 km/h, reaching exactly 100 at t = LEAD.
  for (let t = 0; t < LEAD - 1e-9; t += LEAD / 4) {
    samples.push({ t, speed: 92 + (8 * t) / LEAD });
  }
  // The window itself: p(u) = u^gamma across exactly `windowSeconds`.
  const step = windowSeconds / 40;
  for (let i = 0; i <= 40; i += 1) {
    const u = i / 40;
    samples.push({ t: LEAD + i * step, speed: 100 + 100 * u ** gamma });
  }
  // Lead-out past 200 km/h.
  for (let i = 1; i <= 3; i += 1) {
    samples.push({ t: LEAD + windowSeconds + i * step, speed: 200 + 3 * i });
  }

  return {
    id,
    mode: 'kmh-100-200',
    unit: 'kmh',
    source: { id: 'test/source', kind: 'dragy-graph', title: 'test source' },
    extractionMethod: 'dragy-graph-digitized',
    curatedBy: 'tester',
    curatedDate: '2026-01-01',
    samples,
  };
}
