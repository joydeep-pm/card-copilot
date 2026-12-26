import { StyleSheet, Text, ViewStyle, StyleProp } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { ScalePressable } from '@/ui/design-system/pressables';
import { PRIMARY_ACTION_GRADIENT } from '@/ui/design-system/gradients';
import { RADIUS, SPACING, TYPO } from '@/ui/design-system/tokens';
import { useColors } from '@/ui/design-system/ThemeProvider';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

interface AppButtonProps {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  icon?: React.ReactNode;
  iconRight?: React.ReactNode;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

export function AppButton({
  label,
  onPress,
  variant = 'primary',
  icon,
  iconRight,
  disabled = false,
  style,
  accessibilityLabel,
}: AppButtonProps) {
  const colors = useColors();
  const isPrimary = variant === 'primary';

  const textColor =
    variant === 'primary'
      ? colors.text.inverse
      : variant === 'ghost'
        ? colors.text.secondary
        : variant === 'danger'
          ? colors.accent.danger
          : colors.text.primary;

  const inner = (
    <>
      {icon}
      <Text style={[TYPO.button, { color: textColor }]}>{label}</Text>
      {iconRight}
    </>
  );

  return (
    <ScalePressable
      onPress={onPress}
      hapticStyle={isPrimary ? 'medium' : 'light'}
      scaleValue={0.96}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      style={[disabled && s.disabled, style]}
    >
      {isPrimary ? (
        <LinearGradient
          colors={PRIMARY_ACTION_GRADIENT.colors}
          locations={PRIMARY_ACTION_GRADIENT.locations}
          start={PRIMARY_ACTION_GRADIENT.start}
          end={PRIMARY_ACTION_GRADIENT.end}
          style={s.primary}
        >
          {inner}
        </LinearGradient>
      ) : (
        <ScalePressable
          onPress={onPress}
          hapticStyle="none"
          scaleValue={1}
          disabled={disabled}
          style={[
            s.base,
            variant === 'secondary' && {
              backgroundColor: colors.interactive.secondaryBg,
              borderWidth: 1,
              borderColor: colors.interactive.secondaryBorder,
            },
            variant === 'ghost' && s.ghost,
            variant === 'danger' && {
              backgroundColor: colors.accent.danger + '12',
              borderWidth: 1,
              borderColor: colors.accent.danger + '30',
            },
          ]}
        >
          {inner}
        </ScalePressable>
      )}
    </ScalePressable>
  );
}

const s = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    minHeight: 48,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING['2xl'],
  },
  primary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    minHeight: 48,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING['2xl'],
  },
  ghost: {
    backgroundColor: 'transparent',
  },
  disabled: {
    opacity: 0.5,
  },
});
