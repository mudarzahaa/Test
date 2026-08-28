/**
 * Dark motorsport-telemetry theme.
 *
 * Near-black grounds, high-contrast white numerics, restrained amber/red
 * accents. Every foreground pairing below meets WCAG AA (4.5:1) against the
 * surface it is used on; `textDim` is reserved for large or non-essential text
 * where AA large (3:1) applies.
 */
import { Platform } from 'react-native';

export const colors = {
  /** Page ground. */
  background: '#0A0B0D',
  /** Raised panels and cards. */
  surface: '#141619',
  /** Controls and inputs sitting on a surface. */
  surfaceRaised: '#1D2025',
  /** Pressed / selected control ground. */
  surfaceActive: '#272B31',

  border: '#2A2E35',
  borderStrong: '#3A404A',

  /** Primary telemetry numerics. 19.6:1 on background. */
  text: '#F5F7FA',
  /** Labels and secondary copy. 8.4:1 on background. */
  textMuted: '#A7AFBC',
  /** Non-essential annotations only. 4.6:1 on background. */
  textDim: '#727B88',

  /** Restrained accents. */
  accent: '#FF4D3D',
  accentDim: '#7A241C',
  amber: '#FFB020',
  amberDim: '#6B4A0D',

  success: '#3ECF8E',
  warning: '#FFB020',
  danger: '#FF4D3D',

  /** Race-view world colours. */
  road: '#15181C',
  roadEdge: '#2A2E35',
  laneMark: '#4A515C',
  grid: '#1E2228',
  timingLine: '#FFB020',
} as const;

/** Default car colours: distinguishable in the common colour-vision deficiencies. */
export const CAR_COLORS = [
  '#FF4D3D',
  '#3DA9FF',
  '#FFB020',
  '#3ECF8E',
  '#C77DFF',
  '#F5F7FA',
  '#FF7AC8',
  '#5BE0D8',
] as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const radius = {
  sm: 6,
  md: 10,
  lg: 14,
  pill: 999,
} as const;

/**
 * Crisp numeric typography. A tabular/monospaced face keeps telemetry digits
 * from jittering horizontally as values change.
 */
export const fonts = {
  mono: Platform.select({
    ios: 'Menlo',
    android: 'monospace',
    default: 'monospace',
  }) as string,
  body: Platform.select({
    ios: 'System',
    android: 'sans-serif',
    default: 'System',
  }) as string,
} as const;

export const type = {
  /** Large telemetry readout. */
  readout: { fontFamily: fonts.mono, fontSize: 30, letterSpacing: -0.5 },
  readoutSmall: { fontFamily: fonts.mono, fontSize: 20, letterSpacing: -0.3 },
  value: { fontFamily: fonts.mono, fontSize: 16 },
  /** Section and field labels. */
  label: { fontFamily: fonts.body, fontSize: 11, letterSpacing: 1.1, fontWeight: '600' as const },
  title: { fontFamily: fonts.body, fontSize: 20, fontWeight: '700' as const },
  body: { fontFamily: fonts.body, fontSize: 14 },
  caption: { fontFamily: fonts.body, fontSize: 12 },
  micro: { fontFamily: fonts.body, fontSize: 10, letterSpacing: 0.6 },
} as const;

/** Minimum touch target, per both platforms' accessibility guidance. */
export const MIN_TOUCH_TARGET = 44;
