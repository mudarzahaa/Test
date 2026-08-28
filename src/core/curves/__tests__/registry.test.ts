import {
  allBrackets,
  blendCurves,
  findBracketPair,
  resolveCurve,
  selectDatasetForWindow,
  standardWindowMs,
  windowCoverageScore,
  windowOverlapScore,
} from '../registry';
import { isStrictlyIncreasing } from '../../numeric/monotonic';
import { canonicalGrid } from '../normalize';
import { kmhToMs, mphToMs } from '../../units';
import { makeCurve, makeSyntheticLibrary } from '../../../../tests/helpers/syntheticCurves';

const LIBRARY = makeSyntheticLibrary();
const KMH_WINDOW = { v0: kmhToMs(100), v1: kmhToMs(200) };

describe('bracket enumeration', () => {
  it('covers 2.0 to 30.0 in half-second steps', () => {
    const brackets = allBrackets();
    expect(brackets[0]).toBe(2);
    expect(brackets[brackets.length - 1]).toBe(30);
    expect(brackets).toHaveLength(57);
    expect(brackets).toContain(2.5);
    expect(brackets).toContain(29.5);
    // No floating-point drift, e.g. 6.800000000000001.
    brackets.forEach((b) => expect(b).toBe(Number(b.toFixed(1))));
  });
});

describe('findBracketPair', () => {
  const curves = LIBRARY['kmh-100-200'].curves;

  it('lands exactly on a bracket boundary with zero blend weight', () => {
    const pair = findBracketPair(curves, 7);
    expect(pair.lower.metadata.bracketSeconds).toBe(7);
    expect(pair.weight).toBeCloseTo(0, 12);
  });

  it('splits an exactly-halfway time evenly', () => {
    const pair = findBracketPair(curves, 7.25);
    expect(pair.lower.metadata.bracketSeconds).toBe(7);
    expect(pair.upper.metadata.bracketSeconds).toBe(7.5);
    expect(pair.weight).toBeCloseTo(0.5, 9);
  });

  it('weights towards the nearer bracket', () => {
    expect(findBracketPair(curves, 7.1).weight).toBeCloseTo(0.2, 9);
    expect(findBracketPair(curves, 7.4).weight).toBeCloseTo(0.8, 9);
  });

  it('clamps below 2.0 and above 30.0 and says so', () => {
    const low = findBracketPair(curves, 1);
    expect(low.lower.metadata.bracketSeconds).toBe(2);
    expect(low.clamped).toBe(true);
    const high = findBracketPair(curves, 45);
    expect(high.lower.metadata.bracketSeconds).toBe(30);
    expect(high.clamped).toBe(true);
  });

  it('does not report clamping at the exact limits', () => {
    expect(findBracketPair(curves, 2).clamped).toBe(false);
    expect(findBracketPair(curves, 30).clamped).toBe(false);
  });

  it('rejects an empty dataset', () => {
    expect(() => findBracketPair([], 5)).toThrow(/no curves/);
  });
});

describe('curve blending between brackets', () => {
  const grid = canonicalGrid();
  const lower = makeCurve('kmh-100-200', 8, grid.map((u) => u));
  const upper = makeCurve('kmh-100-200', 8.5, (() => {
    const p = grid.map((u) => u ** 0.5);
    p[0] = 0;
    p[p.length - 1] = 1;
    return p;
  })());

  it('returns each endpoint curve exactly at weight 0 and 1', () => {
    expect(blendCurves(lower, upper, 0).p).toEqual(lower.p);
    expect(blendCurves(lower, upper, 1).p).toEqual(upper.p);
  });

  it('produces the pointwise convex combination', () => {
    const blended = blendCurves(lower, upper, 0.25);
    for (let i = 1; i < grid.length - 1; i += 1) {
      expect(blended.p[i]).toBeCloseTo(0.75 * lower.p[i] + 0.25 * upper.p[i], 12);
    }
  });

  it('keeps the blend strictly increasing and endpoint-pinned', () => {
    for (const w of [0.1, 0.33, 0.5, 0.9]) {
      const blended = blendCurves(lower, upper, w);
      expect(isStrictlyIncreasing(blended.p)).toBe(true);
      expect(blended.p[0]).toBe(0);
      expect(blended.p[blended.p.length - 1]).toBe(1);
    }
  });

  it('clamps out-of-range weights', () => {
    expect(blendCurves(lower, upper, -1).p).toEqual(lower.p);
    expect(blendCurves(lower, upper, 5).p).toEqual(upper.p);
  });

  it('rejects mismatched grids', () => {
    const short = makeCurve('kmh-100-200', 9, canonicalGrid(11));
    expect(() => blendCurves(lower, short, 0.5)).toThrow(/common grid/);
  });
});

describe('blending is continuous - no snapping between brackets', () => {
  it('changes the curve smoothly as the entered time is swept', () => {
    // Sample p(0.5) across a bracket boundary; a snap would show as a jump.
    const sample = (seconds: number): number =>
      resolveCurve(LIBRARY, { seconds, window: KMH_WINDOW, mode: 'kmh-100-200' }).spline.at(0.5);

    let maxStep = 0;
    let previous = sample(6.5);
    for (let t = 6.51; t <= 8.5; t += 0.01) {
      const current = sample(t);
      maxStep = Math.max(maxStep, Math.abs(current - previous));
      previous = current;
    }
    // A snap-to-nearest would produce a step the size of a whole bracket
    // difference; a continuous blend produces steps ~1/50 of that.
    const bracketDifference = Math.abs(sample(7) - sample(7.5));
    expect(maxStep).toBeLessThan(bracketDifference / 10);
  });

  it('reaches the endpoint curves exactly at bracket times', () => {
    const at7 = resolveCurve(LIBRARY, { seconds: 7, window: KMH_WINDOW, mode: 'kmh-100-200' });
    const stored = LIBRARY['kmh-100-200'].curves.find((c) => c.metadata.bracketSeconds === 7)!;
    expect(at7.p).toEqual(stored.p);
  });
});

describe('custom speed-window source selection', () => {
  it('scores identical windows at 1 and disjoint windows at 0 (similarity)', () => {
    const kmh = standardWindowMs('kmh-100-200');
    expect(windowOverlapScore(kmh, kmh)).toBeCloseTo(1, 12);
    expect(windowOverlapScore({ v0: 0, v1: 5 }, { v0: 50, v1: 60 })).toBe(0);
  });

  it('scores coverage by how much of the request the reference spans', () => {
    const kmh = standardWindowMs('kmh-100-200');
    // Fully contained in the reference window -> full coverage.
    expect(windowCoverageScore({ v0: kmhToMs(120), v1: kmhToMs(180) }, kmh)).toBeCloseTo(1, 12);
    // Half of the request sits above the reference window's top speed.
    expect(windowCoverageScore({ v0: kmhToMs(150), v1: kmhToMs(250) }, kmh)).toBeCloseTo(0.5, 9);
    // Entirely outside.
    expect(windowCoverageScore({ v0: 0, v1: 5 }, kmh)).toBe(0);
  });

  it('picks the km/h dataset for a window near 100-200 km/h', () => {
    const selection = selectDatasetForWindow({ v0: kmhToMs(110), v1: kmhToMs(190) });
    expect(selection.mode).toBe('kmh-100-200');
    expect(selection.extrapolated).toBe(false);
  });

  it('picks the mph dataset for a window near 60-130 mph', () => {
    // 70-125 mph is fully inside the mph window but pokes above the km/h
    // window's 200 km/h top, so coverage - not window width - decides.
    const selection = selectDatasetForWindow({ v0: mphToMs(70), v1: mphToMs(125) });
    expect(selection.mode).toBe('mph-60-130');
    expect(selection.extrapolated).toBe(false);
    expect(selection.score).toBeCloseTo(1, 9);
  });

  it('prefers full coverage over a closer-width window', () => {
    // Both cover this request fully; the km/h window is the tighter match.
    const contained = selectDatasetForWindow({ v0: kmhToMs(110), v1: kmhToMs(190) });
    expect(contained.score).toBeCloseTo(1, 9);
    expect(contained.mode).toBe('kmh-100-200');

    // Raising the top speed past 200 km/h flips the choice to the mph dataset.
    const overTop = selectDatasetForWindow({ v0: kmhToMs(110), v1: kmhToMs(207) });
    expect(overTop.mode).toBe('mph-60-130');
    expect(overTop.score).toBeCloseTo(1, 9);
  });

  it('is deterministic - the same window always picks the same dataset', () => {
    const window = { v0: kmhToMs(120), v1: kmhToMs(180) };
    const picks = Array.from({ length: 25 }, () => selectDatasetForWindow(window).mode);
    expect(new Set(picks).size).toBe(1);
  });

  it('flags a window with no overlap and falls back to the nearest midpoint', () => {
    // 0-50 km/h sits entirely below both reference windows.
    const selection = selectDatasetForWindow({ v0: 0, v1: kmhToMs(50) });
    expect(selection.extrapolated).toBe(true);
    expect(selection.score).toBe(0);
    expect(['kmh-100-200', 'mph-60-130']).toContain(selection.mode);
  });

  it('breaks exact ties with the fixed priority order', () => {
    // A window that swallows both reference windows scores them by IoU; the
    // tie-break must be stable regardless of the order the modes are offered.
    const wide = { v0: 0, v1: 200 };
    const a = selectDatasetForWindow(wide, ['kmh-100-200', 'mph-60-130']).mode;
    const b = selectDatasetForWindow(wide, ['mph-60-130', 'kmh-100-200']).mode;
    expect(a).toBe(b);
  });
});

describe('resolveCurve provenance', () => {
  it('reports the contributing brackets and their weights', () => {
    const resolved = resolveCurve(LIBRARY, {
      seconds: 7.25,
      window: KMH_WINDOW,
      mode: 'kmh-100-200',
    });
    expect(resolved.provenance.contributions).toHaveLength(2);
    expect(resolved.provenance.contributions[0].bracketSeconds).toBe(7);
    expect(resolved.provenance.contributions[1].bracketSeconds).toBe(7.5);
    expect(resolved.provenance.contributions[0].weight).toBeCloseTo(0.5, 9);
  });

  it('reports a single contribution on an exact bracket', () => {
    const resolved = resolveCurve(LIBRARY, {
      seconds: 9,
      window: KMH_WINDOW,
      mode: 'kmh-100-200',
    });
    expect(resolved.provenance.contributions).toHaveLength(1);
    expect(resolved.provenance.contributions[0].weight).toBe(1);
  });

  it('propagates the weakest status of the blended brackets', () => {
    const grid = canonicalGrid();
    const p = grid.slice();
    const library = {
      'kmh-100-200': {
        ...LIBRARY['kmh-100-200'],
        curves: [
          makeCurve('kmh-100-200', 8, p, 'measured', 'high'),
          makeCurve('kmh-100-200', 8.5, p, 'provisional', 'low'),
        ],
      },
      'mph-60-130': LIBRARY['mph-60-130'],
    };
    const blended = resolveCurve(library, {
      seconds: 8.25,
      window: KMH_WINDOW,
      mode: 'kmh-100-200',
    });
    expect(blended.provenance.status).toBe('provisional');
    expect(blended.provenance.confidence).toBe('low');

    const pure = resolveCurve(library, {
      seconds: 8,
      window: KMH_WINDOW,
      mode: 'kmh-100-200',
    });
    expect(pure.provenance.status).toBe('measured');
    expect(pure.provenance.confidence).toBe('high');
  });

  it('flags a clamped time', () => {
    const resolved = resolveCurve(LIBRARY, {
      seconds: 45,
      window: KMH_WINDOW,
      mode: 'kmh-100-200',
    });
    expect(resolved.provenance.timeClamped).toBe(true);
    expect(resolved.provenance.summary).toMatch(/clamped/);
  });

  it('always yields a valid normalized curve', () => {
    for (const seconds of [2, 2.3, 5.7, 12.25, 29.9, 30]) {
      const resolved = resolveCurve(LIBRARY, {
        seconds,
        window: KMH_WINDOW,
        mode: 'kmh-100-200',
      });
      expect(resolved.p[0]).toBe(0);
      expect(resolved.p[resolved.p.length - 1]).toBe(1);
      expect(isStrictlyIncreasing(resolved.p)).toBe(true);
      expect(resolved.spline.at(0)).toBeCloseTo(0, 12);
      expect(resolved.spline.at(1)).toBeCloseTo(1, 12);
    }
  });

  it('selects a dataset from the window when no mode is given', () => {
    const resolved = resolveCurve(LIBRARY, {
      seconds: 8,
      window: { v0: mphToMs(65), v1: mphToMs(125) },
    });
    expect(resolved.provenance.sourceMode).toBe('mph-60-130');
    expect(resolved.provenance.windowExtrapolated).toBe(false);
  });
});
