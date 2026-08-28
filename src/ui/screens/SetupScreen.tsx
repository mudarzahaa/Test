/**
 * Race entry: test mode, the custom window, and exactly two car cards.
 *
 * Validation runs on every keystroke but errors are only revealed after the
 * first attempt to start, so the form is not shouting at the user while they
 * are still typing. Every message is addressed to its own field.
 */
import React, { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  validateRaceInput,
  type FieldKey,
  type RawRaceInput,
  type ValidatedRaceInput,
} from '../../core/validation/inputs';
import type { CarId, SpeedUnit, TestMode } from '../../core/types';
import { CAR_COLORS, colors, MIN_TOUCH_TARGET, radius, spacing, type } from '../theme';
import { Button, Chip, Label } from '../components/Primitives';

const MODES: { key: TestMode; title: string; detail: string }[] = [
  { key: 'kmh-100-200', title: '100–200', detail: 'km/h' },
  { key: 'mph-60-130', title: '60–130', detail: 'mph' },
  { key: 'custom', title: 'Custom', detail: 'your window' },
];

interface Props {
  onStart: (value: ValidatedRaceInput) => void;
}

export function SetupScreen({ onStart }: Props): React.ReactElement {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const landscape = width > 700;

  const [input, setInput] = useState<RawRaceInput>({
    mode: 'kmh-100-200',
    cars: [
      { id: 'A', name: 'Car A', color: CAR_COLORS[0], timeText: '' },
      { id: 'B', name: 'Car B', color: CAR_COLORS[1], timeText: '' },
    ],
    customStartText: '',
    customEndText: '',
    customUnit: 'kmh',
  });
  const [submitted, setSubmitted] = useState(false);

  const outcome = useMemo(() => validateRaceInput(input), [input]);

  const errorFor = (field: FieldKey): string | undefined => {
    if (!submitted || outcome.ok) return undefined;
    return outcome.errors.find((e) => e.field === field)?.message;
  };
  const warningFor = (field: FieldKey): string | undefined =>
    outcome.warnings.find((w) => w.field === field)?.message;

  const patchCar = (id: CarId, patch: Partial<RawRaceInput['cars'][number]>): void => {
    setInput((prev) => {
      // Rebuilt as a pair rather than mapped, so the "exactly two cars" tuple
      // type survives without a cast.
      const [first, second] = prev.cars;
      return {
        ...prev,
        cars: [
          first.id === id ? { ...first, ...patch } : first,
          second.id === id ? { ...second, ...patch } : second,
        ],
      };
    });
  };

  const handleStart = (): void => {
    setSubmitted(true);
    if (outcome.ok) onStart(outcome.value);
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.flex}
    >
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + spacing.xxl, paddingTop: insets.top + spacing.md },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <Text style={styles.brand}>RACEGAP</Text>
          <Text style={styles.tagline}>
            Two cars, one interval. The real distance between them.
          </Text>
        </View>

        <Section title="Test mode">
          <View style={styles.modeRow}>
            {MODES.map((mode) => {
              const active = input.mode === mode.key;
              return (
                <Pressable
                  key={mode.key}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`${mode.title} ${mode.detail}`}
                  onPress={() => setInput((prev) => ({ ...prev, mode: mode.key }))}
                  style={({ pressed }) => [
                    styles.modeCell,
                    active && styles.modeCellActive,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={[styles.modeTitle, active && styles.modeTitleActive]}>
                    {mode.title}
                  </Text>
                  <Text style={[styles.modeDetail, active && styles.modeDetailActive]}>
                    {mode.detail}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </Section>

        {input.mode === 'custom' && (
          <Section title="Speed window">
            <View style={styles.unitRow}>
              {(['kmh', 'mph'] as SpeedUnit[]).map((unit) => {
                const active = input.customUnit === unit;
                return (
                  <Pressable
                    key={unit}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active }}
                    onPress={() => setInput((prev) => ({ ...prev, customUnit: unit }))}
                    style={[styles.unitCell, active && styles.unitCellActive]}
                  >
                    <Text style={[styles.unitText, active && styles.unitTextActive]}>
                      {unit === 'kmh' ? 'km/h' : 'mph'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={styles.speedRow}>
              <Field
                label="Start speed"
                value={input.customStartText}
                onChange={(customStartText) => setInput((p) => ({ ...p, customStartText }))}
                placeholder="80"
                error={errorFor('startSpeed')}
                keyboardType="decimal-pad"
              />
              <Field
                label="End speed"
                value={input.customEndText}
                onChange={(customEndText) => setInput((p) => ({ ...p, customEndText }))}
                placeholder="160"
                error={errorFor('endSpeed')}
                keyboardType="decimal-pad"
              />
            </View>
          </Section>
        )}

        <Section title="Cars">
          <View style={[styles.carRow, landscape && styles.carRowLandscape]}>
            {input.cars.map((car) => (
              <View key={car.id} style={styles.carCard}>
                <View style={styles.carCardHeader}>
                  <View style={[styles.carDot, { backgroundColor: car.color }]} />
                  <Label>{`Car ${car.id}`}</Label>
                </View>

                <Field
                  label="Name"
                  value={car.name}
                  onChange={(name) => patchCar(car.id, { name })}
                  placeholder={`Car ${car.id}`}
                  maxLength={24}
                  error={errorFor(`car.${car.id}.name`)}
                />

                <Field
                  label={
                    input.mode === 'custom'
                      ? 'Time for your window (s)'
                      : `Time for ${input.mode === 'kmh-100-200' ? '100–200 km/h' : '60–130 mph'} (s)`
                  }
                  value={car.timeText}
                  onChange={(timeText) => patchCar(car.id, { timeText })}
                  placeholder="8.40"
                  keyboardType="decimal-pad"
                  error={errorFor(`car.${car.id}.time`)}
                  warning={warningFor(`car.${car.id}.time`)}
                />

                <View>
                  <Label>Colour</Label>
                  <View style={styles.swatchRow}>
                    {CAR_COLORS.map((color) => {
                      const active = car.color.toLowerCase() === color.toLowerCase();
                      return (
                        <Pressable
                          key={color}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: active }}
                          accessibilityLabel={`Colour ${color}`}
                          onPress={() => patchCar(car.id, { color })}
                          style={[
                            styles.swatch,
                            { backgroundColor: color },
                            active && styles.swatchActive,
                          ]}
                        />
                      );
                    })}
                  </View>
                  {errorFor(`car.${car.id}.color`) ? (
                    <Text style={styles.error}>{errorFor(`car.${car.id}.color`)}</Text>
                  ) : null}
                </View>
              </View>
            ))}
          </View>
        </Section>

        <View style={styles.rules}>
          <Chip text="STANDARD MODES: 2.0 – 30.0 s" />
          <Text style={styles.rulesText}>
            Both cars start together, from the same position, at the same starting speed. Equal
            times are allowed and are reported as a tie. Leads are expressed in fixed 4.7 m car
            lengths.
          </Text>
        </View>

        <Button title="Run the race" onPress={handleStart} style={styles.cta} />

        {submitted && !outcome.ok && (
          <Text style={styles.summaryError}>
            {outcome.errors.length} field{outcome.errors.length === 1 ? '' : 's'} need
            {outcome.errors.length === 1 ? 's' : ''} attention.
          </Text>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <View style={styles.section}>
      <Label>{title}</Label>
      {children}
    </View>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  error,
  warning,
  keyboardType,
  maxLength,
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  placeholder?: string;
  error?: string;
  warning?: string;
  keyboardType?: 'decimal-pad' | 'default';
  maxLength?: number;
}): React.ReactElement {
  return (
    <View style={styles.field}>
      <Label>{label}</Label>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.textDim}
        keyboardType={keyboardType ?? 'default'}
        maxLength={maxLength}
        accessibilityLabel={label}
        style={[styles.input, !!error && styles.inputError]}
        selectionColor={colors.accent}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {!error && warning ? <Text style={styles.warning}>{warning}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: {
    paddingHorizontal: spacing.lg,
    gap: spacing.xl,
  },
  header: {
    gap: spacing.xs,
  },
  brand: {
    ...type.title,
    fontSize: 28,
    letterSpacing: 4,
    color: colors.text,
  },
  tagline: {
    ...type.body,
    color: colors.textMuted,
  },
  section: {
    gap: spacing.sm,
  },
  modeRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  modeCell: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET + 14,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.sm,
  },
  modeCellActive: {
    borderColor: colors.accent,
    backgroundColor: colors.surfaceActive,
  },
  modeTitle: {
    ...type.value,
    color: colors.textMuted,
    fontWeight: '700',
  },
  modeTitleActive: { color: colors.text },
  modeDetail: {
    ...type.micro,
    color: colors.textDim,
  },
  modeDetailActive: { color: colors.accent },
  pressed: { opacity: 0.75 },
  unitRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  unitCell: {
    paddingHorizontal: spacing.lg,
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  unitCellActive: {
    borderColor: colors.accent,
    backgroundColor: colors.surfaceActive,
  },
  unitText: {
    ...type.body,
    color: colors.textMuted,
  },
  unitTextActive: { color: colors.text, fontWeight: '700' },
  speedRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  carRow: {
    gap: spacing.md,
  },
  carRowLandscape: {
    flexDirection: 'row',
  },
  carCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.md,
  },
  carCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  carDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  field: {
    flex: 1,
    gap: 2,
  },
  input: {
    minHeight: MIN_TOUCH_TARGET,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    color: colors.text,
    fontFamily: type.value.fontFamily,
    fontSize: 16,
  },
  inputError: {
    borderColor: colors.danger,
  },
  error: {
    ...type.caption,
    color: colors.danger,
  },
  warning: {
    ...type.caption,
    color: colors.amber,
  },
  swatchRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  swatch: {
    width: MIN_TOUCH_TARGET,
    height: 32,
    borderRadius: radius.sm,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  swatchActive: {
    borderColor: colors.text,
  },
  rules: {
    gap: spacing.sm,
  },
  rulesText: {
    ...type.caption,
    color: colors.textDim,
    lineHeight: 18,
  },
  cta: {
    marginTop: spacing.xs,
  },
  summaryError: {
    ...type.caption,
    color: colors.danger,
    textAlign: 'center',
  },
});
