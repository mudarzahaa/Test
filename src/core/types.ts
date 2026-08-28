/** Speed units the user can work in. Everything internal is metres per second. */
export type SpeedUnit = 'kmh' | 'mph';

/** The two standard, pre-curated acceleration windows. */
export type StandardMode = 'kmh-100-200' | 'mph-60-130';

/** All selectable test modes, including the user-defined window. */
export type TestMode = StandardMode | 'custom';

/** A speed window expressed in metres per second. */
export interface SpeedWindowMs {
  /** Starting speed, m/s. Both cars begin here, together. */
  readonly v0: number;
  /** Ending speed, m/s. Defines the end of each car's entered interval. */
  readonly v1: number;
}

/** A speed window as the user entered it, before conversion. */
export interface SpeedWindowInput {
  readonly startSpeed: number;
  readonly endSpeed: number;
  readonly unit: SpeedUnit;
}

/** Identifies which of the exactly-two cars a value belongs to. */
export type CarId = 'A' | 'B';

/** A validated car ready for the physics engine. */
export interface CarSpec {
  readonly id: CarId;
  readonly name: string;
  /** Display colour, `#rrggbb`. */
  readonly color: string;
  /** Entered acceleration-test time for the selected window, seconds. */
  readonly testTimeSeconds: number;
}
