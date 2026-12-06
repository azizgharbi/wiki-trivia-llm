import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { AppText } from '../../components/AppText';
import { Button } from '../../components/Button';
import { colors, radius, spacing } from '../../theme';
import { ModelState } from '../../types/session';

/**
 * Only shown while the built-in model is starting or when it failed. Once it is ready there is
 * nothing to say: checked questions never needed it, and new ones now come quickly.
 */
export function ModelStatus({ model, onRetry }: { model: ModelState; onRetry: () => void }) {
  if (model.status === 'ready') return null;

  if (model.status === 'error') {
    return (
      <View style={styles.errorBox} accessibilityRole="alert">
        <View style={styles.row}>
          <MaterialCommunityIcons name="alert-circle-outline" size={20} color={colors.danger} />
          <AppText variant="bodyStrong" style={styles.errorTitle}>
            The built-in model didn't start
          </AppText>
        </View>
        <AppText variant="subhead">
          Checked questions still work. New questions need the model.
        </AppText>
        <AppText variant="caption" selectable>
          {model.message}
        </AppText>
        <Button title="Start it again" variant="secondary" icon="refresh" onPress={onRetry} />
      </View>
    );
  }

  return (
    <View style={styles.row} accessibilityLiveRegion="polite">
      <ActivityIndicator size="small" color={colors.textSecondary} />
      <AppText variant="subhead" style={styles.pendingText}>
        {model.status === 'preparing'
          ? 'Setting up the built-in model. This only happens after installing.'
          : 'Starting the built-in model'}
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
  pendingText: {
    flex: 1,
  },
  errorBox: {
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radius.xl,
    backgroundColor: colors.dangerSurface,
  },
  errorTitle: {
    flex: 1,
    color: colors.danger,
  },
});
