import { StyleSheet, View, ViewProps } from 'react-native';
import { SPACING, RADIUS, ELEVATION } from '@/ui/design-system/tokens';
import { useColors } from '@/ui/design-system/ThemeProvider';

interface AppCardProps extends ViewProps {
  elevated?: boolean;
  noPadding?: boolean;
}

export function AppCard({
  elevated = false,
  noPadding = false,
  style,
  children,
  ...rest
}: AppCardProps) {
  const colors = useColors();
  const surface = elevated
    ? {
        backgroundColor: colors.bg.elevated,
        borderRadius: RADIUS.lg,
        borderWidth: 1,
        borderColor: colors.border.default,
        ...ELEVATION.cardElevated,
      }
    : {
        backgroundColor: colors.surface.card,
        borderRadius: RADIUS.lg,
        borderWidth: 1,
        borderColor: colors.surface.cardBorder,
        ...ELEVATION.card,
      };

  return (
    <View
      style={[surface as any, !noPadding && s.padding, style]}
      {...rest}
    >
      {children}
    </View>
  );
}

const s = StyleSheet.create({
  padding: {
    padding: SPACING.lg,
  },
});
