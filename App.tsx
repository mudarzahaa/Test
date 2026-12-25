/**
 * RaceGap - compares exactly two cars over one acceleration interval and
 * animates the real physical distance between them.
 *
 * Everything runs on-device: the reference datasets are bundled JSON and the
 * physics is local. There is no network call anywhere in the app, no account,
 * no analytics and no stored history.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  StatusBar,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useFonts } from 'expo-font';
import {
  ChakraPetch_400Regular,
  ChakraPetch_500Medium,
  ChakraPetch_600SemiBold,
  ChakraPetch_700Bold,
} from '@expo-google-fonts/chakra-petch';
import {
  JetBrainsMono_500Medium,
  JetBrainsMono_700Bold,
} from '@expo-google-fonts/jetbrains-mono';
import { DATASET_LIBRARY } from './src/core/curves/data';
import { buildRace, type RaceResult } from './src/core/physics/race';
import { windowToMs } from './src/core/units';
import type { SpeedUnit } from './src/core/types';
import type { ValidatedRaceInput } from './src/core/validation/inputs';
import { colors } from './src/ui/theme';
import { Backdrop } from './src/ui/components/Backdrop';
import { SetupScreen } from './src/ui/screens/SetupScreen';
import { RaceScreen } from './src/ui/screens/RaceScreen';

interface ActiveRace {
  race: RaceResult;
  unit: SpeedUnit;
}

type ScreenName = 'setup' | 'race';

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

/**
 * Web-only base CSS: dark form controls/scrollbars, and a visible cyan
 * keyboard focus ring for buttons and radios (the browser default ring is
 * near-black and vanishes on this palette). Mouse presses are unaffected —
 * `:focus-visible` only matches keyboard focus.
 */
const WEB_BASE_CSS = `
:root { color-scheme: dark; }
[role="button"]:focus-visible,
[role="radio"]:focus-visible {
  outline: 2px solid #2FE3FF !important;
  outline-offset: 3px !important;
}
`;

export default function App(): React.ReactElement {
  // Bundled fonts: Chakra Petch for display/labels/buttons, JetBrains Mono for
  // every numeral. Nothing renders until they are ready (or have failed, in
  // which case the web stacks fall back to system faces).
  const [fontsLoaded, fontError] = useFonts({
    ChakraPetch_400Regular,
    ChakraPetch_500Medium,
    ChakraPetch_600SemiBold,
    ChakraPetch_700Bold,
    JetBrainsMono_500Medium,
    JetBrainsMono_700Bold,
  });
  const fontsReady = fontsLoaded || !!fontError;

  const [active, setActive] = useState<ActiveRace | null>(null);
  const [shown, setShown] = useState<ScreenName>('setup');
  const [reducedMotion, setReducedMotion] = useState(false);

  // Screen transition: progress 1 = settled, 0 = hidden (faded + offset).
  const progress = useRef(new Animated.Value(1)).current;
  const transitioning = useRef(false);
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;

  // Honour the system reduced-motion setting. It suppresses the travelling
  // animation (and the screen cross-fade); the physics and the reported
  // results are identical.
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

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return undefined;
    const tag = document.createElement('style');
    tag.id = 'racegap-web-base';
    tag.textContent = WEB_BASE_CSS;
    document.head.appendChild(tag);
    return () => {
      tag.remove();
    };
  }, []);

  const transitionTo = useCallback(
    (next: ScreenName, swap: () => void) => {
      if (transitioning.current) return;
      if (reducedMotionRef.current) {
        swap();
        setShown(next);
        progress.setValue(1);
        return;
      }
      transitioning.current = true;
      Animated.timing(progress, {
        toValue: 0,
        duration: 150,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }).start(({ finished }) => {
        transitioning.current = false;
        if (!finished) return;
        swap();
        setShown(next);
        progress.setValue(0);
        Animated.timing(progress, {
          toValue: 1,
          duration: 340,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start();
      });
    },
    [progress],
  );

  const handleStart = useCallback(
    (value: ValidatedRaceInput) => {
      const next: ActiveRace = {
        race: buildRace(DATASET_LIBRARY, {
          window: windowToMs(value.window),
          mode: value.mode === 'custom' ? undefined : value.mode,
          cars: value.cars,
        }),
        unit: value.window.unit,
      };
      transitionTo('race', () => setActive(next));
    },
    [transitionTo],
  );

  const handleBack = useCallback(() => {
    transitionTo('setup', () => setActive(null));
  }, [transitionTo]);

  const translateY = useMemo(
    () =>
      progress.interpolate({
        inputRange: [0, 1],
        outputRange: [16, 0],
      }),
    [progress],
  );

  if (!fontsReady) {
    return (
      <View style={styles.loading}>
        <StatusBar barStyle="light-content" backgroundColor={colors.background} />
      </View>
    );
  }

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <StatusBar barStyle="light-content" backgroundColor={colors.background} />
        <View style={styles.root}>
          <Backdrop />
          <Animated.View
            style={[styles.screen, { opacity: progress, transform: [{ translateY }] }]}
          >
            {active && shown === 'race' ? (
              <RaceScreen
                race={active.race}
                unit={active.unit}
                reducedMotion={reducedMotion}
                onBack={handleBack}
              />
            ) : (
              <SetupScreen onStart={handleStart} />
            )}
          </Animated.View>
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
  screen: {
    flex: 1,
  },
  loading: {
    flex: 1,
    backgroundColor: colors.background,
  },
});
