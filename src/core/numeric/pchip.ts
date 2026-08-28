/**
 * Monotone piecewise-cubic Hermite interpolation (PCHIP, Fritsch-Carlson).
 *
 * Chosen over natural cubic splines because PCHIP cannot overshoot: given
 * monotonically increasing samples it produces a monotonically increasing
 * curve, so a reference speed curve can never develop a negative-acceleration
 * artifact between samples.
 *
 * The spline also exposes an EXACT closed-form antiderivative. Each segment is
 * a cubic, so its integral is analytic - the trajectory integrator never needs
 * a step size and therefore never accumulates step-size error.
 */

const sign = (x: number): number => (x > 0 ? 1 : x < 0 ? -1 : 0);

export class MonotoneCubicSpline {
  readonly xs: readonly number[];
  readonly ys: readonly number[];
  /** Hermite slope at each knot. */
  readonly ms: readonly number[];
  /** Cumulative integral from xs[0] to xs[i]. */
  private readonly cum: readonly number[];

  constructor(xs: readonly number[], ys: readonly number[]) {
    if (xs.length !== ys.length) {
      throw new Error('MonotoneCubicSpline: xs and ys must have equal length');
    }
    if (xs.length < 2) {
      throw new Error('MonotoneCubicSpline: need at least 2 samples');
    }
    for (let i = 1; i < xs.length; i += 1) {
      if (!(xs[i] > xs[i - 1])) {
        throw new Error(`MonotoneCubicSpline: xs must be strictly increasing at index ${i}`);
      }
    }
    for (let i = 0; i < xs.length; i += 1) {
      if (!Number.isFinite(xs[i]) || !Number.isFinite(ys[i])) {
        throw new Error(`MonotoneCubicSpline: non-finite sample at index ${i}`);
      }
    }

    this.xs = xs.slice();
    this.ys = ys.slice();
    this.ms = computePchipSlopes(this.xs, this.ys);
    this.cum = computeCumulativeIntegral(this.xs, this.ys, this.ms);
  }

  get domain(): [number, number] {
    return [this.xs[0], this.xs[this.xs.length - 1]];
  }

  /**
   * Index of the segment containing `x`, clamped into range.
   * Binary search: O(log n) per lookup, so per-frame evaluation stays cheap.
   */
  private segmentIndex(x: number): number {
    const n = this.xs.length;
    if (x <= this.xs[0]) return 0;
    if (x >= this.xs[n - 1]) return n - 2;
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.xs[mid] <= x) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  /** Interpolated value. Outside the domain the end values are held flat. */
  at(x: number): number {
    const n = this.xs.length;
    if (x <= this.xs[0]) return this.ys[0];
    if (x >= this.xs[n - 1]) return this.ys[n - 1];
    const k = this.segmentIndex(x);
    const h = this.xs[k + 1] - this.xs[k];
    const s = (x - this.xs[k]) / h;
    const s2 = s * s;
    const s3 = s2 * s;
    const h00 = 2 * s3 - 3 * s2 + 1;
    const h10 = s3 - 2 * s2 + s;
    const h01 = -2 * s3 + 3 * s2;
    const h11 = s3 - s2;
    return h00 * this.ys[k] + h10 * h * this.ms[k] + h01 * this.ys[k + 1] + h11 * h * this.ms[k + 1];
  }

  /** First derivative. Outside the domain the end slopes are held. */
  derivativeAt(x: number): number {
    const n = this.xs.length;
    const k = this.segmentIndex(x);
    if (x <= this.xs[0]) return this.ms[0];
    if (x >= this.xs[n - 1]) return this.ms[n - 1];
    const h = this.xs[k + 1] - this.xs[k];
    const s = (x - this.xs[k]) / h;
    const s2 = s * s;
    const d00 = 6 * s2 - 6 * s;
    const d10 = 3 * s2 - 4 * s + 1;
    const d01 = -6 * s2 + 6 * s;
    const d11 = 3 * s2 - 2 * s;
    return (
      (d00 * this.ys[k]) / h +
      d10 * this.ms[k] +
      (d01 * this.ys[k + 1]) / h +
      d11 * this.ms[k + 1]
    );
  }

  /**
   * Exact definite integral from the start of the domain to `x`.
   *
   * Beyond the right edge the value is held constant, so the integral continues
   * linearly - this matches `at()` holding the end value flat.
   */
  integralTo(x: number): number {
    const n = this.xs.length;
    const x0 = this.xs[0];
    const xn = this.xs[n - 1];
    if (x <= x0) return (x - x0) * this.ys[0];
    if (x >= xn) return this.cum[n - 1] + (x - xn) * this.ys[n - 1];
    const k = this.segmentIndex(x);
    const h = this.xs[k + 1] - this.xs[k];
    const s = (x - this.xs[k]) / h;
    return this.cum[k] + h * hermitePartialIntegral(s, this.ys[k], this.ms[k], this.ys[k + 1], this.ms[k + 1], h);
  }

  /** Exact definite integral over [a, b]. */
  integral(a: number, b: number): number {
    return this.integralTo(b) - this.integralTo(a);
  }
}

/**
 * Antiderivative of one Hermite segment, evaluated at local coordinate `s`,
 * divided by the segment width (the caller multiplies by `h`).
 */
function hermitePartialIntegral(
  s: number,
  y0: number,
  m0: number,
  y1: number,
  m1: number,
  h: number,
): number {
  const s2 = s * s;
  const s3 = s2 * s;
  const s4 = s3 * s;
  const i00 = s4 / 2 - s3 + s;
  const i10 = s4 / 4 - (2 * s3) / 3 + s2 / 2;
  const i01 = -s4 / 2 + s3;
  const i11 = s4 / 4 - s3 / 3;
  return i00 * y0 + i10 * h * m0 + i01 * y1 + i11 * h * m1;
}

function computeCumulativeIntegral(
  xs: readonly number[],
  ys: readonly number[],
  ms: readonly number[],
): number[] {
  const n = xs.length;
  const cum = new Array<number>(n).fill(0);
  for (let k = 0; k < n - 1; k += 1) {
    const h = xs[k + 1] - xs[k];
    cum[k + 1] = cum[k] + h * hermitePartialIntegral(1, ys[k], ms[k], ys[k + 1], ms[k + 1], h);
  }
  return cum;
}

/**
 * Fritsch-Carlson / SciPy `PchipInterpolator` slopes.
 *
 * Interior knots use the weighted harmonic mean of the neighbouring secants,
 * which is zero whenever the secants disagree in sign - that is what kills
 * overshoot. Endpoints use the standard shape-preserving one-sided formula.
 */
export function computePchipSlopes(xs: readonly number[], ys: readonly number[]): number[] {
  const n = xs.length;
  if (n === 2) {
    const d = (ys[1] - ys[0]) / (xs[1] - xs[0]);
    return [d, d];
  }

  const h: number[] = new Array(n - 1);
  const delta: number[] = new Array(n - 1);
  for (let i = 0; i < n - 1; i += 1) {
    h[i] = xs[i + 1] - xs[i];
    delta[i] = (ys[i + 1] - ys[i]) / h[i];
  }

  const m = new Array<number>(n).fill(0);
  for (let i = 1; i < n - 1; i += 1) {
    if (delta[i - 1] * delta[i] <= 0) {
      m[i] = 0;
    } else {
      const w1 = 2 * h[i] + h[i - 1];
      const w2 = h[i] + 2 * h[i - 1];
      m[i] = (w1 + w2) / (w1 / delta[i - 1] + w2 / delta[i]);
    }
  }
  m[0] = pchipEdgeSlope(h[0], h[1], delta[0], delta[1]);
  m[n - 1] = pchipEdgeSlope(h[n - 2], h[n - 3], delta[n - 2], delta[n - 3]);
  return m;
}

/** SciPy's `_edge_case`: three-point one-sided estimate, clipped for shape. */
function pchipEdgeSlope(h0: number, h1: number, d0: number, d1: number): number {
  let d = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
  if (sign(d) !== sign(d0)) {
    d = 0;
  } else if (sign(d0) !== sign(d1) && Math.abs(d) > Math.abs(3 * d0)) {
    d = 3 * d0;
  }
  return d;
}

/** Convenience: build a spline and evaluate it on a target grid. */
export function resample(
  xs: readonly number[],
  ys: readonly number[],
  targetXs: readonly number[],
): number[] {
  const spline = new MonotoneCubicSpline(xs, ys);
  return targetXs.map((x) => spline.at(x));
}
