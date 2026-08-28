/**
 * Monotonicity enforcement.
 *
 * A median of several digitized runs can still contain tiny decreasing steps
 * where the source graphs disagreed, and a car's speed never decreases during
 * an acceleration pull. `isotonicIncreasing` is the least-squares-optimal way
 * to remove those violations: it changes the data as little as possible, unlike
 * a running maximum which drags the whole tail upwards after one bad sample.
 */

/**
 * Pool-Adjacent-Violators Algorithm (PAVA).
 *
 * Returns the non-decreasing sequence closest to `ys` in the least-squares
 * sense. O(n).
 */
export function isotonicIncreasing(ys: readonly number[], weights?: readonly number[]): number[] {
  const n = ys.length;
  if (n === 0) return [];
  const values: number[] = new Array(n);
  const w: number[] = new Array(n);
  const count: number[] = new Array(n);
  let top = -1;

  for (let i = 0; i < n; i += 1) {
    top += 1;
    values[top] = ys[i];
    w[top] = weights ? weights[i] : 1;
    count[top] = 1;
    // Pool with the previous block while the sequence would decrease.
    while (top > 0 && values[top - 1] > values[top]) {
      const totalW = w[top - 1] + w[top];
      values[top - 1] = (w[top - 1] * values[top - 1] + w[top] * values[top]) / totalW;
      w[top - 1] = totalW;
      count[top - 1] += count[top];
      top -= 1;
    }
  }

  const out = new Array<number>(n);
  let idx = 0;
  for (let block = 0; block <= top; block += 1) {
    for (let k = 0; k < count[block]; k += 1) {
      out[idx] = values[block];
      idx += 1;
    }
  }
  return out;
}

/**
 * Force a sequence to be STRICTLY increasing.
 *
 * PAVA can leave equal neighbours (a flat pool). A flat section means zero
 * acceleration, which breaks the strictly-increasing precondition of the
 * interpolator, so a minimal epsilon ramp is applied to flat runs.
 */
export function enforceStrictlyIncreasing(ys: readonly number[], epsilon = 1e-9): number[] {
  const out = ys.slice();
  for (let i = 1; i < out.length; i += 1) {
    if (out[i] <= out[i - 1]) {
      out[i] = out[i - 1] + epsilon;
    }
  }
  return out;
}

/** True when every step is non-decreasing. */
export function isNonDecreasing(ys: readonly number[], tolerance = 0): boolean {
  for (let i = 1; i < ys.length; i += 1) {
    if (ys[i] < ys[i - 1] - tolerance) return false;
  }
  return true;
}

/** True when every step strictly increases. */
export function isStrictlyIncreasing(ys: readonly number[]): boolean {
  for (let i = 1; i < ys.length; i += 1) {
    if (!(ys[i] > ys[i - 1])) return false;
  }
  return true;
}

/**
 * Rescale a monotone sequence so it starts at 0 and ends at 1.
 *
 * Applied last in the curve pipeline: smoothing and isotonic regression can
 * nudge the endpoints, but a normalized speed-progress curve must satisfy
 * p(0) = 0 and p(1) = 1 exactly.
 */
export function pinEndpoints(ys: readonly number[]): number[] {
  const n = ys.length;
  if (n < 2) throw new Error('pinEndpoints: need at least 2 samples');
  const first = ys[0];
  const last = ys[n - 1];
  const span = last - first;
  if (!(span > 0)) {
    // Degenerate input: fall back to a linear ramp rather than dividing by zero.
    return Array.from({ length: n }, (_, i) => i / (n - 1));
  }
  const out = ys.map((y) => (y - first) / span);
  out[0] = 0;
  out[n - 1] = 1;
  return out;
}
