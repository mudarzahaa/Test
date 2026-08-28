/**
 * RaceGap - compares exactly two cars over one acceleration interval and
 * animates the real physical distance between them.
 *
 * Everything runs on-device: the reference datasets are bundled JSON and the
 * physics is local. There is no network call anywhere in the app, no account,
 * no analytics and no stored history.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo, StatusBar, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { DATASET_LIBRARY } from './src/core/curves/data';
import { buildRace, type RaceResult } from './src/core/physics/race';
import { windowToMs } from './src/core/units';
import type { SpeedUnit } from './src/core/types';
import type { ValidatedRaceInput } from './src/core/validation/inputs';
import { colors } from './src/ui/theme';
import { SetupScreen } from './src/ui/screens/SetupScreen';
import { RaceScreen } from './src/ui/screens/RaceScreen';

interface ActiveRace {
  race: RaceResult;
  unit: SpeedUnit;
}

export default function App(): React.ReactElement {
  const [active, setActive] = useState<ActiveRace | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);

  // Honour the system reduced-motion setting. It suppresses the travelling
  // animation only; the physics and the reported results are identical.
  useEffect(() => {
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (!cancelled) setReducedMotion(enabled);
      })
      .catch(() => {
        // A platform that cannot report the preference keeps animation on.
      });
    const subscription = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      setReducedMotion,
    );
    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, []);

  const handleStart = useCallback((value: ValidatedRaceInput) => {
    setActive({
      race: buildRace(DATASET_LIBRARY, {
        window: windowToMs(value.window),
        mode: value.mode === 'custom' ? undefined : value.mode,
        cars: value.cars,
      }),
      unit: value.window.unit,
    });
  }, []);

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <StatusBar barStyle="light-content" backgroundColor={colors.background} />
        <View style={styles.root}>
          {active ? (
            <RaceScreen
              race={active.race}
              unit={active.unit}
              reducedMotion={reducedMotion}
              onBack={() => setActive(null)}
            />
          ) : (
            <SetupScreen onStart={handleStart} />
          )}
        </View>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
});
