/**
 * RaceGap — "Night Strip" theme.
 *
 * Retro-cyberpunk drag-strip telemetry: a near-black indigo ground, carbon
 * panels, electric cyan + hot magenta light sources, amber timing marks and a
 * racing-red danger signal. Display and label type is Chakra Petch (a squared
 * 1980s-futurist sans); every numeric, readout and input is JetBrains Mono so
 * digits never jitter.
 *
 * Both font families are loaded in App.tsx via expo-font before any screen
 * renders. On web the family strings carry a fallback stack so the UI stays
 * legible even if a font asset fails to decode.
 *
 * Contrast (WCAG 2.x, against colors.background #06070C unless noted):
 *   text 18.6:1 · textMuted 9.8:1 · textDim 6.4:1 · accent 13.0:1
 *   magenta 7.4:1 · amber 11.5:1 · danger 7.0:1 · success 13.6:1
 * On colors.surfaceRaised (#131927): text 16.3:1 · textMuted 8.6:1 ·
 *   textDim 5.6:1 · accent 11.3:1. All body copy clears AA (4.5:1).
 */
import { Platform, type TextStyle, type ViewStyle } from 'react-native';

export const colors = {
  /** Page ground — near-black indigo. */
  background: '#06070C',
  /** Deepest well, used for fades and vignettes. */
  backgroundDeep: '#04050A',
  /** Raised panels and cards (carbon). */
  surface: '#0C1019',
  /** Controls and inputs sitting on a surface. */
  surfaceRaised: '#131927',
  /** Pressed / selected control ground. */
  surfaceActive: '#1B2338',
  /** Staging panel body. */
  panel: '#0A0E18',

  border: '#222B40',
  borderStrong: '#36435F',
  /** Faint highlight for glass edges. */
  borderSoft: 'rgba(170,185,220,0.10)',

  /** Primary copy. 18.6:1 on background. */
  text: '#F3F6FF',
  /** Labels and secondary copy. 9.8:1 on background. */
  textMuted: '#AAB5D1',
  /** Non-essential annotations. 6.4:1 on background. */
  textDim: '#8591B0',

  /** Electric cyan — primary neon accent. */
  accent: '#2FE3FF',
  accentDim: '#0F4C5E',
  /** Hot magenta — secondary neon accent. */
  magenta: '#FF5AD9',
  magentaDim: '#6B1F5E',
  /** Amber — timing marks and cautions. */
  amber: '#FFB627',
  amberDim: '#6E4A0C',
  /** Racing red. */
  red: '#FF4D5E',
  redDim: '#5E1A22',

  cyan: '#2FE3FF',
  cyanDeep: '#0B8FB0',

  success: '#3EF0A8',
  successDim: '#14543C',
  warning: '#FFB627',
  danger: '#FF6478',
  dangerDim: '#5C1D2A',

  /** Translucent washes for chips, selections and callouts. */
  accentWash: 'rgba(47,227,255,0.10)',
  magentaWash: 'rgba(255,90,217,0.10)',
  amberWash: 'rgba(255,182,39,0.09)',
  dangerWash: 'rgba(255,100,120,0.10)',
  successWash: 'rgba(62,240,168,0.10)',

  /** Race-view world colours. */
  road: '#0A0E18',
  roadEdge: '#2A3650',
  laneMark: '#5B688C',
  grid: '#141D33',
  timingLine: '#FFB627',
} as const;

/** Default car colours: distinguishable in common colour-vision deficiencies. */
export const CAR_COLORS = [
  '#FF4D5E',
  '#36A8FF',
  '#FFB627',
  '#3EE08F',
  '#B07CFF',
  '#F3F6FF',
  '#FF6AD5',
  '#38E8D8',
] as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

export const radius = {
  sm: 6,
  md: 10,
  lg: 14,
  xl: 20,
  xxl: 26,
  pill: 999,
} as const;

/** Layout breakpoints shared by the screens. */
export const breakpoints = {
  /** Two-column Setup layout (form + staging lane). */
  wide: 900,
  /** Compact phone tuning. */
  compact: 420,
} as const;

const pickFont = (native: string, webStack: string): string =>
  Platform.select({ web: webStack, default: native }) as string;

const SANS_FALLBACK = '"Chakra Petch", "Segoe UI", system-ui, sans-serif';
const MONO_FALLBACK =
  '"JetBrains Mono", ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace';

/**
 * Loaded font families (see App.tsx). Each weight is its own family — never
 * pair these with `fontWeight`, which can break custom-font resolution on
 * Android.
 */
export const fonts = {
  /** Chakra Petch 700 — hero headlines, wordmark, button labels. */
  display: pickFont('ChakraPetch_700Bold', `"ChakraPetch_700Bold", ${SANS_FALLBACK}`),
  /** Chakra Petch 600 — section titles, labels, chips. */
  heading: pickFont('ChakraPetch_600SemiBold', `"ChakraPetch_600SemiBold", ${SANS_FALLBACK}`),
  /** Chakra Petch 500 — upright UI text, input names. */
  medium: pickFont('ChakraPetch_500Medium', `"ChakraPetch_500Medium", ${SANS_FALLBACK}`),
  /** Chakra Petch 400 — running body copy. */
  body: pickFont('ChakraPetch_400Regular', `"ChakraPetch_400Regular", ${SANS_FALLBACK}`),
  /** JetBrains Mono 500 — telemetry values and inputs. */
  mono: pickFont('JetBrainsMono_500Medium', `"JetBrainsMono_500Medium", ${MONO_FALLBACK}`),
  /** JetBrains Mono 700 — big readouts and time fields. */
  monoBold: pickFont('JetBrainsMono_700Bold', `"JetBrainsMono_700Bold", ${MONO_FALLBACK}`),
} as const;

/** Tabular figures keep changing digits from shifting horizontally. */
const TABULAR: TextStyle['fontVariant'] = ['tabular-nums'];

export const type = {
  /** Hero display headline (Chakra Petch 700). */
  display: {
    fontFamily: fonts.display,
    fontSize: 46,
    lineHeight: 50,
    letterSpacing: -0.8,
  },
  /** Large telemetry readout. */
  readout: {
    fontFamily: fonts.monoBold,
    fontSize: 32,
    lineHeight: 38,
    letterSpacing: -0.9,
    fontVariant: TABULAR,
  },
  readoutSmall: {
    fontFamily: fonts.monoBold,
    fontSize: 21,
    lineHeight: 27,
    letterSpacing: -0.4,
    fontVariant: TABULAR,
  },
  value: {
    fontFamily: fonts.mono,
    fontSize: 16,
    lineHeight: 22,
    fontVariant: TABULAR,
  },
  /** Section and field labels. */
  label: {
    fontFamily: fonts.heading,
    fontSize: 11,
    lineHeight: 15,
    letterSpacing: 1.6,
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: 0.2,
  },
  body: {
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 21,
  },
  caption: {
    fontFamily: fonts.body,
    fontSize: 12.5,
    lineHeight: 17,
  },
  micro: {
    fontFamily: fonts.heading,
    fontSize: 10.5,
    lineHeight: 14,
    letterSpacing: 1.1,
  },
  /** Form inputs (JetBrains Mono). */
  input: {
    fontFamily: fonts.mono,
    fontSize: 15,
    lineHeight: 20,
  },
} as const;

/**
 * Gradient stops for expo-linear-gradient. Every dark-text pairing on
 * `primary` clears AAA (7.4:1 at the magenta end, 13.7:1 at cyan).
 */
export const gradients = {
  primary: ['#3BE8FF', '#5AB8FF', '#FF5AD9'] as const,
  cyan: ['#7DF3FF', '#1FB8FF'] as const,
  magenta: ['#FF7BE3', '#D946EF'] as const,
  amber: ['#FFD166', '#FF9E2C'] as const,
  panel: ['#111828', '#0A0E18'] as const,
  card: ['rgba(255,255,255,0.055)', 'rgba(255,255,255,0.012)'] as const,
  sheen: ['rgba(255,255,255,0.14)', 'rgba(255,255,255,0.02)', 'rgba(255,255,255,0)'] as const,
  panelBorder: ['rgba(47,227,255,0.60)', 'rgba(122,139,255,0.22)', 'rgba(255,90,217,0.55)'] as const,
} as const;

function neonGlow(color: string, rgb: string, radiusPx: number, y: number, opacity: number): ViewStyle {
  return Platform.select({
    web: { boxShadow: `0px ${y}px ${radiusPx * 2}px rgba(${rgb}, ${opacity})` },
    default: {
      shadowColor: color,
      shadowOpacity: Math.min(opacity * 1.6, 1),
      shadowRadius: radiusPx,
      shadowOffset: { width: 0, height: y },
      elevation: 8,
    },
  }) as ViewStyle;
}

/** Soft neon halos. Web uses box-shadow; native uses shadow* + elevation. */
export const glow = {
  primary: Platform.select({
    web: {
      boxShadow: '0px 12px 34px rgba(47, 227, 255, 0.30), 0px 6px 28px rgba(255, 90, 217, 0.24)',
    },
    default: {
      shadowColor: '#3BE8FF',
      shadowOpacity: 0.5,
      shadowRadius: 18,
      shadowOffset: { width: 0, height: 8 },
      elevation: 10,
    },
  }) as ViewStyle,
  cyan: neonGlow('#2FE3FF', '47, 227, 255', 16, 0, 0.34),
  magenta: neonGlow('#FF5AD9', '255, 90, 217', 16, 0, 0.32),
  amber: neonGlow('#FFB627', '255, 182, 39', 14, 0, 0.28),
  card: Platform.select({
    web: { boxShadow: '0px 24px 64px rgba(2, 3, 8, 0.55)' },
    default: {
      shadowColor: '#000000',
      shadowOpacity: 0.5,
      shadowRadius: 24,
      shadowOffset: { width: 0, height: 16 },
      elevation: 12,
    },
  }) as ViewStyle,
  soft: Platform.select({
    web: { boxShadow: '0px 10px 28px rgba(2, 3, 8, 0.45)' },
    default: {
      shadowColor: '#000000',
      shadowOpacity: 0.4,
      shadowRadius: 14,
      shadowOffset: { width: 0, height: 8 },
      elevation: 5,
    },
  }) as ViewStyle,
} as const;

/** Minimum touch target, per both platforms' accessibility guidance. */
export const MIN_TOUCH_TARGET = 44;
