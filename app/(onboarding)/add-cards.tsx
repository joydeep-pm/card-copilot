import { useEffect, useState, useMemo } from 'react';
import { View, Text, Modal, Alert, ScrollView, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import Animated, { FadeInUp } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { ArrowRight, Plus, CreditCard } from 'phosphor-react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuthStore } from '@/auth/store';
import { useUserCards, useAddCard } from '@/hooks/useUserCards';
import { useOnboardingStore } from '@/onboarding/store';
import { CardBrowser } from '@/ui/components/CardBrowser';
import { ScalePressable } from '@/ui/design-system/pressables';
import { useColors } from '@/ui/design-system/ThemeProvider';
import type { ThemeColors } from '@/ui/design-system/theme';
import { PRIMARY_ACTION_GRADIENT } from '@/ui/design-system/gradients';
import { MOTION_LANGUAGE } from '@/ui/motion/language';
import { useReducedMotion, withMotionStagger } from '@/ui/motion/reducedMotion';
import { triggerMotionHaptic } from '@/ui/motion/haptics';
import { trackAnalyticsEvent } from '@/analytics/events';
import { ScreenFocusMotion } from '@/ui/components/motion/ScreenFocusMotion';
import { buildOnboardingCardArsenalPreview } from '@/onboarding/cardArsenalPreview';

export default function AddCardsScreen() {
  const router = useRouter();
  const { user } = useAuthStore();
  const { setStep } = useOnboardingStore();
  const colors = useColors();
  const s = useMemo(() => createStyles(colors), [colors]);
  const [showCardBrowser, setShowCardBrowser] = useState(false);
  const [footerHeight, setFooterHeight] = useState(120);
  const reducedMotion = useReducedMotion();
  const insets = useSafeAreaInsets();

  const userId = user?.dbId ?? -1;
  const { data: userCards = [] } = useUserCards(userId);
  const addCardMutation = useAddCard(userId);

  const cardCount = userCards.length;
  const previewCards = useMemo(
    () => buildOnboardingCardArsenalPreview(userCards, 3),
    [userCards]
  );
  const [activePreviewIndex, setActivePreviewIndex] = useState(0);
  const canContinue = cardCount >= 1 && userId > 0;
  useEffect(() => {
    trackAnalyticsEvent('onboarding_step_viewed', {
      step: 3,
      screen: 'add_cards',
      cardCount,
    });
  }, [cardCount]);

  if (!user) {
    return (
      <ScreenFocusMotion>
        <SafeAreaView style={[s.container, { alignItems: 'center', justifyContent: 'center' }]} edges={['top', 'bottom']}>
          <Text style={{ fontFamily: 'Satoshi-Regular', color: colors.text.muted, textAlign: 'center', paddingHorizontal: 24 }}>
            Sign in to continue onboarding.
          </Text>
        </SafeAreaView>
      </ScreenFocusMotion>
    );
  }

  const handleAddCard = async (cardDbId: number) => {
    try {
      await addCardMutation.mutateAsync(cardDbId);
      triggerMotionHaptic('selection');
      trackAnalyticsEvent('onboarding_card_added', {
        step: 3,
        screen: 'add_cards',
        action: 'card_added',
        cardDbId,
        cardCountAfter: cardCount + 1,
      });
      trackAnalyticsEvent('onboarding_card_arsenal_interacted', {
        step: 3,
        screen: 'add_cards',
        action: 'card_added_from_browser',
        cardCountAfter: cardCount + 1,
      });
      setShowCardBrowser(false);
    } catch {
      triggerMotionHaptic('error');
      Alert.alert('Error', 'Failed to add card. Please try again.');
    }
  };

  const handleContinue = () => {
    if (canContinue) {
      triggerMotionHaptic('selection');
      trackAnalyticsEvent('onboarding_step_cta_clicked', {
        step: 3,
        screen: 'add_cards',
        action: 'continue',
        cardCount,
      });
      setStep(4);
      router.push('/(onboarding)/tutorial');
    }
  };

  const handleSkip = () => {
    triggerMotionHaptic('selection');
    trackAnalyticsEvent('onboarding_step_skipped', {
      step: 3,
      screen: 'add_cards',
      action: 'skip',
      cardCount,
    });
    setStep(4);
    router.push('/(onboarding)/tutorial');
  };

  const handlePreviewPress = (index: number) => {
    if (index !== activePreviewIndex) {
      triggerMotionHaptic('selection');
      setActivePreviewIndex(index);
    }
    trackAnalyticsEvent('onboarding_card_arsenal_interacted', {
      step: 3,
      screen: 'add_cards',
      action: 'preview_tapped',
      previewIndex: index,
      cardCount,
    });
  };

  return (
    <ScreenFocusMotion>
      <SafeAreaView style={s.container} edges={['top']}>
        {/* Header */}
        <View style={s.header}>
          <View style={[s.headerRow, { justifyContent: 'flex-end' }]}>
            <ScalePressable
              onPress={handleSkip}
              hapticStyle="light"
              scaleValue={0.98}
              accessibilityRole="button"
              accessibilityLabel="Skip adding cards"
              style={s.skipButton}
            >
              <Text style={s.skipText}>Skip</Text>
            </ScalePressable>
          </View>
          <Text style={s.title}>Add your{'\n'}cards</Text>
          <Text style={s.subtitle}>
            Add at least one card to get personalized recommendations.
          </Text>
        </View>

        {/* Content */}
        <ScrollView
          style={s.content}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: footerHeight + 20 }}
        >

          {/* Card Count */}
          <Animated.View
            entering={FadeInUp
              .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
              .delay(withMotionStagger(1, 60, reducedMotion))
              .easing(MOTION_LANGUAGE.easings.standard)}
            style={s.countCard}
          >
            <Text style={s.countNumber}>{cardCount}</Text>
            <Text style={s.countLabel}>card{cardCount !== 1 ? 's' : ''} added</Text>
          </Animated.View>

          {/* Hint */}
          {cardCount === 0 && (
            <Animated.View
              entering={FadeInUp
                .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
                .delay(withMotionStagger(2, 60, reducedMotion))
                .easing(MOTION_LANGUAGE.easings.standard)}
              style={s.hintCard}
            >
              <Text style={s.hintText}>You need at least 1 card to continue</Text>
            </Animated.View>
          )}
          {cardCount > 0 && cardCount < 3 && (
            <Animated.View
              entering={FadeInUp
                .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
                .delay(withMotionStagger(2, 60, reducedMotion))
                .easing(MOTION_LANGUAGE.easings.standard)}
              style={s.hintCardGreen}
            >
              <Text style={s.hintTextGreen}>Add more cards for better recommendations (3+ ideal)</Text>
            </Animated.View>
          )}

          {/* Card Arsenal Stack */}
          <Animated.View
            entering={FadeInUp
              .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
              .delay(withMotionStagger(3, 60, reducedMotion))
              .easing(MOTION_LANGUAGE.easings.standard)}
            style={s.arsenalSection}
          >
            <Text style={s.arsenalTitle}>Card arsenal preview</Text>
            <View style={s.arsenalStackWrap}>
              {previewCards.map((card, index) => {
                const isActive = index === activePreviewIndex;
                const tintStyle =
                  card.tint === 'primary'
                    ? s.previewCardPrimary
                    : card.tint === 'coral'
                      ? s.previewCardCoral
                      : s.previewCardNeutral;
                return (
                  <ScalePressable
                    key={`${card.id}-${index}`}
                    onPress={() => handlePreviewPress(index)}
                    hapticStyle={isActive ? 'none' : 'light'}
                    scaleValue={0.99}
                    style={[
                      s.previewCard,
                      tintStyle,
                      {
                        zIndex: previewCards.length - index,
                        transform: [
                          { translateY: index * 14 - (isActive ? 8 : 0) },
                          { scale: isActive ? 1 : 0.96 - index * 0.03 },
                        ],
                        opacity: isActive ? 1 : 0.88 - index * 0.08,
                      },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={`Preview ${card.title}`}
                  >
                    <Text style={s.previewCardTitle} numberOfLines={1}>{card.title}</Text>
                    <Text style={s.previewCardSubtitle} numberOfLines={1}>{card.subtitle}</Text>
                  </ScalePressable>
                );
              })}
            </View>
          </Animated.View>

          {/* Add Card Button */}
          <Animated.View
            entering={FadeInUp
              .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
              .delay(withMotionStagger(4, 60, reducedMotion))
              .easing(MOTION_LANGUAGE.easings.standard)}
          >
            <ScalePressable
              onPress={() => {
                trackAnalyticsEvent('onboarding_card_browser_opened', {
                  step: 3,
                  screen: 'add_cards',
                  action: 'open_card_browser',
                  cardCount,
                });
                setShowCardBrowser(true);
              }}
              style={s.addButton}
              hapticStyle="medium"
              scaleValue={0.98}
              accessibilityRole="button"
              accessibilityLabel="Add a card"
              accessibilityHint="Open card browser and add a card to your wallet"
            >
              <LinearGradient
                colors={PRIMARY_ACTION_GRADIENT.colors}
                locations={PRIMARY_ACTION_GRADIENT.locations}
                start={PRIMARY_ACTION_GRADIENT.start}
                end={PRIMARY_ACTION_GRADIENT.end}
                style={s.gradientFill}
              >
                <Plus size={20} color={colors.text.inverse} />
                <Text style={s.addButtonText}>Add Card</Text>
              </LinearGradient>
            </ScalePressable>
          </Animated.View>

          {/* Cards List */}
          {userCards.length > 0 && (
            <Animated.View
              entering={FadeInUp
                .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
                .delay(withMotionStagger(5, 60, reducedMotion))
                .easing(MOTION_LANGUAGE.easings.standard)}
            >
              <Text style={s.listLabel}>YOUR CARDS</Text>
              {userCards.map((card, i) => (
                <Animated.View
                  key={card.id}
                  entering={FadeInUp
                    .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
                    .delay(withMotionStagger(6 + i, 60, reducedMotion))
                    .easing(MOTION_LANGUAGE.easings.standard)}
                  style={s.cardItem}
                >
                  <View style={s.cardIcon}>
                    <CreditCard size={18} color={colors.accent.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.cardName}>{card.displayName}</Text>
                    <Text style={s.cardMeta}>
                      {card.network}
                      {card.last4Digits && ` •••• ${card.last4Digits}`}
                    </Text>
                  </View>
                </Animated.View>
              ))}
            </Animated.View>
          )}
        </ScrollView>

        {/* Footer */}
        <View
          onLayout={(event) => setFooterHeight(event.nativeEvent.layout.height)}
          style={[s.footer, { paddingBottom: insets.bottom + 12 }]}
        >
          <LinearGradient
            colors={PRIMARY_ACTION_GRADIENT.colors}
            locations={PRIMARY_ACTION_GRADIENT.locations}
            start={PRIMARY_ACTION_GRADIENT.start}
            end={PRIMARY_ACTION_GRADIENT.end}
            style={s.footerTopRule}
          />
          <ScalePressable
            onPress={handleContinue}
            disabled={!canContinue}
            style={[s.ctaButton, !canContinue && s.ctaButtonDisabled]}
            hapticStyle={canContinue ? 'medium' : 'none'}
            scaleValue={canContinue ? 0.98 : 1}
            accessibilityRole="button"
            accessibilityLabel="Continue onboarding"
            accessibilityHint="Continue to tutorial after adding at least one card"
          >
            <LinearGradient
              colors={PRIMARY_ACTION_GRADIENT.colors}
              locations={PRIMARY_ACTION_GRADIENT.locations}
              start={PRIMARY_ACTION_GRADIENT.start}
              end={PRIMARY_ACTION_GRADIENT.end}
              style={s.gradientFill}
            >
              <Text style={[s.ctaText, !canContinue && s.ctaTextDisabled]}>Continue</Text>
              {canContinue && <ArrowRight size={20} color={colors.text.inverse} />}
            </LinearGradient>
          </ScalePressable>
        </View>

        {/* Card Browser Modal */}
        <Modal visible={showCardBrowser} animationType="slide" onRequestClose={() => setShowCardBrowser(false)}>
          <CardBrowser onSelectCard={handleAddCard} onClose={() => setShowCardBrowser(false)} />
        </Modal>
      </SafeAreaView>
    </ScreenFocusMotion>
  );
}

function createStyles(c: ThemeColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: c.bg.primary },
    header: {
      position: 'relative',
      overflow: 'hidden',
      paddingTop: 16,
      paddingHorizontal: 24,
      paddingBottom: 4,
    },
    headerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 20,
    },
    stepBadge: {
      backgroundColor: c.bg.elevated,
      borderRadius: 999,
      paddingHorizontal: 12,
      paddingVertical: 5,
      borderWidth: 1,
      borderColor: c.border.subtle,
    },
    stepBadgeText: { fontSize: 10, fontFamily: 'Satoshi-Bold', color: c.text.muted, letterSpacing: 0.8 },
    skipButton: {
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border.default,
      backgroundColor: c.bg.elevated,
      paddingHorizontal: 10,
      paddingVertical: 7,
      minHeight: 34,
      justifyContent: 'center',
    },
    skipText: { fontSize: 14, fontFamily: 'Satoshi-Medium', color: c.text.muted },
    title: { fontSize: 28, fontFamily: 'Satoshi-Black', color: c.text.primary, letterSpacing: -0.4, lineHeight: 34, marginBottom: 8 },
    subtitle: { fontSize: 15, fontFamily: 'Satoshi-Regular', color: c.text.muted, lineHeight: 22 },
    content: { flex: 1, paddingHorizontal: 24, paddingTop: 24 },
    countCard: {
      backgroundColor: c.surface.card,
      borderWidth: 1,
      borderColor: c.border.subtle,
      borderRadius: 16,
      padding: 24,
      alignItems: 'center',
      marginBottom: 16,
      shadowColor: '#0B1220',
      shadowOpacity: 0.02,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 4 },
      elevation: 1,
    },
    countNumber: { fontSize: 36, fontFamily: 'Satoshi-Black', color: c.text.primary },
    countLabel: { fontSize: 13, fontFamily: 'Satoshi-Regular', color: c.text.muted, marginTop: 4 },
    hintCard: {
      backgroundColor: c.bg.elevated,
      borderWidth: 1,
      borderColor: c.border.subtle,
      borderRadius: 12,
      padding: 14,
      marginBottom: 16,
    },
    hintText: { fontSize: 13, fontFamily: 'Satoshi-Regular', color: c.text.muted, textAlign: 'center' },
    hintCardGreen: {
      backgroundColor: c.accent.primary + '0B',
      borderWidth: 1,
      borderColor: c.accent.primary + '24',
      borderRadius: 12,
      padding: 14,
      marginBottom: 16,
    },
    hintTextGreen: { fontSize: 13, fontFamily: 'Satoshi-Medium', color: c.accent.primary, textAlign: 'center' },
    arsenalSection: {
      marginBottom: 20,
    },
    arsenalTitle: {
      fontSize: 12,
      fontFamily: 'Satoshi-Bold',
      color: c.text.secondary,
      letterSpacing: 0.35,
      textTransform: 'uppercase',
      marginBottom: 10,
    },
    arsenalStackWrap: {
      height: 170,
      justifyContent: 'flex-start',
    },
    previewCard: {
      position: 'absolute',
      left: 0,
      right: 0,
      minHeight: 84,
      borderRadius: 16,
      borderWidth: 1,
      paddingHorizontal: 14,
      paddingVertical: 12,
      shadowColor: '#0B1220',
      shadowOpacity: 0.06,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 8 },
      elevation: 2,
    },
    previewCardPrimary: {
      backgroundColor: c.accent.primary + '14',
      borderColor: c.accent.primary + '36',
    },
    previewCardCoral: {
      backgroundColor: c.accent.coral + '14',
      borderColor: c.accent.coral + '32',
    },
    previewCardNeutral: {
      backgroundColor: c.surface.card,
      borderColor: c.border.subtle,
    },
    previewCardTitle: {
      fontSize: 14,
      fontFamily: 'Satoshi-Bold',
      color: c.text.primary,
      marginBottom: 5,
    },
    previewCardSubtitle: {
      fontSize: 12,
      fontFamily: 'Satoshi-Medium',
      color: c.text.muted,
    },
    addButton: {
      borderWidth: 1,
      borderColor: c.border.subtle,
      borderRadius: 14,
      minHeight: 56,
      overflow: 'hidden',
      marginBottom: 24,
    },
    addButtonText: { fontSize: 15, fontFamily: 'Satoshi-Bold', color: c.text.inverse },
    listLabel: { fontSize: 12, fontFamily: 'Satoshi-Bold', color: c.text.secondary, letterSpacing: 0.35, textTransform: 'uppercase', marginBottom: 10 },
    cardItem: {
      flexDirection: 'row',
      alignItems: 'center',
      padding: 16,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: c.border.subtle,
      backgroundColor: c.surface.card,
      marginBottom: 8,
      minHeight: 64,
      shadowColor: '#0B1220',
      shadowOpacity: 0.015,
      shadowRadius: 6,
      shadowOffset: { width: 0, height: 2 },
      elevation: 1,
    },
    cardIcon: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: c.border.subtle,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 14,
    },
    cardName: { fontSize: 15, fontFamily: 'Satoshi-Medium', color: c.text.primary },
    cardMeta: { fontSize: 12, fontFamily: 'Satoshi-Regular', color: c.text.muted, marginTop: 3 },
    footer: {
      position: 'relative',
      overflow: 'hidden',
      paddingHorizontal: 24,
      paddingBottom: 24,
      paddingTop: 16,
      backgroundColor: c.bg.primary,
      borderTopWidth: 1,
      borderTopColor: c.border.subtle,
    },
    footerTopRule: {
      position: 'absolute',
      left: 0,
      right: 0,
      top: 0,
      height: 2,
      opacity: 0.42,
    },
    ctaButton: {
      height: 56,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border.subtle,
      overflow: 'hidden',
      shadowColor: '#0B1220',
      shadowOpacity: 0.11,
      shadowRadius: 14,
      shadowOffset: { width: 0, height: 8 },
      elevation: 2,
    },
    gradientFill: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      paddingHorizontal: 16,
    },
    ctaButtonDisabled: { opacity: 0.4 },
    ctaText: { fontSize: 15, fontFamily: 'Satoshi-Bold', color: c.text.inverse },
    ctaTextDisabled: { color: c.text.muted },
  });
}
