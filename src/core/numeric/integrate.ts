/**
 * Generic numerical integration.
 *
 * The production trajectory integrator uses the EXACT analytic antiderivative of
 * the PCHIP spline (see `pchip.ts`), so these routines exist for two purposes:
 *   1. integrating arbitrary closed-form velocity models in the data pipeline,
 *   2. independently cross-checking the analytic integrator in the test suite.
 */

/**
 * Composite Simpson's rule over [a, b] with `intervals` sub-intervals
 * (rounded up to the next even number). Exact for polynomials up to cubic.
 */
export function simpson(f: (x: number) => number, a: number, b: number, intervals: number): number {
  if (b === a) return 0;
  const n = intervals % 2 === 0 ? intervals : intervals + 1;
  const h = (b - a) / n;
  let sum = f(a) + f(b);
  for (let i = 1; i < n; i += 1) {
    sum += f(a + i * h) * (i % 2 === 0 ? 2 : 4);
  }
  return (sum * h) / 3;
}

/**
 * Cumulative Simpson integral sampled on a uniform grid of `n + 1` nodes.
 * Returns `n + 1` values; entry `i` is the integral from `a` to the i-th node.
 *
 * Odd nodes use a half-step Simpson panel (Simpson 3/8-free variant) so that
 * every node - not only the even ones - carries a third-order accurate value.
 */
export function cumulativeSimpson(
  f: (x: number) => number,
  a: number,
  b: number,
  n: number,
): { xs: number[]; integral: number[] } {
  if (n < 2) throw new Error('cumulativeSimpson: need at least 2 intervals');
  const h = (b - a) / n;
  const xs = new Array<number>(n + 1);
  const fs = new Array<number>(n + 1);
  for (let i = 0; i <= n; i += 1) {
    xs[i] = a + i * h;
    fs[i] = f(xs[i]);
  }
  const integral = new Array<number>(n + 1).fill(0);
  for (let i = 1; i <= n; i += 1) {
    // Simpson panel over [x_{i-1}, x_i] using the midpoint sample.
    const mid = f(xs[i - 1] + h / 2);
    integral[i] = integral[i - 1] + (h / 6) * (fs[i - 1] + 4 * mid + fs[i]);
  }
  return { xs, integral };
}

/** Adaptive Simpson quadrature. Used where the integrand is stiff near a bound. */
export function adaptiveSimpson(
  f: (x: number) => number,
  a: number,
  b: number,
  tolerance = 1e-10,
  maxDepth = 50,
): number {
  const simpsonPanel = (lo: number, hi: number, flo: number, fmid: number, fhi: number): number =>
    ((hi - lo) / 6) * (flo + 4 * fmid + fhi);

  const recurse = (
    lo: number,
    hi: number,
    flo: number,
    fmid: number,
    fhi: number,
    whole: number,
    tol: number,
    depth: number,
  ): number => {
    const mid = (lo + hi) / 2;
    const lmid = (lo + mid) / 2;
    const rmid = (mid + hi) / 2;
    const flmid = f(lmid);
    const frmid = f(rmid);
    const left = simpsonPanel(lo, mid, flo, flmid, fmid);
    const right = simpsonPanel(mid, hi, fmid, frmid, fhi);
    const delta = left + right - whole;
    if (depth <= 0 || Math.abs(delta) <= 15 * tol) {
      return left + right + delta / 15;
    }
    return (
      recurse(lo, mid, flo, flmid, fmid, left, tol / 2, depth - 1) +
      recurse(mid, hi, fmid, frmid, fhi, right, tol / 2, depth - 1)
    );
  };

  const fa = f(a);
  const fb = f(b);
  const fm = f((a + b) / 2);
  const whole = simpsonPanel(a, b, fa, fm, fb);
  return recurse(a, b, fa, fm, fb, whole, tolerance, maxDepth);
}
