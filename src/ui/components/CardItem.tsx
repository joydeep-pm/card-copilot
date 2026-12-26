import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { PencilSimple, Trash } from 'phosphor-react-native';
import { Swipeable } from 'react-native-gesture-handler';
import { triggerMotionHaptic } from '@/ui/motion/haptics';
import { ScalePressable } from '@/ui/design-system/pressables';
import { useColors, useTheme } from '@/ui/design-system/ThemeProvider';
import type { ThemeColors } from '@/ui/design-system/theme';

export type CardItemProps = {
  card: {
    id: number;
    cardDbId: number | null;
    displayName: string;
    last4Digits: string | null;
    network: string;
    issuer: string | null;
    cardName: string | null;
    annualFee: number | null;
  };
  onEdit: () => void;
  onRemove: () => void;
};

const networkColors: Record<string, string> = {
  Visa: '#1A1F71',
  Mastercard: '#EB001B',
  RuPay: '#097939',
  Amex: '#006FCF',
};

export function CardItem({ card, onEdit, onRemove }: CardItemProps) {
  const colors = useColors();
  const { mode } = useTheme();
  const s = useMemo(() => createStyles(colors, mode === 'light'), [colors, mode]);
  const networkColor = networkColors[card.network] || colors.bg.elevated;

  const renderRightActions = () => (
    <View style={s.actionsWrap}>
      <ScalePressable
        style={[s.actionBtn, s.editBtn]}
        onPress={() => {
          triggerMotionHaptic('selection');
          onEdit();
        }}
        hapticStyle="none"
        scaleValue={0.96}
        accessibilityRole="button"
        accessibilityLabel={`Edit ${card.displayName || card.cardName || 'card'}`}
        accessibilityHint="Edit the card nickname and last four digits"
      >
        <PencilSimple size={16} color={colors.text.inverse} />
        <Text style={s.actionTextDark}>Edit</Text>
      </ScalePressable>
      <ScalePressable
        style={[s.actionBtn, s.deleteBtn]}
        onPress={() => {
          triggerMotionHaptic('error');
          onRemove();
        }}
        hapticStyle="none"
        scaleValue={0.96}
        accessibilityRole="button"
        accessibilityLabel={`Delete ${card.displayName || card.cardName || 'card'}`}
        accessibilityHint="Remove this card from your wallet"
      >
        <Trash size={16} color={colors.text.inverse} />
        <Text style={s.actionTextLight}>Delete</Text>
      </ScalePressable>
    </View>
  );

  return (
    <Swipeable
      overshootRight={false}
      rightThreshold={36}
      friction={2}
      renderRightActions={renderRightActions}
    >
      <View style={s.cardWrap}>
        <View style={s.headerRow}>
          <View style={s.headerTextWrap}>
            <Text style={s.title} numberOfLines={1}>
              {card.displayName || card.cardName || 'Unknown Card'}
            </Text>
            <View style={s.subtitleRow}>
              <Text style={s.subtitle} numberOfLines={1}>
                {card.issuer || 'Unknown Issuer'}
              </Text>
              {card.cardDbId === null && (
                <View style={s.detectedBadge}>
                  <Text style={s.detectedBadgeText}>Detected from Gmail</Text>
                </View>
              )}
            </View>
          </View>
        </View>

        <View style={s.footerRow}>
          <View style={s.metaRow}>
            <View style={[s.networkTag, { backgroundColor: networkColor }]}>
              <Text style={s.networkText}>{card.network}</Text>
            </View>
            {card.last4Digits && (
              <Text style={s.last4Text}>•••• {card.last4Digits}</Text>
            )}
          </View>
          <Text style={s.feeText}>Fee: ₹{card.annualFee?.toLocaleString('en-IN') || '0'}</Text>
        </View>
      </View>
    </Swipeable>
  );
}

function createStyles(c: ThemeColors, isLight: boolean) {
  return StyleSheet.create({
    cardWrap: {
      backgroundColor: c.surface.card,
      borderWidth: 1,
      borderColor: c.surface.cardBorder,
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 12,
      marginBottom: 10,
      minHeight: 108,
      shadowColor: '#0B1220',
      shadowOpacity: isLight ? 0.04 : 0,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 6 },
      elevation: isLight ? 2 : 0,
    },
    headerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      marginBottom: 8,
    },
    headerTextWrap: { flex: 1 },
    subtitleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 4 },
    title: { fontSize: 17, fontFamily: 'Satoshi-Bold', color: c.text.primary },
    subtitle: { fontSize: 13, fontFamily: 'Satoshi-Regular', color: c.text.muted },
    detectedBadge: {
      borderRadius: 999,
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderWidth: 1,
      borderColor: c.accent.primary + '30',
      backgroundColor: c.accent.primary + '12',
    },
    detectedBadgeText: {
      fontSize: 10,
      fontFamily: 'Satoshi-Bold',
      color: c.accent.primary,
    },
    footerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginTop: 'auto',
    },
    metaRow: { flexDirection: 'row', alignItems: 'center', columnGap: 10 },
    networkTag: { paddingHorizontal: 11, paddingVertical: 4, borderRadius: 8 },
    networkText: { color: c.text.primary, fontSize: 12, fontFamily: 'Satoshi-Bold' },
    last4Text: { color: c.text.muted, fontSize: 13, fontFamily: 'Satoshi-Regular' },
    feeText: { color: c.text.muted, fontSize: 13, fontFamily: 'Satoshi-Regular' },
    actionsWrap: {
      flexDirection: 'row',
      alignItems: 'stretch',
      justifyContent: 'flex-end',
      marginBottom: 10,
      gap: 8,
    },
    actionBtn: {
      width: 92,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 12,
      gap: 4,
    },
    editBtn: { backgroundColor: c.accent.primary },
    deleteBtn: { backgroundColor: c.accent.danger },
    actionTextDark: { fontSize: 12, fontFamily: 'Satoshi-Bold', color: c.text.inverse },
    actionTextLight: { fontSize: 12, fontFamily: 'Satoshi-Bold', color: c.text.inverse },
  });
}
