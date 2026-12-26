import { StyleSheet, View, ViewStyle, StyleProp } from 'react-native';
import { CaretRight } from 'phosphor-react-native';
import { ScalePressable } from '@/ui/design-system/pressables';
import { RADIUS, SPACING, ELEVATION } from '@/ui/design-system/tokens';
import { useColors } from '@/ui/design-system/ThemeProvider';
import { AppText } from './AppText';

interface AppListRowProps {
  title: string;
  subtitle?: string;
  onPress?: () => void;
  icon?: React.ReactNode;
  rightElement?: React.ReactNode;
  showChevron?: boolean;
  accentColor?: string;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

export function AppListRow({
  title,
  subtitle,
  onPress,
  icon,
  rightElement,
  showChevron = true,
  accentColor,
  style,
  accessibilityLabel,
}: AppListRowProps) {
  const colors = useColors();

  const content = (
    <View
      style={[
        s.row,
        {
          backgroundColor: colors.surface.card,
          borderColor: colors.surface.cardBorder,
          ...ELEVATION.card,
        } as any,
        accentColor && { borderLeftWidth: 3, borderLeftColor: accentColor },
        style,
      ]}
    >
      {icon && (
        <View style={[s.iconSlot, { backgroundColor: colors.border.subtle }]}>
          {icon}
        </View>
      )}
      <View style={s.textSlot}>
        <AppText variant="bodyBold">{title}</AppText>
        {subtitle ? <AppText variant="caption" style={s.subtitle}>{subtitle}</AppText> : null}
      </View>
      {rightElement ?? (showChevron && onPress ? (
        <CaretRight size={18} color={colors.text.hint} />
      ) : null)}
    </View>
  );

  if (onPress) {
    return (
      <ScalePressable
        onPress={onPress}
        hapticStyle="light"
        scaleValue={0.98}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? title}
      >
        {content}
      </ScalePressable>
    );
  }

  return content;
}

const s = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    minHeight: 56,
    gap: SPACING.md,
  },
  iconSlot: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textSlot: {
    flex: 1,
  },
  subtitle: {
    marginTop: 2,
  },
});
