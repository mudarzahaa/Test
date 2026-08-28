import { adaptiveSimpson, cumulativeSimpson, simpson } from '../integrate';

describe('numerical integration', () => {
  it('is exact for polynomials up to cubic (Simpson)', () => {
    expect(simpson(() => 5, 0, 3, 10)).toBeCloseTo(15, 12);
    expect(simpson((x) => 2 * x, 0, 4, 10)).toBeCloseTo(16, 12);
    expect(simpson((x) => x * x, 0, 3, 10)).toBeCloseTo(9, 10);
    expect(simpson((x) => x ** 3, 0, 2, 10)).toBeCloseTo(4, 10);
  });

  it('returns zero for a degenerate interval', () => {
    expect(simpson((x) => x, 2, 2, 10)).toBe(0);
  });

  it('rounds an odd interval count up to even', () => {
    expect(simpson((x) => x * x, 0, 3, 7)).toBeCloseTo(9, 10);
  });

  it('produces an accurate value at every cumulative node', () => {
    const { xs, integral } = cumulativeSimpson((x) => x * x, 0, 2, 20);
    expect(xs).toHaveLength(21);
    for (let i = 0; i < xs.length; i += 1) {
      expect(integral[i]).toBeCloseTo(xs[i] ** 3 / 3, 9);
    }
  });

  it('rejects too-coarse cumulative grids', () => {
    expect(() => cumulativeSimpson((x) => x, 0, 1, 1)).toThrow(/at least 2/);
  });

  it('converges on a non-polynomial integrand', () => {
    expect(adaptiveSimpson(Math.sin, 0, Math.PI, 1e-12)).toBeCloseTo(2, 10);
    expect(adaptiveSimpson((x) => 1 / x, 1, Math.E, 1e-12)).toBeCloseTo(1, 10);
    expect(adaptiveSimpson((x) => Math.exp(-x * x), 0, 3, 1e-12)).toBeCloseTo(0.8862073482, 8);
  });
});
