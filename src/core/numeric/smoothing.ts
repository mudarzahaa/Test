/**
 * Smoothing used to remove individual gearshift dips from a median curve.
 *
 * A gearshift shows up as a short flat spot in speed (an acceleration notch).
 * Two stages remove it without flattening the broader, physically real decay of
 * acceleration with speed:
 *   1. the pointwise median across runs, which already suppresses shifts that
 *      occur at different speeds in different cars, then
 *   2. a Savitzky-Golay filter, which fits a local polynomial and therefore
 *      preserves curvature and the overall trend far better than a moving
 *      average of the same width.
 */

/**
 * Savitzky-Golay smoothing on a uniformly spaced sequence.
 *
 * @param ys          input samples (uniform spacing assumed)
 * @param windowSize  odd window width in samples
 * @param polyOrder   local polynomial order (must be < windowSize)
 */
export function savitzkyGolay(ys: readonly number[], windowSize = 9, polyOrder = 3): number[] {
  const n = ys.length;
  if (n === 0) return [];
  let w = Math.min(windowSize, n % 2 === 0 ? n - 1 : n);
  if (w % 2 === 0) w -= 1;
  if (w < 3 || polyOrder >= w) return ys.slice();

  const half = (w - 1) / 2;
  const out = new Array<number>(n);
  for (let i = 0; i < n; i += 1) {
    // Clamp the window at the sequence edges so endpoints are still filtered.
    const start = Math.min(Math.max(i - half, 0), n - w);
    const local: number[] = [];
    const xs: number[] = [];
    for (let k = 0; k < w; k += 1) {
      local.push(ys[start + k]);
      xs.push(start + k - i);
    }
    const coeffs = polyFit(xs, local, polyOrder);
    // The fitted value at the sample itself is simply the constant term.
    out[i] = coeffs[0];
  }
  return out;
}

/**
 * Least-squares polynomial fit via normal equations with Gaussian elimination.
 * Returns coefficients [c0, c1, ... cOrder] for c0 + c1*x + c2*x^2 + ...
 */
export function polyFit(
  xs: readonly number[],
  ys: readonly number[],
  order: number,
  weights?: readonly number[],
): number[] {
  const m = order + 1;
  const a: number[][] = Array.from({ length: m }, () => new Array<number>(m + 1).fill(0));
  const powerCache: number[][] = xs.map((x) => {
    const row = new Array<number>(2 * order + 1);
    row[0] = 1;
    for (let k = 1; k <= 2 * order; k += 1) row[k] = row[k - 1] * x;
    return row;
  });

  for (let i = 0; i < m; i += 1) {
    for (let j = 0; j < m; j += 1) {
      let sum = 0;
      for (let s = 0; s < xs.length; s += 1) {
        sum += (weights ? weights[s] : 1) * powerCache[s][i + j];
      }
      a[i][j] = sum;
    }
    let rhs = 0;
    for (let s = 0; s < xs.length; s += 1) {
      rhs += (weights ? weights[s] : 1) * ys[s] * powerCache[s][i];
    }
    a[i][m] = rhs;
  }
  return solveGaussian(a, m);
}

/** Gaussian elimination with partial pivoting on an augmented matrix. */
function solveGaussian(a: number[][], m: number): number[] {
  for (let col = 0; col < m; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < m; row += 1) {
      if (Math.abs(a[row][col]) > Math.abs(a[pivot][col])) pivot = row;
    }
    if (Math.abs(a[pivot][col]) < 1e-14) continue;
    if (pivot !== col) {
      const tmp = a[pivot];
      a[pivot] = a[col];
      a[col] = tmp;
    }
    for (let row = col + 1; row < m; row += 1) {
      const factor = a[row][col] / a[col][col];
      if (factor === 0) continue;
      for (let k = col; k <= m; k += 1) a[row][k] -= factor * a[col][k];
    }
  }
  const out = new Array<number>(m).fill(0);
  for (let row = m - 1; row >= 0; row -= 1) {
    let sum = a[row][m];
    for (let k = row + 1; k < m; k += 1) sum -= a[row][k] * out[k];
    out[row] = Math.abs(a[row][row]) < 1e-14 ? 0 : sum / a[row][row];
  }
  return out;
}

/** Straight-line least squares fit. Returns slope and intercept of y = a*x + b. */
export function linearFit(
  xs: readonly number[],
  ys: readonly number[],
): { slope: number; intercept: number } {
  const n = xs.length;
  if (n < 2) throw new Error('linearFit: need at least 2 points');
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i += 1) {
    sx += xs[i];
    sy += ys[i];
    sxx += xs[i] * xs[i];
    sxy += xs[i] * ys[i];
  }
  const denom = n * sxx - sx * sx;
  if (Math.abs(denom) < 1e-14) {
    return { slope: 0, intercept: sy / n };
  }
  const slope = (n * sxy - sx * sy) / denom;
  return { slope, intercept: (sy - slope * sx) / n };
}

/** Pointwise median across equal-length series. Returns [] for no input. */
export function pointwiseMedian(series: readonly (readonly number[])[]): number[] {
  if (series.length === 0) return [];
  const length = series[0].length;
  for (const s of series) {
    if (s.length !== length) throw new Error('pointwiseMedian: series must be equal length');
  }
  const out = new Array<number>(length);
  const column = new Array<number>(series.length);
  for (let i = 0; i < length; i += 1) {
    for (let k = 0; k < series.length; k += 1) column[k] = series[k][i];
    out[i] = median(column);
  }
  return out;
}

/** Median of a numeric array. Does not mutate the input. */
export function median(values: readonly number[]): number {
  if (values.length === 0) return Number.NaN;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
