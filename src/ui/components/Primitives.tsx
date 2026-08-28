/**
 * Small shared UI pieces: labels, telemetry readouts, buttons and chips.
 */
import React from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { colors, MIN_TOUCH_TARGET, radius, spacing, type } from '../theme';

export function Label({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<TextStyle>;
}): React.ReactElement {
  return <Text style={[styles.label, style]}>{String(children).toUpperCase()}</Text>;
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
  return (
    <View style={{ alignItems: align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start' }}>
      <Label>{label}</Label>
      <View style={styles.readoutRow}>
        <Text
          style={[valueStyle, { color: color ?? colors.text }]}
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
}: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost';
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}): React.ReactElement {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        variant === 'primary' && styles.buttonPrimary,
        variant === 'secondary' && styles.buttonSecondary,
        variant === 'ghost' && styles.buttonGhost,
        pressed && styles.buttonPressed,
        disabled && styles.buttonDisabled,
        style,
      ]}
    >
      <Text
        style={[
          styles.buttonText,
          variant === 'primary' && styles.buttonTextPrimary,
          disabled && styles.buttonTextDisabled,
        ]}
      >
        {title}
      </Text>
    </Pressable>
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
  const toneStyle =
    tone === 'warning'
      ? { borderColor: colors.amberDim, color: colors.amber }
      : tone === 'danger'
        ? { borderColor: colors.accentDim, color: colors.accent }
        : tone === 'ok'
          ? { borderColor: '#1E5B43', color: colors.success }
          : { borderColor: colors.border, color: colors.textMuted };

  return (
    <View style={[styles.chip, { borderColor: toneStyle.borderColor }]}>
      <Text style={[styles.chipText, { color: toneStyle.color }]}>{text}</Text>
    </View>
  );
}

export function Divider(): React.ReactElement {
  return <View style={styles.divider} />;
}

const styles = StyleSheet.create({
  label: {
    ...type.label,
    color: colors.textMuted,
    marginBottom: 2,
  },
  readoutRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing.xs,
  },
  unit: {
    ...type.caption,
    color: colors.textDim,
  },
  button: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  buttonPrimary: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  buttonSecondary: {
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.borderStrong,
  },
  buttonGhost: {
    backgroundColor: 'transparent',
    borderColor: colors.border,
  },
  buttonPressed: {
    opacity: 0.75,
  },
  buttonDisabled: {
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.border,
  },
  buttonText: {
    ...type.body,
    fontWeight: '600',
    color: colors.text,
  },
  buttonTextPrimary: {
    color: '#0A0B0D',
  },
  buttonTextDisabled: {
    color: colors.textDim,
  },
  chip: {
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    alignSelf: 'flex-start',
  },
  chipText: {
    ...type.micro,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginVertical: spacing.md,
  },
});
