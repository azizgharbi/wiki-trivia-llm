import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { AppText } from '../../components/AppText';
import { colors, radius, spacing } from '../../theme';

/** The last seconds are shown in red. */
const HURRY_SECONDS = 5;

/**
 * A shrinking bar with the seconds left to answer. The clock starts when this mounts (re-key it
 * for each question), freezes once `running` turns false, and calls `onExpire` when time runs
 * out. It is wall-clock time, so it keeps running while the app is in the background.
 */
export function Countdown({
  seconds,
  running,
  accent,
  onExpire,
}: {
  seconds: number;
  running: boolean;
  accent: string;
  onExpire: () => void;
}) {
  const deadline = useRef(Date.now() + seconds * 1000).current;
  // The bar runs on the native thread, so it stays smooth while the model writes the next question.
  const progress = useRef(new Animated.Value(1)).current;
  const [left, setLeft] = useState(seconds);
  const expire = useRef(onExpire);
  expire.current = onExpire;

  useEffect(() => {
    if (!running) {
      progress.stopAnimation();
      return;
    }
    const remainingMs = Math.max(0, deadline - Date.now());
    Animated.timing(progress, {
      toValue: 0,
      duration: remainingMs,
      easing: Easing.linear,
      useNativeDriver: true,
    }).start();
    const tick = setInterval(() => {
      setLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    }, 250);
    const timer = setTimeout(() => {
      setLeft(0);
      expire.current();
    }, remainingMs);
    return () => {
      clearInterval(tick);
      clearTimeout(timer);
      progress.stopAnimation();
    };
  }, [running, deadline, progress]);

  const color = left <= HURRY_SECONDS ? colors.danger : accent;

  return (
    <View
      style={styles.row}
      accessible
      accessibilityRole="timer"
      accessibilityLabel={left === 0 ? "Time's up" : `${left} seconds left`}
    >
      <MaterialCommunityIcons name="timer-outline" size={18} color={color} />
      <View style={styles.track}>
        <Animated.View style={[styles.fill, { backgroundColor: color, transform: [{ scaleX: progress }] }]} />
      </View>
      <AppText variant="caption" style={[styles.seconds, { color }]}>
        {left}s
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  track: {
    flex: 1,
    height: 6,
    borderRadius: radius.full,
    overflow: 'hidden',
    backgroundColor: colors.surfaceRaised,
  },
  fill: {
    width: '100%',
    height: '100%',
    borderRadius: radius.full,
    // Shrink toward the left edge.
    transformOrigin: 'left',
  },
  seconds: {
    minWidth: 28,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
});
