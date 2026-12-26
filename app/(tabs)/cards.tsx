import { useEffect, useState, useMemo } from 'react';
import { View, Text, Modal, StyleSheet, TextInput } from 'react-native';
import Animated, { FadeInDown, FadeInUp } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { CheckCircle, Plus, WarningCircle } from 'phosphor-react-native';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuthStore } from '@/auth/store';
import { useUserCards, useAddCard, useRemoveCard, useUpdateCard } from '@/hooks/useUserCards';
import { useUserPreference } from '@/hooks/useUserPreference';
import { CardWallet, type UserCardWithDetails } from '@/ui/components/CardWallet';
import { CardsMotionWalletHero } from '@/ui/components/CardsMotionWalletHero';
import { AddCardModal } from '@/ui/components/AddCardModal';
import { ScalePressable } from '@/ui/design-system/pressables';
import { PRIMARY_ACTION_GRADIENT } from '@/ui/design-system/gradients';
import { MOTION_LANGUAGE } from '@/ui/motion/language';
import { useReducedMotion, withMotionStagger } from '@/ui/motion/reducedMotion';
import { useColors, useTheme } from '@/ui/design-system/ThemeProvider';
import type { ThemeColors } from '@/ui/design-system/theme';

const CARDS_DATA_ACCESS_ROUTE = '/(tabs)/settings?section=data_access&source=cards_empty_state';
type InlineNotice = { tone: 'error' | 'success'; message: string } | null;

export default function CardsScreen() {
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const userId = user?.dbId ?? -1;
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingCard, setEditingCard] = useState<UserCardWithDetails | null>(null);
  const [editingName, setEditingName] = useState('');
  const [editingLast4, setEditingLast4] = useState('');
  const [inlineNotice, setInlineNotice] = useState<InlineNotice>(null);
  const tabBarHeight = useBottomTabBarHeight();
  const reducedMotion = useReducedMotion();
  const { data: cards = [], isLoading } = useUserCards(userId);
  const addCard = useAddCard(userId);
  const removeCard = useRemoveCard(userId);
  const updateCard = useUpdateCard(userId);
  const { value: gmailDataAccessRaw } = useUserPreference(userId, 'gmail_data_access_consent', 'false');
  const { value: gmailConnectorConnectedRaw } = useUserPreference(userId, 'gmail_connector_connected', 'false');
  const colors = useColors();
  const { mode } = useTheme();
  const s = useMemo(() => createStyles(colors, mode === 'light'), [colors, mode]);
  const gmailDataAccessEnabled = gmailDataAccessRaw === 'true';
  const gmailConnectorConnected = gmailConnectorConnectedRaw === 'true';
  const gmailNudgeCopy = useMemo(() => {
    if (!gmailDataAccessEnabled) {
      return {
        title: 'Auto-add cards from Gmail',
        description: 'Enable Gmail once and Card Co-Pilot will auto-detect your cards after each sync.',
        ctaLabel: 'Set up Gmail Auto-Import',
      };
    }
    if (!gmailConnectorConnected) {
      return {
        title: 'Finish Gmail connection',
        description: 'Gmail access is enabled. Connect your account to start card auto-detection.',
        ctaLabel: 'Connect Gmail',
      };
    }
    return {
      title: 'Run first Gmail sync',
      description: 'Gmail is connected. Open Data Access to verify sync status and trigger a manual sync if needed.',
      ctaLabel: 'Open Data Access',
    };
  }, [gmailConnectorConnected, gmailDataAccessEnabled]);

  useEffect(() => {
    if (!inlineNotice) return;
    const timer = setTimeout(() => setInlineNotice(null), 3500);
    return () => clearTimeout(timer);
  }, [inlineNotice]);

  if (!user) {
    return (
      <SafeAreaView style={[s.container, { alignItems: 'center', justifyContent: 'center' }]} edges={['top']}>
        <Text style={{ color: colors.text.muted }}>Please sign in to view your cards</Text>
      </SafeAreaView>
    );
  }

  const handleAddCard = (cardDbId: number) => {
    addCard.mutate(cardDbId, {
      onError: () => setInlineNotice({ tone: 'error', message: 'Card could not be added. Please try again.' }),
    });
  };

  const handleRemoveCard = (userCardId: number) => {
    removeCard.mutate(userCardId, {
      onError: () => setInlineNotice({ tone: 'error', message: 'Card could not be removed. Please try again.' }),
    });
  };

  const handleEditCard = (card: UserCardWithDetails) => {
    setEditingCard(card);
    setEditingName(card.displayName ?? '');
    setEditingLast4(card.last4Digits ?? '');
  };

  const handleSaveEdit = async () => {
    if (!editingCard) return;

    const trimmedName = editingName.trim();
    const digits = editingLast4.replace(/\D/g, '').slice(0, 4);

    if (trimmedName.length < 2) {
      setInlineNotice({ tone: 'error', message: 'Card name must be at least 2 characters.' });
      return;
    }

    if (digits.length > 0 && digits.length !== 4) {
      setInlineNotice({ tone: 'error', message: 'Last 4 digits must be exactly 4 numbers.' });
      return;
    }

    try {
      await updateCard.mutateAsync({
        userCardId: editingCard.id,
        displayName: trimmedName,
        last4Digits: digits.length === 4 ? digits : null,
      });
      setEditingCard(null);
      setEditingName('');
      setEditingLast4('');
      setInlineNotice({ tone: 'success', message: 'Card details were saved.' });
    } catch {
      setInlineNotice({ tone: 'error', message: 'Card could not be updated. Please try again.' });
    }
  };

  return (
    <SafeAreaView style={s.container} edges={['top']}>
      {/* Header */}
      <View style={s.header}>
        <Animated.View
          style={s.headerRow}
          entering={FadeInDown
            .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
            .delay(withMotionStagger(0, 50, reducedMotion))
            .easing(MOTION_LANGUAGE.easings.standard)}
        >
          <Text style={s.title}>My Cards</Text>
          <ScalePressable
            onPress={() => setShowAddModal(true)}
            hapticStyle="medium"
            scaleValue={0.93}
            accessibilityRole="button"
            accessibilityLabel="Add card"
            accessibilityHint="Open card browser to add a card to your wallet"
          >
            <LinearGradient
              colors={PRIMARY_ACTION_GRADIENT.colors}
              locations={PRIMARY_ACTION_GRADIENT.locations}
              start={PRIMARY_ACTION_GRADIENT.start}
              end={PRIMARY_ACTION_GRADIENT.end}
              style={s.addBtn}
            >
              <Plus size={18} color={colors.text.inverse} />
              <Text style={s.addBtnText}>Add</Text>
            </LinearGradient>
          </ScalePressable>
        </Animated.View>
      </View>
      {inlineNotice ? (
        <View style={[s.noticeBanner, inlineNotice.tone === 'error' ? s.noticeBannerError : s.noticeBannerSuccess]}>
          {inlineNotice.tone === 'error' ? (
            <WarningCircle size={16} color={colors.accent.danger} weight="fill" />
          ) : (
            <CheckCircle size={16} color={colors.accent.success} weight="fill" />
          )}
          <Text style={[s.noticeText, inlineNotice.tone === 'error' ? s.noticeTextError : s.noticeTextSuccess]}>
            {inlineNotice.message}
          </Text>
        </View>
      ) : null}

      {/* Card Wallet */}
      <Animated.View
        style={{
          flex: 1,
          minHeight: 0,
          paddingHorizontal: 16,
          paddingTop: 14,
          paddingBottom: 0,
        }}
        entering={FadeInUp
          .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
          .delay(withMotionStagger(1, 50, reducedMotion))
          .easing(MOTION_LANGUAGE.easings.standard)}
      >
        <View style={{ flex: 1, minHeight: 0 }}>
          <CardWallet
            cards={cards}
            onEditCard={handleEditCard}
            onRemoveCard={handleRemoveCard}
            isLoading={isLoading || addCard.isPending || removeCard.isPending || updateCard.isPending}
            headerComponent={<CardsMotionWalletHero cards={cards} />}
            emptyStateAccessory={
              <View style={s.gmailNudgeCard}>
                <Text style={s.gmailNudgeTitle}>{gmailNudgeCopy.title}</Text>
                <Text style={s.gmailNudgeDescription}>{gmailNudgeCopy.description}</Text>
                <ScalePressable
                  onPress={() => router.push(CARDS_DATA_ACCESS_ROUTE as never)}
                  style={s.gmailNudgeButton}
                  hapticStyle="light"
                  accessibilityRole="button"
                  accessibilityLabel={gmailNudgeCopy.ctaLabel}
                >
                  <Text style={s.gmailNudgeButtonText}>{gmailNudgeCopy.ctaLabel}</Text>
                </ScalePressable>
              </View>
            }
            bottomInset={tabBarHeight}
          />
        </View>
      </Animated.View>

      <AddCardModal
        visible={showAddModal}
        onClose={() => setShowAddModal(false)}
        onAddCard={handleAddCard}
      />

      <Modal
        visible={Boolean(editingCard)}
        transparent
        animationType="fade"
        onRequestClose={() => setEditingCard(null)}
      >
        <View style={s.modalBackdrop}>
          <View style={s.modalCard}>
            <Text style={s.modalTitle}>Edit Card</Text>

            <Text style={s.fieldLabel}>Card name</Text>
            <TextInput
              value={editingName}
              onChangeText={setEditingName}
              placeholder="My primary card"
              placeholderTextColor={colors.text.muted}
              style={s.fieldInput}
            />

            <Text style={s.fieldLabel}>Last 4 digits</Text>
            <TextInput
              value={editingLast4}
              onChangeText={(value) => setEditingLast4(value.replace(/\D/g, '').slice(0, 4))}
              placeholder="1234"
              placeholderTextColor={colors.text.muted}
              keyboardType="number-pad"
              maxLength={4}
              style={s.fieldInput}
            />

            <View style={s.modalActions}>
              <ScalePressable
                onPress={() => setEditingCard(null)}
                style={s.modalCancel}
                hapticStyle="light"
                accessibilityRole="button"
                accessibilityLabel="Cancel card edits"
              >
                <Text style={s.modalCancelText}>Cancel</Text>
              </ScalePressable>
              <ScalePressable
                onPress={handleSaveEdit}
                style={s.modalSave}
                hapticStyle="medium"
                disabled={updateCard.isPending}
                accessibilityRole="button"
                accessibilityLabel="Save card edits"
              >
                <Text style={s.modalSaveText}>{updateCard.isPending ? 'Saving...' : 'Save'}</Text>
              </ScalePressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function createStyles(c: ThemeColors, isLight: boolean) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: c.bg.primary },
    header: {
      paddingTop: 12,
      paddingBottom: 12,
      paddingHorizontal: 20,
      backgroundColor: c.bg.primary,
    },
    headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    title: { fontSize: 28, fontFamily: 'Satoshi-Black', color: c.text.primary },
    addBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: 24,
      borderWidth: 1,
      borderColor: c.border.default,
    },
    addBtnText: { fontSize: 14, fontFamily: 'Satoshi-Bold', color: c.text.inverse },
    gmailNudgeCard: {
      borderWidth: 1,
      borderColor: c.border.default,
      borderRadius: 12,
      backgroundColor: c.bg.elevated,
      padding: 12,
      gap: 8,
    },
    gmailNudgeTitle: {
      color: c.text.primary,
      fontSize: 14,
      fontFamily: 'Satoshi-Bold',
    },
    gmailNudgeDescription: {
      color: c.text.secondary,
      fontSize: 12,
      lineHeight: 18,
      fontFamily: 'Satoshi-Regular',
    },
    gmailNudgeButton: {
      alignSelf: 'flex-start',
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border.default,
      backgroundColor: c.surface.card,
    },
    gmailNudgeButtonText: {
      color: c.text.primary,
      fontSize: 12,
      fontFamily: 'Satoshi-Bold',
    },
    noticeBanner: {
      marginHorizontal: 20,
      marginBottom: 8,
      borderRadius: 10,
      borderWidth: 1,
      paddingHorizontal: 12,
      paddingVertical: 10,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    noticeBannerError: {
      borderColor: c.accent.danger + '35',
      backgroundColor: c.accent.danger + '12',
    },
    noticeBannerSuccess: {
      borderColor: c.accent.success + '35',
      backgroundColor: c.accent.success + '12',
    },
    noticeText: {
      flex: 1,
      fontSize: 12,
      lineHeight: 17,
      fontFamily: 'Satoshi-Medium',
    },
    noticeTextError: { color: c.accent.danger },
    noticeTextSuccess: { color: c.accent.success },
    modalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.55)',
      justifyContent: 'center',
      paddingHorizontal: 18,
    },
    modalCard: {
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border.default,
      backgroundColor: c.surface.card,
      padding: 16,
    },
    modalTitle: {
      color: c.text.primary,
      fontSize: 18,
      fontFamily: 'Satoshi-Bold',
      marginBottom: 12,
    },
    fieldLabel: {
      color: c.text.secondary,
      fontSize: 12,
      marginBottom: 6,
    },
    fieldInput: {
      borderWidth: 1,
      borderColor: c.border.default,
      borderRadius: 10,
      backgroundColor: c.border.subtle,
      color: c.text.primary,
      paddingHorizontal: 12,
      paddingVertical: 11,
      marginBottom: 12,
      fontSize: 14,
    },
    modalActions: {
      flexDirection: 'row',
      gap: 10,
      marginTop: 4,
    },
    modalCancel: {
      flex: 1,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border.default,
      backgroundColor: c.border.subtle,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 11,
    },
    modalCancelText: {
      color: c.text.secondary,
      fontSize: 14,
      fontFamily: 'Satoshi-Medium',
    },
    modalSave: {
      flex: 1,
      borderRadius: 10,
      backgroundColor: c.accent.primary,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 11,
    },
    modalSaveText: {
      color: c.text.inverse,
      fontSize: 14,
      fontFamily: 'Satoshi-Bold',
    },
  });
}
