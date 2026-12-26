import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import Animated, { LinearTransition } from 'react-native-reanimated';
import { FlashList } from '@shopify/flash-list';
import { CardItem } from './CardItem';
import { CARD_ENTER } from '@/ui/design-system/animations';
import { MotionPressable } from '@/ui/design-system/pressables';
import { MOTION_LANGUAGE } from '@/ui/motion/language';
import { useReducedMotion, withMotionStagger } from '@/ui/motion/reducedMotion';
import { useColors, useTheme } from '@/ui/design-system/ThemeProvider';
import type { ThemeColors } from '@/ui/design-system/theme';
import { SkeletonBlock } from '@/ui/components/SkeletonBlock';

export type UserCardWithDetails = {
  id: number;
  userId: number;
  cardDbId: number | null;
  displayName: string;
  last4Digits: string | null;
  network: string;
  isActive: boolean;
  customRewards: any;
  createdAt: Date | null;
  updatedAt: Date | null;
  issuer: string | null;
  cardName: string | null;
  annualFee: number | null;
};

interface CardWalletProps {
  cards: UserCardWithDetails[];
  onEditCard: (card: UserCardWithDetails) => void;
  onRemoveCard: (userCardId: number) => void;
  isLoading: boolean;
  headerComponent?: ReactElement;
  emptyStateAccessory?: ReactElement;
  bottomInset?: number;
  safeAreaBottomInset?: number;
}

export function CardWallet({
  cards,
  onEditCard,
  onRemoveCard,
  isLoading,
  headerComponent,
  emptyStateAccessory,
  bottomInset = 0,
  safeAreaBottomInset = 0,
}: CardWalletProps) {
  const reducedMotion = useReducedMotion();
  const colors = useColors();
  const { mode } = useTheme();
  const s = useMemo(() => createStyles(colors, mode === 'light'), [colors, mode]);
  const lastRenderedIndexRef = useRef(0);
  const pendingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pendingRemoveCard, setPendingRemoveCard] = useState<UserCardWithDetails | null>(null);

  useEffect(() => {
    return () => {
      if (pendingTimer.current) {
        clearTimeout(pendingTimer.current);
      }
    };
  }, []);

  if (isLoading) {
    return (
      <View style={s.stateCard}>
        <ActivityIndicator size="large" color={colors.accent.primary} />
        <Text style={s.mutedText}>Loading your cards...</Text>
        <View style={s.skeletonWrap}>
          <SkeletonBlock style={s.skeletonCard} />
          <SkeletonBlock style={s.skeletonCard} />
        </View>
      </View>
    );
  }

  const visibleCards = pendingRemoveCard
    ? cards.filter((card) => card.id !== pendingRemoveCard.id)
    : cards;
  const baseSpacing = 28;
  const undoHeight = 104;
  const listBottomPadding = Math.max(
    32,
    bottomInset + safeAreaBottomInset + (pendingRemoveCard ? undoHeight : baseSpacing),
  );

  const queueRemove = (card: UserCardWithDetails) => {
    if (pendingTimer.current) {
      clearTimeout(pendingTimer.current);
      pendingTimer.current = null;
    }

    setPendingRemoveCard(card);

    pendingTimer.current = setTimeout(() => {
      onRemoveCard(card.id);
      setPendingRemoveCard(null);
      pendingTimer.current = null;
    }, 3500);
  };

  const undoRemove = () => {
    if (pendingTimer.current) {
      clearTimeout(pendingTimer.current);
      pendingTimer.current = null;
    }
    setPendingRemoveCard(null);
  };

  if (cards.length === 0) {
    return (
      <View style={s.stateCard}>
        <Text style={s.emptyTitle}>No Cards Yet</Text>
        <Text style={s.mutedTextCenter}>
          Add your first card to start getting personalized recommendations
        </Text>
        {emptyStateAccessory ? <View style={s.emptyAccessoryWrap}>{emptyStateAccessory}</View> : null}
      </View>
    );
  }

  return (
    <View style={s.panel}>
      <FlashList
        data={visibleCards}
        renderItem={({ item, index }) => {
          const shouldAnimate = index > lastRenderedIndexRef.current;
          lastRenderedIndexRef.current = Math.max(lastRenderedIndexRef.current, index);
          return (
            <Animated.View
              entering={shouldAnimate ? CARD_ENTER.delay(withMotionStagger(index, 50, reducedMotion)) : undefined}
              layout={LinearTransition
                .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.state)
                .easing(MOTION_LANGUAGE.easings.standard)}
            >
              <CardItem
                card={item}
                onEdit={() => onEditCard(item)}
                onRemove={() => queueRemove(item)}
              />
            </Animated.View>
          );
        }}
        keyExtractor={(item) => item.id.toString()}
        getItemType={(item) => item.network}
        estimatedItemSize={120}
        ListHeaderComponent={
          headerComponent ? (
            <View>
              {headerComponent}
              <View style={s.headerSpacer} />
            </View>
          ) : (
            <View style={s.headerSpacer} />
          )
        }
        ListFooterComponent={<View style={{ height: listBottomPadding }} />}
        contentContainerStyle={{ paddingTop: 2, paddingBottom: 0 }}
      />

      {pendingRemoveCard && (
        <View style={s.undoBanner}>
          <Text style={s.undoText}>
            Removed {pendingRemoveCard.displayName}. Undo?
          </Text>
          <MotionPressable
            onPress={undoRemove}
            hapticStyle="light"
            style={s.undoButton}
            accessibilityRole="button"
            accessibilityLabel="Undo card removal"
          >
            <Text style={s.undoButtonText}>Undo</Text>
          </MotionPressable>
        </View>
      )}
    </View>
  );
}

function createStyles(c: ThemeColors, isLight: boolean) {
  return StyleSheet.create({
    panel: { flex: 1, minHeight: 0 },
    stateCard: {
      flex: 1,
      backgroundColor: c.surface.card,
      borderRadius: 12,
      padding: 14,
    },
    mutedText: {
      color: c.text.muted,
      marginTop: 12,
      fontSize: 14,
      fontFamily: 'Satoshi-Regular',
    },
    mutedTextCenter: {
      color: c.text.muted,
      textAlign: 'center',
      fontSize: 14,
      fontFamily: 'Satoshi-Regular',
    },
    emptyTitle: {
      color: c.text.primary,
      fontSize: 22,
      fontFamily: 'Satoshi-Bold',
      marginBottom: 8,
    },
    emptyAccessoryWrap: {
      marginTop: 14,
    },
    skeletonWrap: { width: '100%', marginTop: 16, gap: 10 },
    skeletonCard: { height: 120, borderRadius: 12 },
    headerSpacer: { height: 2 },
    undoBanner: {
      position: 'absolute',
      left: 6,
      right: 6,
      bottom: 8,
      backgroundColor: c.bg.elevated,
      borderWidth: 1,
      borderColor: c.border.default,
      borderRadius: 12,
      padding: 12,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      shadowColor: '#0B1220',
      shadowOpacity: isLight ? 0.08 : 0.4,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 6 },
      elevation: 4,
    },
    undoText: {
      color: c.text.secondary,
      fontSize: 13,
      fontFamily: 'Satoshi-Medium',
      flex: 1,
      marginRight: 12,
    },
    undoButton: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      backgroundColor: c.accent.primary,
      borderRadius: 8,
    },
    undoButtonText: {
      color: '#FFFFFF',
      fontSize: 13,
      fontFamily: 'Satoshi-Bold',
    },
  });
}
