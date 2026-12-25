/**
 * Small shared UI pieces: labels, telemetry readouts, buttons and chips.
 *
 * Public props are unchanged from the original kit — only the skin is new:
 * neon-gradient primary buttons, glass secondaries, outlined ghosts, squared
 * Chakra Petch labels and tabular JetBrains Mono numerics.
 */
import React, { useRef } from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { colors, fonts, glow, gradients, MIN_TOUCH_TARGET, radius, spacing, type } from '../theme';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';
const DISABLED_GRADIENT = ['#283048', '#1D2438'] as const;

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export type LabelTone = 'default' | 'accent' | 'dim' | 'amber' | 'magenta';

const LABEL_TONES: Record<LabelTone, string> = {
  default: colors.textMuted,
  accent: colors.accent,
  dim: colors.textDim,
  amber: colors.amber,
  magenta: colors.magenta,
};

export function Label({
  children,
  style,
  tone = 'default',
}: {
  children: React.ReactNode;
  style?: StyleProp<TextStyle>;
  tone?: LabelTone;
}): React.ReactElement {
  return (
    <Text style={[styles.label, { color: LABEL_TONES[tone] }, style]}>{String(children).toUpperCase()}</Text>
  );
}

/** A labelled numeric readout. Values use the tabular mono face. */
export function Readout({
  label,
  value,
  unit,
  color,
  size = 'md',
  align = 'left',
}: {
  label: string;
  value: string;
  unit?: string;
  color?: string;
  size?: 'sm' | 'md' | 'lg';
  align?: 'left' | 'center' | 'right';
}): React.ReactElement {
  const valueStyle =
    size === 'lg' ? type.readout : size === 'md' ? type.readoutSmall : type.value;
  const alignItems = align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start';
  return (
    <View style={{ alignItems }}>
      <Label style={{ textAlign: align }}>{label}</Label>
      <View style={[styles.readoutRow, { justifyContent: alignItems }]}>
        <Text
          style={[valueStyle, styles.readoutValue, { color: color ?? colors.text }]}
          // Long localized numbers must shrink rather than wrap or clip.
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
        >
          {value}
        </Text>
        {unit ? <Text style={styles.unit}>{unit}</Text> : null}
      </View>
    </View>
  );
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  disabled,
  style,
  accessibilityLabel,
  size = 'md',
}: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost';
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  size?: 'md' | 'lg';
}): React.ReactElement {
  const scale = useRef(new Animated.Value(1)).current;
  const isPrimary = variant === 'primary';
  const isSecondary = variant === 'secondary';
  const isGhost = variant === 'ghost';

  const animateScale = (toValue: number): void => {
    Animated.timing(scale, {
      toValue,
      duration: 110,
      easing: Easing.out(Easing.quad),
      useNativeDriver: USE_NATIVE_DRIVER,
    }).start();
  };

  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      onPressIn={() => animateScale(0.965)}
      onPressOut={() => animateScale(1)}
      style={[
        styles.button,
        size === 'lg' && styles.buttonLg,
        isPrimary && styles.buttonPrimary,
        isSecondary && styles.buttonSecondary,
        isGhost && styles.buttonGhost,
        isPrimary && !disabled && glow.primary,
        isSecondary && !disabled && glow.soft,
        !disabled && styles.clickable,
        disabled && styles.buttonDisabled,
        style,
        { transform: [{ scale }] },
      ]}
    >
      {isPrimary ? (
        <LinearGradient
          colors={disabled ? DISABLED_GRADIENT : gradients.primary}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={[StyleSheet.absoluteFill, styles.fill]}
          pointerEvents="none"
        />
      ) : null}
      {isSecondary ? (
        <LinearGradient
          colors={gradients.card}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 1 }}
          style={[StyleSheet.absoluteFill, styles.fill]}
          pointerEvents="none"
        />
      ) : null}
      <Text
        numberOfLines={1}
        style={[
          styles.buttonText,
          size === 'lg' && styles.buttonTextLg,
          isPrimary && styles.buttonTextPrimary,
          (isSecondary || isGhost) && styles.buttonTextLight,
          disabled && styles.buttonTextDisabled,
        ]}
      >
        {title}
      </Text>
    </AnimatedPressable>
  );
}

/** A small status chip, used for provenance and warnings. */
export function Chip({
  text,
  tone = 'neutral',
}: {
  text: string;
  tone?: 'neutral' | 'warning' | 'danger' | 'ok';
}): React.ReactElement {
  const palette =
    tone === 'warning'
      ? { borderColor: 'rgba(255,182,39,0.42)', backgroundColor: colors.amberWash, color: colors.amber }
      : tone === 'danger'
        ? { borderColor: 'rgba(255,100,120,0.42)', backgroundColor: colors.dangerWash, color: colors.danger }
        : tone === 'ok'
          ? { borderColor: 'rgba(62,240,168,0.40)', backgroundColor: colors.successWash, color: colors.success }
          : { borderColor: colors.borderStrong, backgroundColor: 'rgba(170,181,209,0.06)', color: colors.textMuted };

  return (
    <View style={[styles.chip, { borderColor: palette.borderColor, backgroundColor: palette.backgroundColor }]}>
      <View style={[styles.chipDot, { backgroundColor: palette.color }]} />
      <Text style={[styles.chipText, { color: palette.color }]}>{text}</Text>
    </View>
  );
}

export function Divider(): React.ReactElement {
  return (
    <LinearGradient
      colors={['rgba(34,43,64,0)', colors.borderStrong, 'rgba(34,43,64,0)']}
      start={{ x: 0, y: 0.5 }}
      end={{ x: 1, y: 0.5 }}
      style={styles.divider}
    />
  );
}

const styles = StyleSheet.create({
  label: {
    ...type.label,
    marginBottom: 4,
  },
  readoutRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing.xs,
    maxWidth: '100%',
  },
  readoutValue: {
    flexShrink: 1,
  },
  unit: {
    ...type.caption,
    fontFamily: fonts.mono,
    color: colors.textDim,
  },
  button: {
    minHeight: MIN_TOUCH_TARGET + 4,
    paddingHorizontal: 22,
    paddingVertical: spacing.md,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'stretch',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  buttonLg: {
    minHeight: 56,
    paddingHorizontal: 28,
    paddingVertical: 14,
  },
  fill: {
    borderRadius: radius.pill,
  },
  clickable: {
    cursor: 'pointer',
  },
  buttonPrimary: {
    backgroundColor: colors.accent,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  buttonSecondary: {
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.borderStrong,
  },
  buttonGhost: {
    backgroundColor: 'transparent',
    borderColor: colors.border,
  },
  buttonDisabled: {
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.border,
  },
  buttonText: {
    fontFamily: fonts.display,
    fontSize: 15,
    lineHeight: 20,
    letterSpacing: 0.4,
    color: colors.text,
  },
  buttonTextLg: {
    fontSize: 17,
    lineHeight: 22,
    letterSpacing: 0.5,
  },
  buttonTextPrimary: {
    color: '#05070D',
  },
  buttonTextLight: {
    color: colors.text,
  },
  buttonTextDisabled: {
    color: colors.textDim,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: 11,
    paddingVertical: 5,
    alignSelf: 'flex-start',
  },
  chipDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    opacity: 0.9,
  },
  chipText: {
    ...type.micro,
    letterSpacing: 1.2,
    fontSize: 10.5,
    lineHeight: 14,
  },
  divider: {
    height: 1,
    marginVertical: spacing.md,
    alignSelf: 'stretch',
  },
});
