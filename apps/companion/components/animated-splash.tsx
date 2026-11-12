/**
 * Animated splash overlay: the branded entrance shown on app launch.
 *
 * It picks up exactly where the native launch screen leaves off (white
 * background, Red Cross emblem in the centre, see `expo-splash-screen` in
 * `app.json`), so the hand-off from native to JS is invisible.
 *
 * Sequence:
 *  1. Emblem (0-500ms): springs from 0.85 to 1.0 scale while fading in.
 *  2. Title (350-900ms): app name, then the organisation name, rise into place.
 *  3. Waiting: while auth resolves, red rings ripple out from the emblem and an
 *     indeterminate bar runs along the bottom.
 *  4. Reveal (450ms): once the intro has played AND auth is ready, the overlay
 *     fades out and the emblem grows slightly, revealing the app beneath.
 *
 * Respects `useReducedMotion()`: everything renders in place, still, and the
 * overlay disappears as soon as auth is ready. Uses an absolute overlay (same
 * pattern as OfflineBanner) so it reserves no layout space.
 *
 * @see {@link file://./../app/_layout.tsx}
 */

import { useEffect, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as SplashScreen from "expo-splash-screen";

import HrcEmblem, {
  HRC_APP_NAME as APP_NAME,
  HRC_ORGANIZATION_NAME as ORGANIZATION_NAME,
  HRC_RED as BRAND_RED,
} from "@/components/brand/hrc-emblem";
import { useReducedMotion } from "@/lib/a11y";

// ── Colors ───────────────────────────────────────────────────────────────────
/** Must match the native splash `backgroundColor` in app.json. */
const SPLASH_BACKGROUND = "#FFFFFF";
const TITLE_COLOR = "#101828";
/** gray-500: WCAG AA 5.0:1 on white. */
const SUBTITLE_COLOR = "#576274";
const TRACK_COLOR = "#F2F4F7";

// ── Layout ───────────────────────────────────────────────────────────────────
const EMBLEM_SIZE = 132;
const PROGRESS_TRACK_WIDTH = 140;
const PROGRESS_BAR_WIDTH = 48;

// ── Timing (ms) ──────────────────────────────────────────────────────────────
const EMBLEM_DURATION = 500;
const TITLE_DELAY = 350;
const TITLE_DURATION = 450;
const SUBTITLE_STAGGER = 100;
const RIPPLE_DURATION = 1800;
const PROGRESS_DURATION = 1100;
const REVEAL_DURATION = 450;

type AnimatedSplashProps = {
  /** When true, auth state has resolved: trigger the reveal. */
  isReady: boolean;
  /** Called after the reveal animation finishes. Parent should unmount this component. */
  onComplete: () => void;
};

/**
 * Builds a looping ripple: a ring that grows from the emblem's edge and fades.
 *
 * @param value - Animated value driven from 0 to 1 on each cycle
 * @param delay - Start offset so two rings alternate instead of overlapping
 * @returns A looping animation; the caller starts and stops it
 */
function rippleLoop(value: Animated.Value, delay: number) {
  return Animated.loop(
    Animated.sequence([
      Animated.delay(delay),
      Animated.timing(value, {
        toValue: 1,
        duration: RIPPLE_DURATION,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(value, {
        toValue: 0,
        duration: 0,
        useNativeDriver: true,
      }),
    ])
  );
}

/**
 * Full-screen launch overlay with the HRC emblem, app name and a progress
 * indicator. See the file header for the animation sequence.
 */
export default function AnimatedSplash({
  isReady,
  onComplete,
}: AnimatedSplashProps) {
  const reduceMotion = useReducedMotion();
  const insets = useSafeAreaInsets();

  // ── Animated values ──────────────────────────────────────────────────────
  // why: the still (reduced-motion) frame and the end of the intro are the
  // same, so values start at their intro "from" state and are snapped to 1
  // when motion is reduced.
  const emblemIn = useRef(new Animated.Value(0)).current;
  const titleIn = useRef(new Animated.Value(0)).current;
  const subtitleIn = useRef(new Animated.Value(0)).current;
  const rippleA = useRef(new Animated.Value(0)).current;
  const rippleB = useRef(new Animated.Value(0)).current;
  const progress = useRef(new Animated.Value(0)).current;
  const reveal = useRef(new Animated.Value(0)).current;

  // Gates the reveal: the intro always plays in full before the overlay leaves.
  const [introComplete, setIntroComplete] = useState(false);
  const hasStartedReveal = useRef(false);

  // ── Intro + waiting loops: play on mount ────────────────────────────────
  useEffect(() => {
    // The overlay now covers the screen with the same frame as the native
    // launch screen, so hiding the native one shows no change.
    SplashScreen.hideAsync().catch(() => {});

    if (reduceMotion) {
      emblemIn.setValue(1);
      titleIn.setValue(1);
      subtitleIn.setValue(1);
      setIntroComplete(true);
      return;
    }

    const intro = Animated.parallel([
      Animated.spring(emblemIn, {
        toValue: 1,
        friction: 6,
        tension: 60,
        useNativeDriver: true,
      }),
      Animated.sequence([
        Animated.delay(TITLE_DELAY),
        Animated.stagger(SUBTITLE_STAGGER, [
          Animated.timing(titleIn, {
            toValue: 1,
            duration: TITLE_DURATION,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.timing(subtitleIn, {
            toValue: 1,
            duration: TITLE_DURATION,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ]),
      ]),
    ]);

    const waiting = Animated.parallel([
      rippleLoop(rippleA, EMBLEM_DURATION),
      rippleLoop(rippleB, EMBLEM_DURATION + RIPPLE_DURATION / 2),
      Animated.loop(
        Animated.timing(progress, {
          toValue: 1,
          duration: PROGRESS_DURATION,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        })
      ),
    ]);

    intro.start(() => setIntroComplete(true));
    waiting.start();

    return () => {
      intro.stop();
      waiting.stop();
    };
    // why: animation values from useRef (Animated.Value) are stable; listing them adds
    // noise without changing behavior
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduceMotion]);

  // ── Reveal (after intro + auth ready) ───────────────────────────────────
  useEffect(() => {
    if (!introComplete || !isReady || hasStartedReveal.current) return;
    hasStartedReveal.current = true;

    if (reduceMotion) {
      onComplete();
      return;
    }

    Animated.timing(reveal, {
      toValue: 1,
      duration: REVEAL_DURATION,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(() => {
      onComplete();
    });
    // why: animation values are stable refs; onComplete is invoked once on reveal end
    // and including it would defeat the hasStartedReveal guard
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [introComplete, isReady, reduceMotion]);

  // ── Derived styles ───────────────────────────────────────────────────────
  const emblemStyle = {
    opacity: emblemIn,
    transform: [
      {
        scale: Animated.multiply(
          emblemIn.interpolate({
            inputRange: [0, 1],
            outputRange: [0.85, 1],
          }),
          reveal.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] })
        ),
      },
    ],
  };

  const riseIn = (value: Animated.Value) => ({
    opacity: value,
    transform: [
      {
        translateY: value.interpolate({
          inputRange: [0, 1],
          outputRange: [12, 0],
        }),
      },
    ],
  });

  const rippleStyle = (value: Animated.Value) => ({
    opacity: value.interpolate({
      inputRange: [0, 0.15, 1],
      outputRange: [0, 0.35, 0],
    }),
    transform: [
      {
        scale: value.interpolate({
          inputRange: [0, 1],
          outputRange: [1, 1.7],
        }),
      },
    ],
  });

  const progressBarStyle = {
    transform: [
      {
        translateX: progress.interpolate({
          inputRange: [0, 1],
          outputRange: [-PROGRESS_BAR_WIDTH, PROGRESS_TRACK_WIDTH],
        }),
      },
    ],
  };

  return (
    <Animated.View
      style={[
        styles.overlay,
        {
          opacity: reveal.interpolate({
            inputRange: [0, 1],
            outputRange: [1, 0],
          }),
        },
      ]}
      pointerEvents={isReady && introComplete ? "none" : "auto"}
      accessibilityLabel={`Loading ${APP_NAME}`}
      accessibilityRole="progressbar"
    >
      <View style={styles.content}>
        <View style={styles.emblemFrame}>
          {!reduceMotion && (
            <>
              <Animated.View style={[styles.ripple, rippleStyle(rippleA)]} />
              <Animated.View style={[styles.ripple, rippleStyle(rippleB)]} />
            </>
          )}
          <Animated.View style={emblemStyle}>
            <HrcEmblem size={EMBLEM_SIZE} />
          </Animated.View>
        </View>

        <Animated.Text style={[styles.title, riseIn(titleIn)]}>
          {APP_NAME}
        </Animated.Text>
        <Animated.View style={[styles.subtitleRow, riseIn(subtitleIn)]}>
          <View style={styles.subtitleRule} />
          <Text style={styles.subtitle}>{ORGANIZATION_NAME}</Text>
          <View style={styles.subtitleRule} />
        </Animated.View>
      </View>

      {!reduceMotion && (
        <View
          style={[styles.progressTrack, { bottom: insets.bottom + 56 }]}
          importantForAccessibility="no-hide-descendants"
        >
          <Animated.View style={[styles.progressBar, progressBarStyle]} />
        </View>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: SPLASH_BACKGROUND,
    justifyContent: "center",
    alignItems: "center",
    zIndex: 999,
  },
  content: {
    alignItems: "center",
    paddingHorizontal: 24,
  },
  emblemFrame: {
    width: EMBLEM_SIZE,
    height: EMBLEM_SIZE,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 28,
  },
  ripple: {
    position: "absolute",
    width: EMBLEM_SIZE,
    height: EMBLEM_SIZE,
    borderRadius: EMBLEM_SIZE / 2,
    borderWidth: 2,
    borderColor: BRAND_RED,
  },
  title: {
    fontSize: 28,
    fontWeight: "700",
    letterSpacing: -0.4,
    color: TITLE_COLOR,
  },
  subtitleRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 8,
  },
  subtitleRule: {
    width: 16,
    height: 2,
    borderRadius: 1,
    backgroundColor: BRAND_RED,
  },
  subtitle: {
    marginHorizontal: 10,
    fontSize: 13,
    fontWeight: "600",
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: SUBTITLE_COLOR,
  },
  progressTrack: {
    position: "absolute",
    width: PROGRESS_TRACK_WIDTH,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: TRACK_COLOR,
    overflow: "hidden",
  },
  progressBar: {
    width: PROGRESS_BAR_WIDTH,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: BRAND_RED,
  },
});
