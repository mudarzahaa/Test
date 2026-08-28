import {
  enforceStrictlyIncreasing,
  isNonDecreasing,
  isStrictlyIncreasing,
  isotonicIncreasing,
  pinEndpoints,
} from '../monotonic';

describe('monotonic curve enforcement', () => {
  it('leaves an already increasing sequence untouched', () => {
    const ys = [0, 0.2, 0.5, 0.9, 1];
    expect(isotonicIncreasing(ys)).toEqual(ys);
  });

  it('removes a dip by pooling, not by dragging the tail up', () => {
    // A gearshift dip: the pooled block averages, so later values are unchanged.
    const ys = [0, 0.4, 0.3, 0.8, 1];
    const out = isotonicIncreasing(ys);
    expect(isNonDecreasing(out)).toBe(true);
    // The two violating samples pool to their mean, 0.35.
    expect(out[1]).toBeCloseTo(0.35, 12);
    expect(out[2]).toBeCloseTo(0.35, 12);
    // Everything outside the violation is preserved exactly.
    expect(out[0]).toBe(0);
    expect(out[3]).toBe(0.8);
    expect(out[4]).toBe(1);
  });

  it('preserves the sum, unlike a running maximum', () => {
    const ys = [0, 0.4, 0.3, 0.8, 1];
    const sum = (a: number[]): number => a.reduce((x, y) => x + y, 0);
    expect(sum(isotonicIncreasing(ys))).toBeCloseTo(sum(ys), 12);
  });

  it('handles a fully decreasing sequence by flattening to the mean', () => {
    const out = isotonicIncreasing([5, 4, 3, 2, 1]);
    expect(isNonDecreasing(out)).toBe(true);
    out.forEach((v) => expect(v).toBeCloseTo(3, 12));
  });

  it('handles empty and single-element input', () => {
    expect(isotonicIncreasing([])).toEqual([]);
    expect(isotonicIncreasing([7])).toEqual([7]);
  });

  it('respects sample weights', () => {
    // The heavier sample dominates the pooled value.
    const out = isotonicIncreasing([0.4, 0.3], [1, 9]);
    expect(out[0]).toBeCloseTo(0.31, 12);
    expect(out[1]).toBeCloseTo(0.31, 12);
  });

  it('turns flat pools into a strictly increasing ramp', () => {
    const pooled = isotonicIncreasing([0, 0.4, 0.3, 0.8, 1]);
    const strict = enforceStrictlyIncreasing(pooled, 1e-9);
    expect(isStrictlyIncreasing(strict)).toBe(true);
    // The epsilon is genuinely minimal.
    expect(strict[2] - strict[1]).toBeCloseTo(1e-9, 15);
  });

  it('pins the endpoints to exactly 0 and 1', () => {
    const out = pinEndpoints([0.02, 0.3, 0.7, 0.98]);
    expect(out[0]).toBe(0);
    expect(out[out.length - 1]).toBe(1);
    expect(isStrictlyIncreasing(out)).toBe(true);
    // Interior spacing is preserved up to the affine rescale.
    expect(out[1]).toBeCloseTo((0.3 - 0.02) / 0.96, 12);
  });

  it('falls back to a linear ramp on a degenerate constant input', () => {
    const out = pinEndpoints([0.5, 0.5, 0.5]);
    expect(out).toEqual([0, 0.5, 1]);
  });

  it('rejects pinning fewer than 2 samples', () => {
    expect(() => pinEndpoints([1])).toThrow(/at least 2/);
  });

  it('detects monotonicity correctly', () => {
    expect(isNonDecreasing([1, 1, 2])).toBe(true);
    expect(isStrictlyIncreasing([1, 1, 2])).toBe(false);
    expect(isNonDecreasing([1, 0.9999, 2], 1e-3)).toBe(true);
  });
});
