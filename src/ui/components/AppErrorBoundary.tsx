import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Warning } from 'phosphor-react-native';
import { MotionPressable } from '@/ui/design-system/pressables';
import { LIGHT_THEME } from '@/ui/design-system/theme';
import { trackRuntimeError } from '@/analytics/events';

type Props = {
  children: React.ReactNode;
};

type State = {
  hasError: boolean;
};

// Error boundaries must be class components — hooks unavailable.
// Uses LIGHT_THEME directly as a safe fallback for crash UI.
const c = LIGHT_THEME;

export class AppErrorBoundary extends React.Component<Props, State> {
  state: State = {
    hasError: false,
  };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error) {
    console.error('Unhandled UI error:', error);
    trackRuntimeError('app_error_boundary', error, { boundary: 'app' });
  }

  handleRetry = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <View style={styles.container}>
        <View style={styles.card}>
          <Warning size={20} color={c.accent.warning} />
          <Text style={styles.title}>Something went wrong</Text>
          <Text style={styles.subtitle}>
            We hit an unexpected UI error. You can retry safely.
          </Text>
          <MotionPressable
            onPress={this.handleRetry}
            style={styles.button}
            hapticStyle="medium"
            accessibilityRole="button"
            accessibilityLabel="Retry loading app"
          >
            <Text style={styles.buttonText}>Retry</Text>
          </MotionPressable>
        </View>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: c.bg.primary,
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  card: {
    backgroundColor: c.surface.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border.default,
    padding: 16,
    alignItems: 'center',
    gap: 8,
  },
  title: {
    color: c.text.primary,
    fontSize: 18,
    fontWeight: '700',
  },
  subtitle: {
    color: c.text.secondary,
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 8,
  },
  button: {
    backgroundColor: c.accent.primary,
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  buttonText: {
    color: c.text.inverse,
    fontSize: 14,
    fontWeight: '700',
  },
});
