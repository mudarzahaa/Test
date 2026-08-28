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

  const controller = useRaceController(race, reducedMotion);
  const { status, telemetry, values } = controller;

  const horizontalPadding = spacing.lg;
  const viewWidth = Math.max(
    width - horizontalPadding * 2 - insets.left - insets.right,
    120,
  );
  // Landscape gets a taller stage relative to the screen; portrait keeps room
  // for the telemetry and results below.
  const viewHeight = landscape
    ? Math.max(Math.min(height * 0.44, 300), 150)
    : Math.max(Math.min(height * 0.26, 260), 150);

  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={[
        styles.content,
        {
          paddingTop: insets.top + spacing.sm,
          paddingBottom: insets.bottom + spacing.xxl,
          paddingLeft: horizontalPadding + insets.left,
          paddingRight: horizontalPadding + insets.right,
        },
      ]}
    >
      <View style={styles.topBar}>
        <Button title="‹ Setup" variant="ghost" onPress={onBack} style={styles.backButton} />
        <View style={styles.clock}>
          <Text style={styles.clockValue}>
            {formatTime(telemetry.t)}
            <Text style={styles.clockTotal}> / {formatTime(race.durationSeconds)}</Text>
          </Text>
        </View>
      </View>

      <RaceView
        values={values}
        carA={race.cars.A.spec}
        carB={race.cars.B.spec}
        width={viewWidth}
        height={viewHeight}
        reducedMotion={reducedMotion}
      />

      <View style={styles.controls}>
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
        <Chip text="REDUCED MOTION — ANIMATION OFF, CALCULATION UNCHANGED" tone="neutral" />
      )}

      <Telemetry
        state={telemetry}
        carA={race.cars.A.spec}
        carB={race.cars.B.spec}
        unit={unit}
        landscape={landscape}
      />

      <View style={styles.resultsHeader}>
        <Text style={styles.resultsTitle}>Results</Text>
        {status !== 'finished' && (
          <Text style={styles.resultsHint}>Final values, available before playback ends.</Text>
        )}
      </View>

      <Results race={race} unit={unit} landscape={landscape} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: {
    gap: spacing.md,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backButton: {
    paddingHorizontal: spacing.md,
  },
  clock: {
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  clockValue: {
    ...type.value,
    color: colors.text,
  },
  clockTotal: {
    ...type.caption,
    color: colors.textDim,
  },
  controls: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  controlButton: {
    flex: 1,
  },
  resultsHeader: {
    marginTop: spacing.sm,
    gap: 2,
  },
  resultsTitle: {
    ...type.title,
    color: colors.text,
  },
  resultsHint: {
    ...type.caption,
    color: colors.textDim,
  },
});
