import React from 'react';
import { Text, TextProps } from 'react-native';
import { type, TypeVariant } from '../theme';

export function AppText({
  variant = 'body',
  style,
  ...props
}: TextProps & { variant?: TypeVariant }) {
  return <Text style={[type[variant], style]} {...props} />;
}
