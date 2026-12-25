/**
 * Race entry: test mode, the custom window, and exactly two car cards.
 *
 * Validation runs on every keystroke but errors are only revealed after the
 * first attempt to start, so the form is not shouting at the user while they
 * are still typing. Every message is addressed to its own field.
 *
 * Layout: on wide screens the sheet splits into a form column (brand, hero,
 * mode, cars, rules) and a sticky-feeling "STAGING LANE" panel that mirrors
 * the entered cars live and holds the primary call to action. On phones it
 * collapses to one column ending in the full-width CTA. The staging lane only
 * reflects inputs — it never computes or implies a result.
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
  type LayoutChangeEvent,
  type ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  Line,
  LinearGradient as SvgLinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';
import {
  validateRaceInput,
  type FieldKey,
  type RawCarInput,
  type RawRaceInput,
  type ValidatedRaceInput,
} from '../../core/validation/inputs';
import type { CarId, SpeedUnit, TestMode } from '../../core/types';
import {
  breakpoints,
  CAR_COLORS,
  colors,
  fonts,
  glow,
  gradients,
  radius,
  spacing,
  type,
} from '../theme';
import { BrandMark } from '../components/BrandMark';
import { Button, Chip, Label } from '../components/Primitives';

const MODES: { key: TestMode; title: string; detail: string }[] = [
  { key: 'kmh-100-200', title: '100–200', detail: 'km/h' },
  { key: 'mph-60-130', title: '60–130', detail: 'mph' },
  { key: 'custom', title: 'Custom', detail: 'your window' },
];

/** Staging visual aspect: 420 × 244 art board. */
const STAGE_W = 420;
const STAGE_H = 244;
const ROAD_TOP = 64;
const LANE_H = 90;
const LANE_DIVIDER = ROAD_TOP + LANE_H;

const MAX_CONTENT = 1180;
const PANEL_WIDTH = 424;
const COLUMN_GAP = 36;

interface Props {
  onStart: (value: ValidatedRaceInput) => void;
}

interface Matchup {
  nameA: string;
  nameB: string;
  timeA: string;
  timeB: string;
  windowLabel: string;
}

interface Check {
  label: string;
  ok: boolean;
}

/** Compact decimal: 100 stays "100", 80.5 stays "80.5". */
function trimNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)));
}

function windowTagFor(mode: TestMode): string {
  if (mode === 'kmh-100-200') return '100–200 KM/H';
  if (mode === 'mph-60-130') return '60–130 MPH';
  return 'CUSTOM WINDOW';
}

function windowLabelFor(value: ValidatedRaceInput): string {
  const { startSpeed, endSpeed, unit } = value.window;
  const suffix = unit === 'kmh' ? 'km/h' : 'mph';
  return `${trimNumber(startSpeed)}–${trimNumber(endSpeed)} ${suffix}`;
}

export function SetupScreen({ onStart }: Props): React.ReactElement {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  const wide = width >= breakpoints.wide;
  const compact = width < breakpoints.compact;
  const hPad = wide ? 40 : compact ? 16 : 20;
  // Width available inside the centred column; drives local layout choices.
  const containerWidth = Math.max(Math.min(width, MAX_CONTENT) - hPad * 2, 240);
  // The staging panel keeps its proportions on smaller desktops so the form
  // column is never squeezed below a comfortable measure.
  const panelW = containerWidth >= 1100 ? PANEL_WIDTH : 384;
  const leftWidth = wide ? containerWidth - panelW - COLUMN_GAP : containerWidth;
  const sideBySideCars = leftWidth >= 600;
  const showHints = leftWidth >= 470;
  const heroSize: 'lg' | 'md' | 'sm' = leftWidth >= 600 ? 'lg' : leftWidth >= 430 ? 'md' : 'sm';
  // Very narrow phones (≈320 px): trim the mode cells a little further so
  // "100–200" and "YOUR WINDOW" never truncate.
  const microMode = containerWidth < 320;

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

  // ---- Derived display state (presentation only, never physics) ----------
  const errors = outcome.ok ? [] : outcome.errors;
  const hasError = (match: (field: FieldKey) => boolean): boolean =>
    errors.some((e) => match(e.field));

  const [carA, carB] = input.cars;
  const checks: Check[] = [
    {
      label: 'Window',
      ok: !hasError((f) => f === 'startSpeed' || f === 'endSpeed'),
    },
    { label: carA.name.trim() || 'Car A', ok: !hasError((f) => f.startsWith('car.A.')) },
    { label: carB.name.trim() || 'Car B', ok: !hasError((f) => f.startsWith('car.B.')) },
  ];

  const matchup: Matchup | null = outcome.ok
    ? {
        nameA: outcome.value.cars[0].name,
        nameB: outcome.value.cars[1].name,
        timeA: carA.timeText.trim(),
        timeB: carB.timeText.trim(),
        windowLabel: windowLabelFor(outcome.value),
      }
    : null;

  const carsIndex = input.mode === 'custom' ? '03' : '02';
  const errorCount = outcome.ok ? 0 : outcome.errors.length;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.flex}
    >
      <ScrollView
        style={styles.flex}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top + (wide ? 34 : 18),
            paddingBottom: insets.bottom + (wide ? 44 : 32),
            paddingLeft: insets.left + hPad,
            paddingRight: insets.right + hPad,
          },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.columns, wide && styles.columnsWide]}>
          {/* ------------------------------------------------ LEFT COLUMN */}
          <View style={[styles.mainCol, wide && styles.mainColWide]}>
            <View style={styles.brandRow}>
              <BrandMark size={46} />
              <View style={styles.brandTextCol}>
                <Text style={styles.wordmark} accessibilityRole="header">
                  RACE<Text style={styles.wordmarkAccent}>GAP</Text>
                </Text>
                <Text style={styles.brandSub}>ACCELERATION GAP TELEMETRY</Text>
              </View>
            </View>

            <View style={styles.hero}>
              <View style={styles.eyebrowRow}>
                <View style={styles.eyebrowLine} />
                <Text style={styles.eyebrow}>NIGHT STRIP · PRE-RACE SHEET</Text>
              </View>
              <Text
                style={[
                  styles.heroTitle,
                  heroSize === 'lg'
                    ? styles.heroTitleLg
                    : heroSize === 'md'
                      ? styles.heroTitleMd
                      : styles.heroTitleSm,
                ]}
              >
                Line up two cars.{'\n'}Let physics find{' '}
                <Text style={styles.heroTitleAccent}>the{'\u00A0'}gap.</Text>
              </Text>
              <Text style={styles.heroCopy}>
                Two cars, one speed window, one acceleration time each. RaceGap starts them
                together and animates the real distance that opens between them.
              </Text>
            </View>

            {/* ------------------------------------------------ TEST MODE */}
            <View style={styles.section}>
              <SectionHeader
                index="01"
                title="Test mode"
                hint={showHints ? 'Choose the pull' : undefined}
              />
              <View style={styles.modeRow} accessibilityRole="radiogroup">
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
                        compact && styles.modeCellCompact,
                        microMode && styles.modeCellMicro,
                        active && styles.modeCellActive,
                        active && glow.soft,
                        pressed && styles.pressed,
                      ]}
                    >
                      {active ? (
                        <LinearGradient
                          colors={['rgba(47,227,255,0.22)', 'rgba(47,227,255,0.02)']}
                          start={{ x: 0, y: 0 }}
                          end={{ x: 0.6, y: 1 }}
                          style={styles.modeFill}
                          pointerEvents="none"
                        />
                      ) : null}
                      <View style={styles.modeHead}>
                        <Text
                          style={[
                            styles.modeTitle,
                            compact && styles.modeTitleCompact,
                            microMode && styles.modeTitleMicro,
                            active && styles.modeTitleActive,
                          ]}
                          numberOfLines={1}
                        >
                          {mode.title}
                        </Text>
                        <View
                          style={[
                            styles.radioDot,
                            compact && styles.radioDotCompact,
                            active && styles.radioDotActive,
                          ]}
                        >
                          {active ? (
                            <View
                              style={[
                                styles.radioDotCore,
                                compact && styles.radioDotCoreCompact,
                              ]}
                            />
                          ) : null}
                        </View>
                      </View>
                      <Text
                        style={[
                          styles.modeDetail,
                          compact && styles.modeDetailCompact,
                          microMode && styles.modeDetailMicro,
                          active && styles.modeDetailActive,
                        ]}
                        numberOfLines={1}
                      >
                        {mode.detail.toUpperCase()}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {/* ------------------------------------------------ CUSTOM WINDOW */}
            {input.mode === 'custom' ? (
              <View style={styles.section}>
                <SectionHeader
                  index="02"
                  title="Speed window"
                  hint={showHints ? 'Your own interval' : undefined}
                />
                <View style={styles.customCard}>
                  <View style={styles.unitRow}>
                    <Label style={styles.unitLabel}>Speed unit</Label>
                    <View style={styles.unitToggle} accessibilityRole="radiogroup">
                      {(['kmh', 'mph'] as SpeedUnit[]).map((unit) => {
                        const active = input.customUnit === unit;
                        const text = unit === 'kmh' ? 'km/h' : 'mph';
                        return (
                          <Pressable
                            key={unit}
                            accessibilityRole="radio"
                            accessibilityState={{ selected: active }}
                            accessibilityLabel={`Speed unit ${text}`}
                            onPress={() => setInput((prev) => ({ ...prev, customUnit: unit }))}
                            style={[styles.unitCell, active && styles.unitCellActive]}
                          >
                            {active ? (
                              <LinearGradient
                                colors={gradients.cyan}
                                start={{ x: 0, y: 0 }}
                                end={{ x: 1, y: 1 }}
                                style={styles.unitFill}
                                pointerEvents="none"
                              />
                            ) : null}
                            <Text style={[styles.unitText, active && styles.unitTextActive]}>
                              {text}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                  <View style={styles.speedRow}>
                    <Field
                      label="Start speed"
                      value={input.customStartText}
                      onChange={(customStartText) => setInput((p) => ({ ...p, customStartText }))}
                      placeholder="80"
                      error={errorFor('startSpeed')}
                      keyboardType="decimal-pad"
                      suffix={input.customUnit === 'kmh' ? 'km/h' : 'mph'}
                    />
                    <Field
                      label="End speed"
                      value={input.customEndText}
                      onChange={(customEndText) => setInput((p) => ({ ...p, customEndText }))}
                      placeholder="160"
                      error={errorFor('endSpeed')}
                      keyboardType="decimal-pad"
                      suffix={input.customUnit === 'kmh' ? 'km/h' : 'mph'}
                    />
                  </View>
                </View>
              </View>
            ) : null}

            {/* ------------------------------------------------ CARS */}
            <View style={styles.section}>
              <SectionHeader
                index={carsIndex}
                title="Cars"
                hint={showHints ? 'Name, time, colour' : undefined}
              />
              <View style={[styles.carRow, sideBySideCars && styles.carRowWide]}>
                {input.cars.map((car) => (
                  <View key={car.id} style={styles.carCard}>
                    <View
                      pointerEvents="none"
                      style={[styles.carCardAccent, { backgroundColor: car.color }]}
                    />
                    <LinearGradient
                      colors={gradients.card}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 0, y: 1 }}
                      style={styles.carCardSheen}
                      pointerEvents="none"
                    />
                    <View style={styles.carCardHead}>
                      <View style={styles.carIdGroup}>
                        <View style={[styles.carColorBar, { backgroundColor: car.color }]} />
                        <Text style={styles.carIdText}>{`CAR ${car.id}`}</Text>
                      </View>
                      <CarGlyph color={car.color} width={54} />
                    </View>

                    <Field
                      label="Name"
                      value={car.name}
                      onChange={(name) => patchCar(car.id, { name })}
                      placeholder={`Car ${car.id}`}
                      maxLength={24}
                      error={errorFor(`car.${car.id}.name`)}
                      autoCapitalize="words"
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
                      variant="time"
                      suffix="s"
                    />

                    <View>
                      <View style={styles.colourHead}>
                        <Label>Colour</Label>
                        <Text style={styles.hexText}>{car.color.toUpperCase()}</Text>
                      </View>
                      <View style={styles.swatchRow} accessibilityRole="radiogroup">
                        {CAR_COLORS.map((color) => {
                          const active = car.color.toLowerCase() === color.toLowerCase();
                          return (
                            <Pressable
                              key={color}
                              accessibilityRole="radio"
                              accessibilityState={{ selected: active }}
                              accessibilityLabel={`Colour ${color}`}
                              onPress={() => patchCar(car.id, { color })}
                              style={({ pressed }) => [
                                styles.swatchCell,
                                pressed && styles.pressed,
                              ]}
                            >
                              <View
                                style={[
                                  styles.swatchRing,
                                  active && { borderColor: color, boxShadow: `0 0 12px ${color}99` },
                                ]}
                              >
                                <View
                                  style={[
                                    styles.swatchDot,
                                    { backgroundColor: color },
                                    active && styles.swatchDotActive,
                                  ]}
                                />
                              </View>
                            </Pressable>
                          );
                        })}
                      </View>
                      {errorFor(`car.${car.id}.color`) ? (
                        <Text style={styles.errorText}>{errorFor(`car.${car.id}.color`)}</Text>
                      ) : null}
                    </View>
                  </View>
                ))}
              </View>
            </View>

            {/* ------------------------------------------------ RULES */}
            <View style={styles.rules}>
              <Chip text="STANDARD MODES: 2.0 – 30.0 s" tone="warning" />
              <Text style={styles.rulesText}>
                Both cars start together, from the same position, at the same starting speed. Equal
                times are allowed and are reported as a tie. Leads are expressed in fixed 4.7 m car
                lengths.
              </Text>
            </View>
          </View>

          {/* ------------------------------------------------ RIGHT COLUMN */}
          <View style={[styles.stageCol, wide && styles.stageColWide, wide && { width: panelW }]}>
            <StagingPanel
              windowTag={windowTagFor(input.mode)}
              carA={carA}
              carB={carB}
              checks={checks}
              matchup={matchup}
              submitted={submitted}
              errorCount={errorCount}
              onStart={handleStart}
            />
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/* ========================================================================== */
/*  Section header                                                            */
/* ========================================================================== */

function SectionHeader({
  index,
  title,
  hint,
}: {
  index: string;
  title: string;
  hint?: string;
}): React.ReactElement {
  return (
    <View style={styles.sectionHead}>
      <Text style={styles.sectionIndex}>{index}</Text>
      <Text style={styles.sectionTitle}>{title.toUpperCase()}</Text>
      <View style={styles.sectionRule} />
      {hint ? <Text style={styles.sectionHint}>{hint.toUpperCase()}</Text> : null}
    </View>
  );
}

/* ========================================================================== */
/*  Field                                                                     */
/* ========================================================================== */

function Field({
  label,
  value,
  onChange,
  placeholder,
  error,
  warning,
  keyboardType,
  maxLength,
  variant = 'text',
  suffix,
  autoCapitalize,
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  placeholder?: string;
  error?: string;
  warning?: string;
  keyboardType?: 'decimal-pad' | 'default';
  maxLength?: number;
  variant?: 'text' | 'time';
  suffix?: string;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
}): React.ReactElement {
  const [focused, setFocused] = useState(false);
  const isTime = variant === 'time';
  // The time fields show the unit as an in-box suffix, so the visual label
  // drops the trailing "(s)"; the accessible name keeps the full wording.
  const displayLabel = isTime ? label.replace(/\s*\(s\)\s*$/i, '') : label;

  return (
    <View style={styles.field}>
      <Label style={styles.fieldLabel}>{displayLabel}</Label>
      <View
        style={[
          styles.inputWrap,
          isTime && styles.inputWrapTime,
          focused && styles.inputWrapFocused,
          !!error && styles.inputWrapError,
          !error && !!warning && styles.inputWrapWarning,
        ]}
      >
        <TextInput
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor={colors.textDim}
          keyboardType={keyboardType ?? 'default'}
          maxLength={maxLength}
          accessibilityLabel={label}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          selectionColor={colors.accent}
          autoCapitalize={autoCapitalize ?? 'none'}
          autoCorrect={false}
          style={[styles.input, isTime && styles.inputTime]}
        />
        {suffix ? <Text style={styles.inputSuffix}>{suffix}</Text> : null}
      </View>
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
      {!error && warning ? <Text style={styles.warningText}>{warning}</Text> : null}
    </View>
  );
}

/* ========================================================================== */
/*  Staging lane panel                                                        */
/* ========================================================================== */

function StagingPanel({
  windowTag,
  carA,
  carB,
  checks,
  matchup,
  submitted,
  errorCount,
  onStart,
}: {
  windowTag: string;
  carA: RawCarInput;
  carB: RawCarInput;
  checks: Check[];
  matchup: Matchup | null;
  submitted: boolean;
  errorCount: number;
  onStart: () => void;
}): React.ReactElement {
  return (
    <View style={styles.panelShell}>
      <LinearGradient
        colors={gradients.panelBorder}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.panelBorder}
        pointerEvents="none"
      />
      <LinearGradient
        colors={gradients.panel}
        start={{ x: 0.2, y: 0 }}
        end={{ x: 0.8, y: 1 }}
        style={styles.panelBody}
      >
        <View style={styles.panelHead}>
          <View style={styles.panelHeadLeft}>
            <View style={styles.liveDot}>
              <View style={styles.liveDotCore} />
            </View>
            <Text style={styles.panelTitle}>STAGING LANE</Text>
          </View>
          <View style={styles.panelTag}>
            <Text style={styles.panelTagText} numberOfLines={1}>
              {windowTag}
            </Text>
          </View>
        </View>

        <StagingVisual carA={carA} carB={carB} />

        <View style={styles.summaryBox}>
          <View style={styles.summaryTop}>
            <Text style={[styles.summaryKicker, matchup && styles.summaryKickerReady]}>
              {matchup ? 'MATCHUP READY' : 'AWAITING INPUT'}
            </Text>
            <View style={[styles.summaryPip, matchup && styles.summaryPipReady]} />
          </View>

          {matchup ? (
            <>
              <Text style={styles.summaryTitle} numberOfLines={2}>
                {matchup.nameA} <Text style={styles.summaryVs}>vs</Text> {matchup.nameB}
              </Text>
              <Text style={styles.summaryLine} numberOfLines={2}>
                {matchup.windowLabel} · {matchup.timeA} s vs {matchup.timeB} s
              </Text>
            </>
          ) : (
            <>
              <Text style={styles.summaryPlaceholder}>
                Fill in both cars for the selected window. Your matchup summary appears here before
                you run.
              </Text>
              <View style={styles.checkRow}>
                {checks.map((check, i) => (
                  <View
                    key={`${check.label}-${i}`}
                    style={[styles.checkPill, check.ok && styles.checkPillOk]}
                  >
                    <View style={[styles.checkDot, check.ok && styles.checkDotOk]} />
                    <Text
                      style={[styles.checkText, check.ok && styles.checkTextOk]}
                      numberOfLines={1}
                    >
                      {check.label}
                    </Text>
                  </View>
                ))}
              </View>
            </>
          )}
        </View>

        <Button title="Run the race →" onPress={onStart} size="lg" style={styles.cta} />

        {submitted && errorCount > 0 ? (
          <View style={styles.errorBanner}>
            <View style={styles.errorBannerDot} />
            <Text style={styles.errorBannerText}>
              {errorCount} field{errorCount === 1 ? '' : 's'} need
              {errorCount === 1 ? 's' : ''} attention.
            </Text>
          </View>
        ) : null}

        <Text style={styles.microcopy}>
          Runs entirely on this device — no account, no upload, no stored history.
        </Text>
      </LinearGradient>
    </View>
  );
}

/* ========================================================================== */
/*  Staging lane artwork (vector + live overlays)                             */
/* ========================================================================== */

const SKYLINE: { x: number; w: number; h: number }[] = [
  { x: -2, w: 26, h: 10 },
  { x: 28, w: 14, h: 17 },
  { x: 45, w: 22, h: 8 },
  { x: 70, w: 10, h: 21 },
  { x: 112, w: 18, h: 8 },
  { x: 134, w: 12, h: 15 },
  { x: 150, w: 28, h: 9 },
  { x: 182, w: 12, h: 19 },
  { x: 198, w: 18, h: 10 },
  { x: 228, w: 15, h: 22 },
  { x: 247, w: 24, h: 9 },
  { x: 276, w: 12, h: 15 },
  { x: 292, w: 22, h: 8 },
  { x: 318, w: 14, h: 18 },
  { x: 336, w: 24, h: 11 },
  { x: 364, w: 16, h: 20 },
  { x: 384, w: 20, h: 9 },
  { x: 406, w: 18, h: 13 },
];

const STARS: { x: number; y: number; r: number; o: number }[] = [
  { x: 24, y: 14, r: 0.9, o: 0.5 },
  { x: 62, y: 30, r: 0.7, o: 0.35 },
  { x: 96, y: 9, r: 1.1, o: 0.6 },
  { x: 132, y: 24, r: 0.7, o: 0.4 },
  { x: 170, y: 12, r: 0.8, o: 0.45 },
  { x: 212, y: 30, r: 0.7, o: 0.3 },
  { x: 248, y: 8, r: 1.1, o: 0.65 },
  { x: 286, y: 22, r: 0.8, o: 0.4 },
  { x: 322, y: 11, r: 0.9, o: 0.5 },
  { x: 356, y: 28, r: 0.7, o: 0.35 },
  { x: 392, y: 10, r: 1.0, o: 0.55 },
  { x: 410, y: 34, r: 0.7, o: 0.35 },
];

const CAR_SCALE = 1.04;
const CAR_X = 108;
const CAR_TOP_A = 96;
const CAR_TOP_B = 186;

function StageCar({
  top,
  color,
  glowFill,
}: {
  top: number;
  color: string;
  glowFill: string;
}): React.ReactElement {
  return (
    <G transform={`translate(${CAR_X}, ${top}) scale(${CAR_SCALE})`}>
      {/* under-car pool of light */}
      <Ellipse cx={36} cy={34} rx={50} ry={8.5} fill={glowFill} />

      {/* body */}
      <Path
        d="M3 21.5 L3 17 C4 14 9 12.5 15 11.5 L24 5 C27 3.4 32 3 39 3.1 L46 3.6 C50 4.2 53 6 56 9.2 L59.5 12 C64.5 12.6 68 14.5 69 18 L69 21.5 C69 22.4 68.4 23 67.4 23 L4.6 23 C3.6 23 3 22.4 3 21.5 Z"
        fill={color}
      />
      {/* roof sheen */}
      <Path
        d="M26.5 7.4 C30 5.9 36 5.7 41 6.1 L45.5 8.6 L27.5 9.6 Z"
        fill="#FFFFFF"
        opacity={0.24}
      />
      {/* glasshouse */}
      <Path
        d="M28.5 11.4 L31.8 6.6 C34.5 5.8 39.5 5.8 42.6 6.2 L47 9.2 L48.4 11.4 Z"
        fill="#060A14"
        opacity={0.84}
      />
      <Line
        x1={38.4}
        y1={6.2}
        x2={37.4}
        y2={11.4}
        stroke={color}
        strokeWidth={0.9}
        opacity={0.8}
      />
      {/* body crease */}
      <Path
        d="M8 16.6 C22 14.9 46 14.7 64 15.9"
        stroke="#04060C"
        strokeOpacity={0.3}
        strokeWidth={1.1}
        fill="none"
      />
      {/* lamps */}
      <Rect x={65.4} y={14.4} width={3.4} height={2.3} rx={1.15} fill="#FFF4C8" />
      <Rect x={3} y={15} width={1.9} height={2.5} rx={0.95} fill="#FF4D5E" />

      {/* wheels */}
      <Circle cx={17} cy={23.2} r={5.4} fill="#05070D" stroke={color} strokeWidth={1.9} />
      <Circle cx={17} cy={23.2} r={1.7} fill={color} />
      <Circle cx={54} cy={23.2} r={5.4} fill="#05070D" stroke={color} strokeWidth={1.9} />
      <Circle cx={54} cy={23.2} r={1.7} fill={color} />

      {/* underglow strip */}
      <Rect x={9} y={28.7} width={54} height={1.7} rx={0.85} fill={color} opacity={0.6} />
    </G>
  );
}

/** Small silhouette used on the car cards. */
function CarGlyph({ color, width = 54 }: { color: string; width?: number }): React.ReactElement {
  const height = (width * 30) / 74;
  return (
    <Svg width={width} height={height} viewBox="0 0 74 30">
      <Path
        d="M3 21.5 L3 17 C4 14 9 12.5 15 11.5 L24 5 C27 3.4 32 3 39 3.1 L46 3.6 C50 4.2 53 6 56 9.2 L59.5 12 C64.5 12.6 68 14.5 69 18 L69 21.5 C69 22.4 68.4 23 67.4 23 L4.6 23 C3.6 23 3 22.4 3 21.5 Z"
        fill={color}
      />
      <Path
        d="M28.5 11.4 L31.8 6.6 C34.5 5.8 39.5 5.8 42.6 6.2 L47 9.2 L48.4 11.4 Z"
        fill="#060A14"
        opacity={0.84}
      />
      <Circle cx={17} cy={23.2} r={4.6} fill="#05070D" stroke={color} strokeWidth={1.8} />
      <Circle cx={54} cy={23.2} r={4.6} fill="#05070D" stroke={color} strokeWidth={1.8} />
    </Svg>
  );
}

function LaneOverlay({
  car,
  top,
  height,
}: {
  car: RawCarInput;
  top: number;
  height: number;
}): React.ReactElement {
  const typed = car.timeText.trim();
  const hasTime = typed.length > 0;
  return (
    <View style={[styles.laneOverlay, { top, height }]} pointerEvents="none">
      <View style={[styles.laneBadge, { borderColor: `${car.color}AA` }]}>
        <Text style={[styles.laneBadgeText, { color: car.color }]}>{car.id}</Text>
      </View>
      <View style={styles.laneInfo}>
        <Text
          style={[styles.laneName, { color: car.color }]}
          numberOfLines={1}
        >
          {car.name.trim() || `Car ${car.id}`}
        </Text>
        <View style={styles.laneTimeRow}>
          <Text
            style={[styles.laneTime, !hasTime && styles.laneTimeEmpty]}
            numberOfLines={1}
          >
            {hasTime ? typed : '--.--'}
          </Text>
          <Text style={styles.laneTimeUnit}>s</Text>
        </View>
      </View>
    </View>
  );
}

function StagingVisual({
  carA,
  carB,
}: {
  carA: RawCarInput;
  carB: RawCarInput;
}): React.ReactElement {
  const [frameW, setFrameW] = useState(0);
  const frameH = frameW * (STAGE_H / STAGE_W);
  const uid = React.useId().replace(/[^a-zA-Z0-9]/g, '');
  const id = (name: string) => `${name}-${uid}`;
  const url = (name: string) => `url(#${id(name)})`;

  const onLayout = (event: LayoutChangeEvent): void => {
    const next = Math.round(event.nativeEvent.layout.width);
    setFrameW((prev) => (prev === next ? prev : next));
  };

  const laneTopA = frameH * (ROAD_TOP / STAGE_H);
  const laneTopB = frameH * (LANE_DIVIDER / STAGE_H);
  const laneHeight = frameH * (LANE_H / STAGE_H);

  return (
    <View
      style={styles.stageFrame}
      onLayout={onLayout}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {frameW > 0 ? (
        <Svg width={frameW} height={frameH} viewBox={`0 0 ${STAGE_W} ${STAGE_H}`}>
          <Defs>
            <SvgLinearGradient id={id('sky')} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#0B1228" />
              <Stop offset="0.6" stopColor="#0D1430" />
              <Stop offset="1" stopColor="#0A0F1F" />
            </SvgLinearGradient>
            <RadialGradient id={id('skyBloom')} cx="0.52" cy="1" r="0.72">
              <Stop offset="0" stopColor="#FF5AD9" stopOpacity="0.26" />
              <Stop offset="0.45" stopColor="#2FE3FF" stopOpacity="0.10" />
              <Stop offset="1" stopColor="#2FE3FF" stopOpacity="0" />
            </RadialGradient>
            <SvgLinearGradient id={id('horizon')} x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor="#2FE3FF" stopOpacity="0" />
              <Stop offset="0.28" stopColor="#2FE3FF" stopOpacity="0.6" />
              <Stop offset="0.6" stopColor="#7A8BFF" stopOpacity="0.5" />
              <Stop offset="1" stopColor="#FF5AD9" stopOpacity="0.55" />
            </SvgLinearGradient>
            <SvgLinearGradient id={id('road')} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#0E1526" />
              <Stop offset="1" stopColor="#070B14" />
            </SvgLinearGradient>
            <RadialGradient id={id('glowA')} cx="0.5" cy="0.5" r="0.5">
              <Stop offset="0" stopColor={carA.color} stopOpacity="0.42" />
              <Stop offset="0.6" stopColor={carA.color} stopOpacity="0.12" />
              <Stop offset="1" stopColor={carA.color} stopOpacity="0" />
            </RadialGradient>
            <RadialGradient id={id('glowB')} cx="0.5" cy="0.5" r="0.5">
              <Stop offset="0" stopColor={carB.color} stopOpacity="0.42" />
              <Stop offset="0.6" stopColor={carB.color} stopOpacity="0.12" />
              <Stop offset="1" stopColor={carB.color} stopOpacity="0" />
            </RadialGradient>
          </Defs>

          {/* night sky */}
          <Rect x={0} y={0} width={STAGE_W} height={ROAD_TOP} fill={url('sky')} />
          <Rect x={0} y={0} width={STAGE_W} height={ROAD_TOP} fill={url('skyBloom')} />
          {STARS.map((star, i) => (
            <Circle
              key={`star-${i}`}
              cx={star.x}
              cy={star.y}
              r={star.r}
              fill="#DDF3FF"
              opacity={star.o}
            />
          ))}
          {SKYLINE.map((b, i) => (
            <Rect
              key={`bld-${i}`}
              x={b.x}
              y={ROAD_TOP - b.h}
              width={b.w}
              height={b.h}
              fill="#0C1530"
            />
          ))}

          {/* horizon light */}
          <Rect x={0} y={ROAD_TOP - 7} width={STAGE_W} height={14} fill={url('horizon')} opacity={0.28} />
          <Rect x={0} y={ROAD_TOP - 1} width={STAGE_W} height={2} fill={url('horizon')} />

          {/* road bed */}
          <Rect x={0} y={ROAD_TOP} width={STAGE_W} height={STAGE_H - ROAD_TOP} fill={url('road')} />
          {[132, 196, 260, 324, 388].map((x) => (
            <Line
              key={`grid-${x}`}
              x1={x}
              y1={ROAD_TOP}
              x2={x}
              y2={STAGE_H}
              stroke={colors.cyan}
              strokeOpacity={0.05}
              strokeWidth={1}
            />
          ))}

          {/* lane edges + divider */}
          <Line
            x1={0}
            y1={ROAD_TOP + 1}
            x2={STAGE_W}
            y2={ROAD_TOP + 1}
            stroke={url('horizon')}
            strokeWidth={1.6}
            opacity={0.7}
          />
          <Line
            x1={0}
            y1={LANE_DIVIDER}
            x2={STAGE_W}
            y2={LANE_DIVIDER}
            stroke="#3E4F76"
            strokeWidth={1.4}
            strokeDasharray="16 12"
            opacity={0.85}
          />
          <Line
            x1={0}
            y1={STAGE_H - 1.5}
            x2={STAGE_W}
            y2={STAGE_H - 1.5}
            stroke={colors.magenta}
            strokeWidth={1.6}
            opacity={0.4}
          />

          {/* distance ticks on the kerb */}
          {[150, 206, 262, 318, 374].map((x) => (
            <Line
              key={`tick-${x}`}
              x1={x}
              y1={STAGE_H - 12}
              x2={x}
              y2={STAGE_H - 2}
              stroke={colors.amber}
              strokeOpacity={0.55}
              strokeWidth={1.6}
            />
          ))}

          {/* start line */}
          <Line
            x1={101}
            y1={ROAD_TOP + 2}
            x2={101}
            y2={STAGE_H - 2}
            stroke={colors.amber}
            strokeWidth={1.8}
            strokeDasharray="5 5"
            opacity={0.6}
          />

          {/* drag tree */}
          <Line
            x1={88}
            y1={106}
            x2={88}
            y2={STAGE_H - 5}
            stroke="#2C3A58"
            strokeWidth={3}
            strokeLinecap="round"
          />
          <Rect x={81} y={STAGE_H - 8} width={14} height={4} rx={2} fill="#2C3A58" />
          <Rect
            x={78}
            y={68}
            width={20}
            height={40}
            rx={6}
            fill="#0A0F1E"
            stroke="#36466A"
            strokeWidth={1.2}
          />
          <Circle cx={88} cy={78} r={8} fill={colors.amber} opacity={0.18} />
          <Circle cx={88} cy={78} r={3.8} fill={colors.amber} />
          <Circle cx={88} cy={88} r={8} fill={colors.amber} opacity={0.14} />
          <Circle cx={88} cy={88} r={3.8} fill={colors.amber} opacity={0.75} />
          <Circle cx={88} cy={98} r={3.8} fill={colors.success} opacity={0.35} />

          {/* cars */}
          <StageCar top={CAR_TOP_A} color={carA.color} glowFill={url('glowA')} />
          <StageCar top={CAR_TOP_B} color={carB.color} glowFill={url('glowB')} />
        </Svg>
      ) : null}

      {frameW > 0 ? (
        <>
          <LaneOverlay car={carA} top={laneTopA} height={laneHeight} />
          <LaneOverlay car={carB} top={laneTopB} height={laneHeight} />
        </>
      ) : null}
    </View>
  );
}

/* ========================================================================== */
/*  Styles                                                                    */
/* ========================================================================== */

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: {
    width: '100%',
    maxWidth: MAX_CONTENT,
    alignSelf: 'center',
  },
  columns: {
    gap: spacing.xl,
  },
  columnsWide: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: COLUMN_GAP,
  },
  mainCol: {
    gap: 26,
    minWidth: 0,
  },
  mainColWide: {
    flex: 1,
  },
  stageCol: {
    width: '100%',
  },
  stageColWide: {
    flexShrink: 0,
    // Web-only progressive enhancement: the staging panel rides along as the
    // form scrolls. Native keeps it in normal flow.
    ...(Platform.OS === 'web'
      ? ({ position: 'sticky', top: 24, alignSelf: 'flex-start' } as unknown as ViewStyle)
      : null),
  },
  pressed: {
    opacity: 0.82,
  },

  /* ---- Brand + hero ---- */
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
  },
  brandTextCol: {
    gap: 3,
    flexShrink: 1,
  },
  wordmark: {
    fontFamily: fonts.display,
    fontSize: 27,
    lineHeight: 30,
    letterSpacing: 3.4,
    color: colors.text,
  },
  wordmarkAccent: {
    color: colors.accent,
  },
  brandSub: {
    fontFamily: fonts.heading,
    fontSize: 9.5,
    lineHeight: 13,
    letterSpacing: 2.1,
    color: colors.textDim,
  },
  hero: {
    gap: 12,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  eyebrowLine: {
    width: 22,
    height: 2,
    borderRadius: 1,
    backgroundColor: colors.amber,
  },
  eyebrow: {
    fontFamily: fonts.heading,
    fontSize: 10.5,
    lineHeight: 14,
    letterSpacing: 1.9,
    color: colors.amber,
  },
  heroTitle: {
    fontFamily: fonts.display,
    color: colors.text,
    letterSpacing: -0.6,
  },
  heroTitleLg: {
    fontSize: 46,
    lineHeight: 50,
  },
  heroTitleMd: {
    fontSize: 37,
    lineHeight: 42,
    letterSpacing: -0.6,
  },
  heroTitleSm: {
    fontSize: 31,
    lineHeight: 36,
    letterSpacing: -0.4,
  },
  heroTitleAccent: {
    color: colors.accent,
  },
  heroCopy: {
    ...type.body,
    fontSize: 15,
    lineHeight: 23,
    color: colors.textMuted,
    maxWidth: 540,
  },

  /* ---- Sections ---- */
  section: {
    gap: 12,
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  sectionIndex: {
    fontFamily: fonts.monoBold,
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 1,
    color: colors.accent,
  },
  sectionTitle: {
    fontFamily: fonts.display,
    fontSize: 13,
    lineHeight: 16,
    letterSpacing: 2.1,
    color: colors.text,
  },
  sectionRule: {
    flex: 1,
    height: 1,
    minWidth: 12,
    backgroundColor: colors.border,
  },
  sectionHint: {
    fontFamily: fonts.heading,
    fontSize: 9.5,
    lineHeight: 13,
    letterSpacing: 1.4,
    color: colors.textDim,
  },

  /* ---- Mode selector ---- */
  modeRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  modeCell: {
    flex: 1,
    minHeight: 72,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: 13,
    paddingVertical: 12,
    justifyContent: 'space-between',
    gap: 8,
    cursor: 'pointer',
  },
  modeCellCompact: {
    paddingHorizontal: 11,
    paddingVertical: 11,
    minHeight: 68,
    gap: 6,
  },
  modeCellMicro: {
    paddingHorizontal: 8,
    paddingVertical: 10,
    minHeight: 64,
  },
  modeCellActive: {
    borderColor: colors.accent,
    backgroundColor: colors.surfaceActive,
  },
  modeFill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: radius.lg - 1,
  },
  modeHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  modeTitle: {
    fontFamily: fonts.monoBold,
    fontSize: 17,
    lineHeight: 22,
    letterSpacing: -0.3,
    color: colors.textMuted,
    flexShrink: 1,
  },
  modeTitleCompact: {
    fontSize: 15.5,
    lineHeight: 20,
    letterSpacing: -0.4,
    paddingRight: 15,
  },
  modeTitleMicro: {
    fontSize: 14,
    lineHeight: 18,
    letterSpacing: -0.5,
    paddingRight: 13,
  },
  modeTitleActive: {
    color: colors.text,
  },
  modeDetail: {
    fontFamily: fonts.heading,
    fontSize: 10,
    lineHeight: 13,
    letterSpacing: 1.5,
    color: colors.textDim,
  },
  modeDetailCompact: {
    fontSize: 9.5,
    lineHeight: 13,
    letterSpacing: 1,
  },
  modeDetailMicro: {
    fontSize: 8.5,
    letterSpacing: 0.4,
  },
  modeDetailActive: {
    color: colors.accent,
  },
  radioDot: {
    width: 15,
    height: 15,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioDotCompact: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 1.2,
  },
  radioDotActive: {
    borderColor: colors.accent,
  },
  radioDotCore: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.accent,
  },
  radioDotCoreCompact: {
    width: 5,
    height: 5,
    borderRadius: 3,
  },

  /* ---- Custom window ---- */
  customCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: 14,
  },
  unitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    flexWrap: 'wrap',
  },
  unitLabel: {
    marginBottom: 0,
  },
  unitToggle: {
    flexDirection: 'row',
    backgroundColor: colors.background,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 3,
    gap: 2,
  },
  unitCell: {
    minHeight: 38,
    paddingHorizontal: 18,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    cursor: 'pointer',
  },
  unitCellActive: {
    ...glow.cyan,
  },
  unitFill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: radius.pill,
  },
  unitText: {
    fontFamily: fonts.heading,
    fontSize: 13,
    lineHeight: 17,
    letterSpacing: 0.4,
    color: colors.textMuted,
  },
  unitTextActive: {
    fontFamily: fonts.display,
    color: '#05070D',
  },
  speedRow: {
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'flex-start',
  },

  /* ---- Cars ---- */
  carRow: {
    gap: spacing.md,
  },
  carRowWide: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  carCard: {
    flex: 1,
    minWidth: 0,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: 13,
    overflow: 'hidden',
  },
  carCardSheen: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 64,
  },
  carCardAccent: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 2,
    opacity: 0.85,
  },
  carCardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    minHeight: 24,
  },
  carIdGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  carColorBar: {
    width: 4,
    height: 18,
    borderRadius: 2,
  },
  carIdText: {
    fontFamily: fonts.display,
    fontSize: 13,
    lineHeight: 17,
    letterSpacing: 2.2,
    color: colors.text,
  },

  /* ---- Fields ---- */
  field: {
    flex: 1,
    minWidth: 0,
  },
  fieldLabel: {
    marginBottom: 5,
    fontSize: 10.5,
    letterSpacing: 1.25,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 46,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 13,
  },
  inputWrapTime: {
    minHeight: 58,
    paddingHorizontal: 15,
  },
  inputWrapFocused: {
    borderColor: colors.accent,
    backgroundColor: '#101827',
    boxShadow: '0 0 0 3px rgba(47, 227, 255, 0.14)',
  },
  inputWrapError: {
    borderColor: colors.danger,
    backgroundColor: 'rgba(255, 100, 120, 0.06)',
  },
  inputWrapWarning: {
    borderColor: 'rgba(255, 182, 39, 0.6)',
  },
  input: {
    flex: 1,
    minWidth: 0,
    // The wrapper renders its own focus ring; suppress the browser's UA ring.
    outlineStyle: 'solid',
    outlineWidth: 0,
    paddingVertical: 12,
    paddingHorizontal: 0,
    margin: 0,
    fontFamily: fonts.heading,
    fontSize: 15,
    lineHeight: 20,
    letterSpacing: 0.2,
    color: colors.text,
    backgroundColor: 'transparent',
  },
  inputTime: {
    fontFamily: fonts.monoBold,
    fontSize: 25,
    lineHeight: 30,
    letterSpacing: -0.3,
    paddingVertical: 13,
  },
  inputSuffix: {
    fontFamily: fonts.mono,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textDim,
    marginLeft: 8,
  },
  errorText: {
    ...type.caption,
    color: colors.danger,
    marginTop: 5,
    lineHeight: 17,
  },
  warningText: {
    ...type.caption,
    color: colors.amber,
    marginTop: 5,
    lineHeight: 17,
  },

  /* ---- Colour swatches ---- */
  colourHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  hexText: {
    fontFamily: fonts.mono,
    fontSize: 10.5,
    lineHeight: 14,
    letterSpacing: 0.6,
    color: colors.textDim,
  },
  swatchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  swatchCell: {
    flex: 1,
    maxWidth: 40,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
  },
  swatchRing: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1.5,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  swatchDotActive: {
    width: 18,
    height: 18,
    borderRadius: 9,
  },

  /* ---- Rules ---- */
  rules: {
    gap: 10,
    backgroundColor: 'rgba(255, 182, 39, 0.045)',
    borderWidth: 1,
    borderColor: 'rgba(255, 182, 39, 0.18)',
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  rulesText: {
    ...type.caption,
    color: colors.textMuted,
    lineHeight: 20,
  },

  /* ---- Staging panel ---- */
  panelShell: {
    borderRadius: radius.xxl + 2,
    ...glow.card,
  },
  panelBorder: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: radius.xxl + 2,
  },
  panelBody: {
    borderRadius: radius.xxl + 1,
    padding: 18,
    gap: 15,
  },
  panelHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: 2,
  },
  panelHeadLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    flexShrink: 1,
  },
  liveDot: {
    width: 15,
    height: 15,
    borderRadius: 8,
    backgroundColor: colors.amberWash,
    alignItems: 'center',
    justifyContent: 'center',
  },
  liveDotCore: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.amber,
    ...glow.amber,
  },
  panelTitle: {
    fontFamily: fonts.display,
    fontSize: 12.5,
    lineHeight: 16,
    letterSpacing: 2.4,
    color: colors.text,
  },
  panelTag: {
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: 'rgba(47, 227, 255, 0.34)',
    backgroundColor: colors.accentWash,
    paddingHorizontal: 10,
    paddingVertical: 4,
    flexShrink: 0,
  },
  panelTagText: {
    fontFamily: fonts.mono,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.6,
    color: colors.accent,
  },

  /* ---- Staging frame ---- */
  stageFrame: {
    width: '100%',
    aspectRatio: STAGE_W / STAGE_H,
    borderRadius: radius.xl,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(130, 150, 200, 0.22)',
    backgroundColor: '#080C16',
  },
  laneOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 10,
    paddingRight: 12,
  },
  laneBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: 'rgba(6, 8, 14, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  laneBadgeText: {
    fontFamily: fonts.monoBold,
    fontSize: 11,
    lineHeight: 14,
  },
  laneInfo: {
    alignItems: 'flex-end',
    maxWidth: '54%',
    gap: 1,
  },
  laneName: {
    fontFamily: fonts.heading,
    fontSize: 10.5,
    lineHeight: 14,
    letterSpacing: 1.3,
    textTransform: 'uppercase',
    textShadowColor: 'rgba(4, 6, 12, 0.95)',
    textShadowRadius: 6,
    maxWidth: '100%',
  },
  laneTimeRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 3,
  },
  laneTime: {
    fontFamily: fonts.monoBold,
    fontSize: 22,
    lineHeight: 26,
    letterSpacing: -0.6,
    fontVariant: ['tabular-nums'],
    color: colors.text,
    textShadowColor: 'rgba(4, 6, 12, 0.95)',
    textShadowRadius: 8,
  },
  laneTimeEmpty: {
    color: colors.textDim,
  },
  laneTimeUnit: {
    fontFamily: fonts.mono,
    fontSize: 11,
    lineHeight: 14,
    color: colors.textDim,
  },
  /* ---- Summary ---- */
  summaryBox: {
    backgroundColor: 'rgba(5, 8, 15, 0.62)',
    borderWidth: 1,
    borderColor: 'rgba(130, 150, 200, 0.16)',
    borderRadius: radius.lg + 2,
    padding: 14,
    gap: 8,
  },
  summaryTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  summaryKicker: {
    fontFamily: fonts.heading,
    fontSize: 10,
    lineHeight: 13,
    letterSpacing: 1.7,
    color: colors.textDim,
  },
  summaryKickerReady: {
    color: colors.success,
  },
  summaryPip: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.borderStrong,
  },
  summaryPipReady: {
    backgroundColor: colors.success,
    ...glow.cyan,
  },
  summaryTitle: {
    fontFamily: fonts.display,
    fontSize: 20,
    lineHeight: 26,
    letterSpacing: -0.1,
    color: colors.text,
  },
  summaryVs: {
    color: colors.accent,
  },
  summaryLine: {
    fontFamily: fonts.mono,
    fontSize: 12.5,
    lineHeight: 19,
    fontVariant: ['tabular-nums'],
    color: colors.textMuted,
  },
  summaryPlaceholder: {
    ...type.caption,
    fontSize: 13,
    lineHeight: 19,
    color: colors.textMuted,
  },
  checkRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  checkPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(255,255,255,0.025)',
    maxWidth: '100%',
  },
  checkPillOk: {
    borderColor: 'rgba(62, 240, 168, 0.32)',
    backgroundColor: colors.successWash,
  },
  checkDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.borderStrong,
  },
  checkDotOk: {
    backgroundColor: colors.success,
  },
  checkText: {
    fontFamily: fonts.heading,
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 0.3,
    color: colors.textDim,
    maxWidth: 130,
  },
  checkTextOk: {
    color: colors.success,
  },

  /* ---- CTA + notes ---- */
  cta: {
    marginTop: 2,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.dangerWash,
    borderWidth: 1,
    borderColor: 'rgba(255, 100, 120, 0.32)',
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  errorBannerDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.danger,
  },
  errorBannerText: {
    ...type.caption,
    color: colors.danger,
    textAlign: 'center',
  },
  microcopy: {
    ...type.caption,
    fontSize: 11.5,
    lineHeight: 16,
    color: colors.textDim,
    textAlign: 'center',
    paddingHorizontal: 6,
  },
});
