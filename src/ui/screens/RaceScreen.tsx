/**
 * The race screen: animation, live telemetry, controls and results.
 *
 * Controls are exactly Start, Pause/Resume and Replay - no scrubber, no speed
 * selector. Playback is always 1x real time.
 *
 * The layout switches on width rather than on an orientation API, so it also
 * adapts to tablets and split-screen. In landscape the race view takes the full
 * width and the results sit beside the telemetry.
 */
import React from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeepAwake } from 'expo-keep-awake';
import type { RaceResult } from '../../core/physics/race';
import type { SpeedUnit } from '../../core/types';
import { formatTime } from '../../core/format';
import { useRaceController } from '../../state/useRaceController';
import { colors, radius, spacing, type } from '../theme';
import { Button, Chip } from '../components/Primitives';
import { RaceView } from '../components/RaceView';
import { Telemetry } from '../components/Telemetry';
import { Results } from '../components/Results';

/** Widest the race column grows on large screens (desktop web and tablets). */
const RACE_CONTENT_MAX_WIDTH = 1120;

/** Horizontal gutter between the content column edge and its padding. */
const HORIZONTAL_PADDING = spacing.lg;

/** Adds an alpha channel to a #rgb / #rrggbb theme colour; passes other values through. */
function withAlpha(hex: string, alpha: number): string {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return hex;
  let h = match[1];
  if (h.length === 3) {
    h = h
      .split('')
      .map((c) => c + c)
      .join('');
  }
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

interface Props {
  race: RaceResult;
  unit: SpeedUnit;
  reducedMotion: boolean;
  onBack: () => void;
}

export function RaceScreen({ race, unit, reducedMotion, onBack }: Props): React.ReactElement {
  // Keep the screen on: a 30 s race must not be interrupted by an auto-lock.
  useKeepAwake();

  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const landscape = width > height;
  const compact = width < 600;
  const showBrandCopy = width >= 380;

  const controller = useRaceController(race, reducedMotion);
  const { status, telemetry, values } = controller;

  // The content column is capped so it stays comfortable on desktop and
  // tablet widths; the stage must use the capped width, not the raw window.
  const viewWidth = Math.max(
    Math.min(width, RACE_CONTENT_MAX_WIDTH) - HORIZONTAL_PADDING * 2 - insets.left - insets.right,
    120,
  );
  // Landscape gets a taller, cinematic stage relative to the screen; portrait
  // keeps room for the telemetry and results below.
  const viewHeight = landscape
    ? Math.max(Math.min(height * 0.5, 420), 190)
    : Math.max(Math.min(height * 0.3, 300), 170);

  const statusMeta =
    status === 'running'
      ? { label: 'LIVE', color: colors.accent }
      : status === 'paused'
        ? { label: 'PAUSED', color: colors.amber }
        : status === 'finished'
          ? { label: 'FINAL', color: colors.success }
          : { label: 'STANDBY', color: colors.textMuted };

  return (
    <View style={styles.root}>
      {/* Night-race backdrop: deep gradient with warm and cool ambient washes. */}
      <LinearGradient
        pointerEvents="none"
        colors={['#05060B', colors.background, '#0A0D18']}
        locations={[0, 0.42, 1]}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(255, 90, 217, 0.09)', 'rgba(255, 90, 217, 0)']}
        style={styles.backdropTop}
      />
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(47, 227, 255, 0)', 'rgba(47, 227, 255, 0.06)']}
        style={styles.backdropBottom}
      />

      <ScrollView
        style={styles.flex}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top + spacing.sm,
            paddingBottom: insets.bottom + spacing.xxl,
            paddingLeft: HORIZONTAL_PADDING + insets.left,
            paddingRight: HORIZONTAL_PADDING + insets.right,
          },
        ]}
      >
        {/* Slim broadcast top bar: back, brand mark, status and clock. */}
        <View style={[styles.topBar, compact && styles.topBarCompact]}>
          <View style={styles.topLeft}>
            <Button title="‹ Setup" variant="ghost" onPress={onBack} style={styles.backButton} />
            <View style={styles.brand}>
              <LinearGradient
                colors={[colors.amber, colors.accent]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={[styles.brandMark, compact && styles.brandMarkCompact]}
              >
                <Text style={[styles.brandMarkText, compact && styles.brandMarkTextCompact]}>
                  RG
                </Text>
              </LinearGradient>
              {showBrandCopy && (
                <View style={styles.brandCopy}>
                  <Text
                    style={[styles.brandName, compact && styles.brandNameCompact]}
                    numberOfLines={1}
                  >
                    RACE<Text style={styles.brandNameAccent}>GAP</Text>
                  </Text>
                  {!compact && <Text style={styles.brandTagline}>NIGHT TELEMETRY</Text>}
                </View>
              )}
            </View>
          </View>

          <View style={styles.topRight}>
            {!compact && (
              <View
                style={[styles.statusChip, { borderColor: withAlpha(statusMeta.color, 0.42) }]}
              >
                <View
                  style={[
                    styles.statusDot,
                    {
                      backgroundColor: statusMeta.color,
                      boxShadow: `0 0 9px ${withAlpha(statusMeta.color, 0.9)}`,
                    },
                  ]}
                />
                <Text style={[styles.statusText, { color: statusMeta.color }]}>
                  {statusMeta.label}
                </Text>
                <Text style={styles.statusSpeed}>1×</Text>
              </View>
            )}
            <View style={[styles.clock, compact && styles.clockCompact]}>
              {!compact && <Text style={styles.clockCaption}>ELAPSED</Text>}
              <Text
                style={[styles.clockValue, compact && styles.clockValueCompact]}
                numberOfLines={1}
              >
                {formatTime(telemetry.t)}
                <Text style={styles.clockTotal}> / {formatTime(race.durationSeconds)}</Text>
              </Text>
            </View>
          </View>
        </View>

        {/* Cinematic stage. */}
        <View style={[styles.stageShell, { width: viewWidth }]}>
          <RaceView
            values={values}
            carA={race.cars.A.spec}
            carB={race.cars.B.spec}
            width={viewWidth}
            height={viewHeight}
            reducedMotion={reducedMotion}
          />
          <View pointerEvents="none" style={styles.stageCorners}>
            <View style={[styles.corner, styles.cornerTopLeft]} />
            <View style={[styles.corner, styles.cornerTopRight]} />
            <View style={[styles.corner, styles.cornerBottomLeft]} />
            <View style={[styles.corner, styles.cornerBottomRight]} />
          </View>
        </View>

        {/* Playback controls - the only controls on this screen. */}
        <View style={styles.controlsBar}>
          {status === 'idle' && (
            <Button
              title={reducedMotion ? 'Calculate' : 'Start'}
              onPress={controller.start}
              style={styles.controlButton}
            />
          )}
          {(status === 'running' || status === 'paused') && (
            <Button
              title={status === 'running' ? 'Pause' : 'Resume'}
              variant="secondary"
              onPress={controller.togglePause}
              style={styles.controlButton}
            />
          )}
          {status !== 'idle' && (
            <Button
              title="Replay"
              variant={status === 'finished' ? 'primary' : 'ghost'}
              onPress={controller.replay}
              style={styles.controlButton}
            />
          )}
        </View>

        {reducedMotion && (
          <View style={styles.chipCenter}>
            <View>
              <Chip
                text="REDUCED MOTION — ANIMATION OFF, CALCULATION UNCHANGED"
                tone="neutral"
              />
            </View>
          </View>
        )}

        {/* Live telemetry. */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <View style={styles.sectionTitleRow}>
              <View
                style={[
                  styles.sectionTick,
                  {
                    backgroundColor: colors.amber,
                    boxShadow: `0 0 8px ${withAlpha(colors.amber, 0.7)}`,
                  },
                ]}
              />
              <Text style={styles.sectionLabel}>LIVE TELEMETRY</Text>
            </View>
            <Text style={styles.sectionMeta}>1× REAL TIME</Text>
          </View>
          <Telemetry
            state={telemetry}
            carA={race.cars.A.spec}
            carB={race.cars.B.spec}
            unit={unit}
            landscape={landscape}
          />
        </View>

        {/* Results. */}
        <View style={styles.section}>
          <View style={styles.resultsHeader}>
            <View style={styles.sectionTitleRow}>
              <View
                style={[
                  styles.sectionTick,
                  {
                    backgroundColor: colors.accent,
                    boxShadow: `0 0 8px ${withAlpha(colors.accent, 0.7)}`,
                  },
                ]}
              />
              <Text style={styles.resultsTitle}>Results</Text>
            </View>
            {status !== 'finished' && (
              <Text style={styles.resultsHint}>Final values, available before playback ends.</Text>
            )}
          </View>
          <Results race={race} unit={unit} landscape={landscape} />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  flex: { flex: 1 },
  backdropTop: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: 360,
  },
  backdropBottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 420,
  },
  content: {
    gap: spacing.md,
    width: '100%',
    maxWidth: RACE_CONTENT_MAX_WIDTH,
    alignSelf: 'center',
  },

  // Top bar
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    backgroundColor: 'rgba(14, 16, 21, 0.82)',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    boxShadow: '0 12px 32px rgba(0, 0, 0, 0.35)',
  },
  topBarCompact: {
    paddingHorizontal: 5,
    paddingVertical: 4,
    gap: spacing.xs,
  },
  topLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexShrink: 1,
    minWidth: 0,
  },
  backButton: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    minHeight: 44,
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexShrink: 1,
    minWidth: 0,
  },
  brandMark: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 0 16px rgba(255, 176, 32, 0.35)',
  },
  brandMarkCompact: {
    width: 26,
    height: 26,
    borderRadius: 8,
  },
  brandMarkText: {
    ...type.readoutSmall,
    fontSize: 11,
    lineHeight: 13,
    letterSpacing: 0.2,
    color: '#0A0B0D',
  },
  brandMarkTextCompact: {
    fontSize: 10,
  },
  brandCopy: {
    minWidth: 0,
    justifyContent: 'center',
  },
  brandName: {
    ...type.title,
    fontSize: 16,
    letterSpacing: 2.4,
    color: colors.text,
  },
  brandNameCompact: {
    fontSize: 14,
    letterSpacing: 1.6,
  },
  brandNameAccent: {
    color: colors.amber,
  },
  brandTagline: {
    ...type.micro,
    fontSize: 9,
    letterSpacing: 1.8,
    color: colors.textDim,
    marginTop: -1,
  },
  topRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexShrink: 0,
  },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(10, 12, 16, 0.7)',
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusText: {
    ...type.micro,
    fontSize: 10,
    letterSpacing: 1.4,
  },
  statusSpeed: {
    ...type.value,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.4,
    color: colors.textDim,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: colors.border,
    paddingLeft: 6,
  },
  clock: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing.sm,
    backgroundColor: 'rgba(8, 10, 14, 0.88)',
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    boxShadow: '0 0 24px rgba(255, 176, 32, 0.08)',
  },
  clockCompact: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
  },
  clockCaption: {
    ...type.micro,
    fontSize: 9,
    letterSpacing: 1.4,
    color: colors.amber,
  },
  clockValue: {
    ...type.readoutSmall,
    fontSize: 18,
    lineHeight: 24,
    letterSpacing: 0.2,
    color: colors.text,
  },
  clockValueCompact: {
    fontSize: 14,
    lineHeight: 19,
    letterSpacing: 0,
  },
  clockTotal: {
    ...type.value,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0,
    color: colors.textDim,
  },

  // Stage
  stageShell: {
    alignSelf: 'center',
    borderRadius: radius.lg,
    boxShadow: '0 0 38px rgba(255, 176, 32, 0.14), 0 20px 50px rgba(0, 0, 0, 0.5)',
  },
  stageCorners: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
  },
  corner: {
    position: 'absolute',
    width: 14,
    height: 14,
    borderColor: 'rgba(255, 255, 255, 0.28)',
  },
  cornerTopLeft: {
    top: 10,
    left: 10,
    borderTopWidth: 2,
    borderLeftWidth: 2,
    borderTopLeftRadius: 4,
  },
  cornerTopRight: {
    top: 10,
    right: 10,
    borderTopWidth: 2,
    borderRightWidth: 2,
    borderTopRightRadius: 4,
  },
  cornerBottomLeft: {
    bottom: 10,
    left: 10,
    borderBottomWidth: 2,
    borderLeftWidth: 2,
    borderBottomLeftRadius: 4,
  },
  cornerBottomRight: {
    bottom: 10,
    right: 10,
    borderBottomWidth: 2,
    borderRightWidth: 2,
    borderBottomRightRadius: 4,
  },

  // Controls
  controlsBar: {
    flexDirection: 'row',
    gap: spacing.sm,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
    padding: 6,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'rgba(16, 18, 22, 0.78)',
    boxShadow: '0 12px 32px rgba(0, 0, 0, 0.4)',
  },
  controlButton: {
    flex: 1,
  },
  chipCenter: {
    alignItems: 'center',
  },

  // Sections
  section: {
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: 2,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexShrink: 1,
  },
  sectionTick: {
    width: 3,
    height: 13,
    borderRadius: 2,
  },
  sectionLabel: {
    ...type.label,
    fontSize: 11,
    letterSpacing: 1.8,
    color: colors.textMuted,
  },
  sectionMeta: {
    ...type.value,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 1,
    color: colors.textDim,
  },
  resultsHeader: {
    gap: 4,
    paddingHorizontal: 2,
  },
  resultsTitle: {
    ...type.title,
    fontSize: 20,
    letterSpacing: 0.6,
    color: colors.text,
  },
  resultsHint: {
    ...type.caption,
    color: colors.textDim,
    lineHeight: 17,
  },
});
