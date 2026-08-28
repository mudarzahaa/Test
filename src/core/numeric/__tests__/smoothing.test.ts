import { linearFit, median, pointwiseMedian, polyFit, savitzkyGolay } from '../smoothing';

describe('smoothing and fitting', () => {
  it('leaves a cubic unchanged (Savitzky-Golay with order 3)', () => {
    // A polynomial of order <= polyOrder is reproduced exactly by SG.
    const ys = Array.from({ length: 41 }, (_, i) => {
      const x = i / 40;
      return 1 + 2 * x - 0.5 * x * x + 0.25 * x ** 3;
    });
    const out = savitzkyGolay(ys, 9, 3);
    out.forEach((v, i) => expect(v).toBeCloseTo(ys[i], 8));
  });

  it('suppresses a single-sample gearshift dip', () => {
    const clean = Array.from({ length: 41 }, (_, i) => i / 40);
    const dipped = clean.slice();
    dipped[20] -= 0.08;
    const out = savitzkyGolay(dipped, 9, 3);
    // The notch is largely removed and the neighbourhood stays near the trend.
    expect(Math.abs(out[20] - clean[20])).toBeLessThan(0.03);
    expect(Math.abs(out[10] - clean[10])).toBeLessThan(0.01);
  });

  it('returns the input for windows that are too small to filter', () => {
    expect(savitzkyGolay([1, 2], 9, 3)).toEqual([1, 2]);
    expect(savitzkyGolay([], 9, 3)).toEqual([]);
    expect(savitzkyGolay([1, 2, 3], 3, 3)).toEqual([1, 2, 3]);
  });

  it('fits a polynomial through exact data', () => {
    const xs = [-2, -1, 0, 1, 2];
    const ys = xs.map((x) => 3 - 2 * x + x * x);
    const c = polyFit(xs, ys, 2);
    expect(c[0]).toBeCloseTo(3, 9);
    expect(c[1]).toBeCloseTo(-2, 9);
    expect(c[2]).toBeCloseTo(1, 9);
  });

  it('fits a straight line', () => {
    const { slope, intercept } = linearFit([0, 1, 2, 3], [1, 3, 5, 7]);
    expect(slope).toBeCloseTo(2, 12);
    expect(intercept).toBeCloseTo(1, 12);
  });

  it('returns a flat fit for a vertical/degenerate x span', () => {
    const { slope, intercept } = linearFit([2, 2], [1, 3]);
    expect(slope).toBe(0);
    expect(intercept).toBeCloseTo(2, 12);
  });

  it('rejects a single-point line fit', () => {
    expect(() => linearFit([1], [1])).toThrow(/at least 2/);
  });

  it('computes medians for odd and even counts', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(Number.isNaN(median([]))).toBe(true);
  });

  it('takes a pointwise median across runs, rejecting outliers', () => {
    const out = pointwiseMedian([
      [0, 0.5, 1],
      [0, 0.52, 1],
      [0, 0.9, 1], // outlier run
    ]);
    expect(out[1]).toBeCloseTo(0.52, 12);
  });

  it('rejects ragged series', () => {
    expect(() => pointwiseMedian([[0, 1], [0, 1, 2]])).toThrow(/equal length/);
    expect(pointwiseMedian([])).toEqual([]);
  });
});
