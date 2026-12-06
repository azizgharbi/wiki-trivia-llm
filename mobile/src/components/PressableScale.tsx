import React, { useRef } from 'react';
import { Animated, Pressable, PressableProps, StyleProp, ViewStyle } from 'react-native';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { motion } from '../theme';

type StyleFn = (state: { pressed: boolean }) => StyleProp<ViewStyle>;

/**
 * A Pressable that springs slightly smaller while touched (on the native thread), for anything
 * the player taps. `containerStyle` places it in its parent (flex, margins); `style` draws it.
 */
export function PressableScale({
  children,
  style,
  containerStyle,
  scaleTo = 0.97,
  onPressIn,
  onPressOut,
  ...props
}: Omit<PressableProps, 'style' | 'children'> & {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle> | StyleFn;
  containerStyle?: StyleProp<ViewStyle>;
  scaleTo?: number;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const reducedMotion = useReducedMotion();

  const springTo = (toValue: number) => {
    if (reducedMotion) return;
    Animated.spring(scale, {
      toValue,
      useNativeDriver: true,
      ...(toValue === 1 ? motion.releaseSpring : motion.pressSpring),
    }).start();
  };

  return (
    <Pressable
      {...props}
      style={containerStyle}
      onPressIn={(e) => {
        springTo(scaleTo);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        springTo(1);
        onPressOut?.(e);
      }}
    >
      {({ pressed }) => (
        <Animated.View
          style={[typeof style === 'function' ? style({ pressed }) : style, { transform: [{ scale }] }]}
        >
          {children}
        </Animated.View>
      )}
    </Pressable>
  );
}
