import { MonotoneCubicSpline, computePchipSlopes, resample } from '../pchip';
import { adaptiveSimpson } from '../integrate';

const linspace = (a: number, b: number, n: number): number[] =>
  Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));

describe('MonotoneCubicSpline', () => {
  it('interpolates its own knots exactly', () => {
    const xs = [0, 0.25, 0.5, 0.75, 1];
    const ys = [0, 0.3, 0.55, 0.8, 1];
    const s = new MonotoneCubicSpline(xs, ys);
    xs.forEach((x, i) => expect(s.at(x)).toBeCloseTo(ys[i], 12));
  });

  it('reproduces a straight line exactly', () => {
    // PCHIP of collinear data must stay collinear: every secant is equal, so
    // every slope equals that secant.
    const xs = linspace(0, 1, 11);
    const ys = xs.map((x) => 2 * x + 0.5);
    const s = new MonotoneCubicSpline(xs, ys);
    for (const x of linspace(0, 1, 97)) {
      expect(s.at(x)).toBeCloseTo(2 * x + 0.5, 12);
      expect(s.derivativeAt(x)).toBeCloseTo(2, 10);
    }
  });

  it('never overshoots monotone data', () => {
    // A hard case for a natural cubic spline: a step-like rise.
    const xs = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
    const ys = [0, 0.01, 0.02, 0.03, 0.9, 0.93, 0.95, 0.96, 0.97, 0.99, 1];
    const s = new MonotoneCubicSpline(xs, ys);
    let prev = -Infinity;
    for (const x of linspace(0, 1, 2001)) {
      const y = s.at(x);
      expect(y).toBeGreaterThanOrEqual(-1e-12);
      expect(y).toBeLessThanOrEqual(1 + 1e-12);
      expect(y).toBeGreaterThanOrEqual(prev - 1e-12);
      prev = y;
    }
  });

  it('keeps the derivative non-negative for monotone data', () => {
    const xs = linspace(0, 1, 21);
    const ys = xs.map((x) => Math.sqrt(x));
    const s = new MonotoneCubicSpline(xs, ys);
    for (const x of linspace(0, 1, 501)) {
      expect(s.derivativeAt(x)).toBeGreaterThanOrEqual(-1e-9);
    }
  });

  it('zeroes the slope at a local extremum so the curve cannot ring', () => {
    const xs = [0, 1, 2, 3];
    const ys = [0, 1, 1, 2];
    const slopes = computePchipSlopes(xs, ys);
    // Secants around index 1 and 2 are 1 then 0, so both interior slopes clamp.
    expect(slopes[1]).toBe(0);
    expect(slopes[2]).toBe(0);
  });

  describe('exact analytic integral', () => {
    it('integrates a constant exactly', () => {
      const xs = linspace(0, 1, 9);
      const s = new MonotoneCubicSpline(xs, xs.map(() => 3));
      expect(s.integralTo(1)).toBeCloseTo(3, 12);
      expect(s.integral(0.25, 0.75)).toBeCloseTo(1.5, 12);
    });

    it('integrates a linear ramp exactly', () => {
      // integral of x over [0,1] = 0.5
      const xs = linspace(0, 1, 11);
      const s = new MonotoneCubicSpline(xs, xs);
      expect(s.integralTo(1)).toBeCloseTo(0.5, 12);
      expect(s.integralTo(0.5)).toBeCloseTo(0.125, 12);
      expect(s.integral(0.2, 0.8)).toBeCloseTo(0.3, 12);
    });

    it('matches adaptive quadrature on a curved profile', () => {
      const xs = linspace(0, 1, 41);
      const f = (x: number): number => x ** 1.6;
      const s = new MonotoneCubicSpline(xs, xs.map(f));
      for (const upper of [0.1, 0.37, 0.5, 0.83, 1]) {
        const numeric = adaptiveSimpson((x) => s.at(x), 0, upper, 1e-12);
        expect(s.integralTo(upper)).toBeCloseTo(numeric, 10);
      }
    });

    it('is additive across sub-intervals', () => {
      const xs = linspace(0, 1, 17);
      const s = new MonotoneCubicSpline(xs, xs.map((x) => x * x));
      const whole = s.integral(0, 1);
      const parts = s.integral(0, 0.3) + s.integral(0.3, 0.61) + s.integral(0.61, 1);
      expect(parts).toBeCloseTo(whole, 12);
    });

    it('extends linearly past the right edge, matching the held value', () => {
      const xs = linspace(0, 1, 5);
      const s = new MonotoneCubicSpline(xs, xs);
      expect(s.at(1.5)).toBeCloseTo(1, 12);
      expect(s.integralTo(1.5)).toBeCloseTo(0.5 + 0.5 * 1, 12);
    });
  });

  it('rejects malformed input', () => {
    expect(() => new MonotoneCubicSpline([0, 1], [0])).toThrow(/equal length/);
    expect(() => new MonotoneCubicSpline([0], [0])).toThrow(/at least 2/);
    expect(() => new MonotoneCubicSpline([0, 0], [0, 1])).toThrow(/strictly increasing/);
    expect(() => new MonotoneCubicSpline([0, 1], [0, Number.NaN])).toThrow(/non-finite/);
  });

  it('handles the two-point degenerate case as a straight line', () => {
    const s = new MonotoneCubicSpline([0, 2], [1, 5]);
    expect(s.at(1)).toBeCloseTo(3, 12);
    expect(s.derivativeAt(1)).toBeCloseTo(2, 12);
    expect(s.integralTo(2)).toBeCloseTo(6, 12);
  });

  it('resamples onto a target grid', () => {
    const out = resample([0, 0.5, 1], [0, 0.5, 1], [0, 0.25, 1]);
    expect(out).toHaveLength(3);
    expect(out[0]).toBeCloseTo(0, 12);
    expect(out[2]).toBeCloseTo(1, 12);
  });
});
