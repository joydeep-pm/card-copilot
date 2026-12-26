import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ScalePressable } from '@/ui/design-system/pressables';
import { LIGHT_THEME } from '@/ui/design-system/theme';
import { trackRuntimeError } from '@/analytics/events';

type Props = {
  children: React.ReactNode;
  resetKey: string;
};

type State = {
  hasError: boolean;
};

// Error boundaries must be class components — hooks unavailable.
// Uses LIGHT_THEME directly as a safe fallback for crash UI.
const c = LIGHT_THEME;

export class RecommendationErrorBoundary extends React.Component<Props, State> {
  state: State = {
    hasError: false,
  };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error) {
    console.error('Recommendation section error:', error);
    trackRuntimeError('recommendation_error_boundary', error, { boundary: 'recommendation' });
  }

  componentDidUpdate(prevProps: Props) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }

  handleRetry = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <View style={s.wrap}>
        <Text style={s.title}>Could not load this recommendation</Text>
        <Text style={s.subTitle}>Try another amount, channel, or retry now.</Text>
        <ScalePressable
          onPress={this.handleRetry}
          style={s.button}
          hapticStyle="light"
          accessibilityRole="button"
          accessibilityLabel="Retry recommendation section"
        >
          <Text style={s.buttonText}>Retry</Text>
        </ScalePressable>
      </View>
    );
  }
}

const s = StyleSheet.create({
  wrap: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: c.border.default,
    backgroundColor: c.surface.card,
    padding: 14,
    gap: 8,
  },
  title: {
    color: c.text.primary,
    fontSize: 15,
    fontWeight: '700',
  },
  subTitle: {
    color: c.text.secondary,
    fontSize: 13,
    lineHeight: 18,
  },
  button: {
    alignSelf: 'flex-start',
    backgroundColor: c.interactive.secondaryBg,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  buttonText: {
    color: c.text.primary,
    fontSize: 12,
    fontWeight: '700',
  },
});
