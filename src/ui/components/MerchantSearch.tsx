import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TextInput, ScrollView, Alert, StyleSheet, Keyboard, Modal } from 'react-native';
import Animated, {
  FadeInDown,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { FlashList } from '@shopify/flash-list';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useRevealAboveTabBar } from '@/hooks/useRevealAboveTabBar';
import { useRouter } from 'expo-router';
import { MagnifyingGlass, X, Star, Clock, Sparkle, ArrowRight, Check, Microphone, MapPin } from 'phosphor-react-native';
import { useMerchantSearch } from '@/hooks/useMerchantSearch';
import { useRecommendations } from '@/hooks/useRecommendations';
import { resolveMerchantMcc } from '@/recommendation/merchantMcc';
import { useFavorites, useRecents, useAddRecent, useToggleFavorite } from '@/hooks/useFavorites';
import { useLocationSuggestions } from '@/hooks/useLocationSuggestions';
import RecommendationResults from './RecommendationResults';
import { RecommendationErrorBoundary } from './RecommendationErrorBoundary';
import type { Merchant } from '@/db/schema';
import { MerchantAvatar } from './MerchantAvatar';
import { ScalePressable } from '@/ui/design-system/pressables';
import { LIST_ITEM_ENTER } from '@/ui/design-system/animations';
import { useColors, useTheme } from '@/ui/design-system/ThemeProvider';
import type { ThemeColors } from '@/ui/design-system/theme';
import { MOTION_LANGUAGE } from '@/ui/motion/language';
import { useReducedMotion, withMotionStagger } from '@/ui/motion/reducedMotion';
import { triggerMotionHaptic } from '@/ui/motion/haptics';
import { MotionStage, SegmentedControl, SegmentedOption } from '@/ui/components/motion';
import { useUserPreference } from '@/hooks/useUserPreference';
import {
  buildCategoryAffinity,
  rankExploreCandidates,
  deriveCategoryChips,
  dedupeMerchantsById,
} from '@/ui/components/searchLandingRanking';
import { trackAnalyticsEvent } from '@/analytics/events';
import {
  parseMerchantSearchIntent,
  resolvePreferredChannel,
} from './merchantSearchIntent';
import { assessShareIntentText } from './shareIntentPolicy';
import {
  captureVoiceQueryFromRuntime,
  getVoiceQueryRuntimeInfo,
  requestVoiceQueryRuntimePermission,
} from './voiceQueryRuntimeBridge';
import { assessVoiceQueryDraft } from './voiceQueryPolicy';

const CHANNEL_LABELS: Record<string, string> = {
  online: 'Online',
  offline: 'Offline',
  app: 'App',
  upi: 'UPI',
  pos: 'POS',
};
const DEFAULT_RECOMMENDATION_AMOUNT = '1000';
const MAX_TRANSACTION_AMOUNT = 10_000_000;
const DATA_ACCESS_SETTINGS_BASE_ROUTE = '/(tabs)/settings?section=data_access';

function buildDataAccessSettingsRoute(source: string) {
  return `${DATA_ACCESS_SETTINGS_BASE_ROUTE}&source=${encodeURIComponent(source)}`;
}

interface MerchantSearchResult extends Merchant {
  confidence: number;
}

interface MerchantSearchProps {
  userId: number;
  initialQuery?: string | string[];
  initialMerchantId?: number;
  entrySource?: string | string[];
}

function parseChannelSupport(channelSupport: unknown): Record<string, unknown> {
  if (!channelSupport) return {};
  if (typeof channelSupport === 'string') {
    try {
      const parsed = JSON.parse(channelSupport);
      return typeof parsed === 'object' && parsed !== null ? parsed as Record<string, unknown> : {};
    } catch (error) {
      console.warn('Invalid channelSupport payload:', error);
      return {};
    }
  }
  if (typeof channelSupport === 'object') {
    return channelSupport as Record<string, unknown>;
  }
  return {};
}

function formatChannelLabel(channel: string) {
  return CHANNEL_LABELS[channel.toLowerCase()] ?? channel;
}


export default function MerchantSearch({
  userId,
  initialQuery,
  initialMerchantId,
  entrySource,
}: MerchantSearchProps) {
  const router = useRouter();
  const colors = useColors();
  const { mode } = useTheme();
  const isLight = mode === 'light';
  const s = useMemo(() => createStyles(colors, isLight), [colors, isLight]);
  const ACCENT_COLORS = useMemo(
    () => [colors.accent.primary],
    [colors.accent.primary],
  );

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedMerchant, setSelectedMerchant] = useState<MerchantSearchResult | null>(null);
  const [amount, setAmount] = useState<string>('');
  const [selectedChannel, setSelectedChannel] = useState<string | null>(null);
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [lockedMerchantId, setLockedMerchantId] = useState<number | null>(null);
  const [voiceEntryOpen, setVoiceEntryOpen] = useState(false);
  const [voiceDraft, setVoiceDraft] = useState('');
  const [voiceCaptureLoading, setVoiceCaptureLoading] = useState(false);
  const appliedInitialQuery = useRef(false);
  const appliedInitialMerchant = useRef(false);
  const appliedEntrySourceIntent = useRef(false);
  const lastRecommendationRequestKey = useRef<string | null>(null);
  const lastRecommendationLoadedKey = useRef<string | null>(null);
  const lastNoCardsKey = useRef<string | null>(null);
  const { value: defaultChannelPreference } = useUserPreference(userId, 'default_payment_channel', 'online');
  const { value: voiceQueryEnabledRaw } = useUserPreference(userId, 'voice_query_enabled', 'false');
  const { value: shareIntentEnabledRaw } = useUserPreference(userId, 'share_intent_enabled', 'true');
  const typedIntent = useMemo(() => parseMerchantSearchIntent(searchTerm), [searchTerm]);
  const initialIntent = useMemo(() => {
    const queryValue = Array.isArray(initialQuery) ? initialQuery[0] : initialQuery;
    return parseMerchantSearchIntent(queryValue ?? '');
  }, [initialQuery]);
  const incomingSource = useMemo(
    () => (Array.isArray(entrySource) ? entrySource[0] : entrySource)?.toLowerCase?.() ?? 'manual',
    [entrySource]
  );
  const hasIncomingPrefill = useMemo(() => {
    const queryValue = Array.isArray(initialQuery) ? initialQuery[0] : initialQuery;
    return Boolean(queryValue?.trim());
  }, [initialQuery]);
  const voiceQueryEnabled = voiceQueryEnabledRaw === 'true';
  const shareIntentEnabled = shareIntentEnabledRaw === 'true';
  const activeMerchantQuery = typedIntent.merchantQuery;

  const reducedMotion = useReducedMotion();
  const tabBarHeight = useBottomTabBarHeight();
  const { reveal, scrollProps } = useRevealAboveTabBar(tabBarHeight);
  const searchFocusProgress = useSharedValue(0);

  useEffect(() => {
    searchFocusProgress.value = withTiming(isSearchFocused ? 1 : 0, {
      duration: reducedMotion ? 0 : MOTION_LANGUAGE.durations.enter,
      easing: MOTION_LANGUAGE.easings.standard,
    });
  }, [isSearchFocused, reducedMotion, searchFocusProgress]);

  useEffect(() => {
    if (appliedInitialQuery.current) return;
    const queryValue = Array.isArray(initialQuery) ? initialQuery[0] : initialQuery;
    if (!queryValue) return;
    setSearchTerm(queryValue);
    appliedInitialQuery.current = true;
  }, [initialQuery]);

  useEffect(() => {
    trackAnalyticsEvent('recommendation_funnel_viewed', { userId, screen: 'merchant_search' }, { dedupeMs: 10_000 });
  }, [userId]);

  const searchBarAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + 0.015 * searchFocusProgress.value }],
    borderColor: searchFocusProgress.value > 0.5 ? colors.accent.primary + '88' : colors.border.default,
    shadowOpacity: 0.15 * searchFocusProgress.value,
    shadowRadius: 12 * searchFocusProgress.value,
  }));

  const cancelAnimatedStyle = useAnimatedStyle(() => ({
    opacity: withTiming(searchTerm.length > 0 ? 1 : 0, {
      duration: reducedMotion ? 0 : MOTION_LANGUAGE.durations.state,
      easing: MOTION_LANGUAGE.easings.standard,
    }),
    transform: [
      {
        translateX: withTiming(searchTerm.length > 0 ? 0 : 6, {
          duration: reducedMotion ? 0 : MOTION_LANGUAGE.durations.state,
          easing: MOTION_LANGUAGE.easings.standard,
        }),
      },
    ],
  }));

  const { results, isSearching, allMerchants } = useMerchantSearch(activeMerchantQuery);
  const locationSuggestions = useLocationSuggestions(userId, allMerchants);
  const { favorites } = useFavorites(userId);
  const { recents } = useRecents(userId);
  const addRecentMutation = useAddRecent(userId);
  const toggleFavoriteMutation = useToggleFavorite(userId);

  const amountNumber = useMemo(() => {
    if (!amount) return null;
    const parsed = Number.parseFloat(amount);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > MAX_TRANSACTION_AMOUNT) {
      return null;
    }
    return parsed;
  }, [amount]);
  const {
    recommendations,
    missingRuleCards,
    deadlineNudges,
    ruleVersionRegistry,
    experimentAssignments,
    isLoading: recommendationsLoading,
    hasNoCards,
    error: recommendationsError,
  } = useRecommendations(
    selectedMerchant?.id || null,
    selectedMerchant?.name || null,
    selectedMerchant?.primaryCategory || null,
    selectedChannel,
    amountNumber,
    userId,
    resolveMerchantMcc(selectedMerchant?.metadata)
  );

  const nearbyMerchants = useMemo(
    () =>
      locationSuggestions.enabled && locationSuggestions.permission === 'granted'
        ? locationSuggestions.suggestions
        : [],
    [
      locationSuggestions.enabled,
      locationSuggestions.permission,
      locationSuggestions.suggestions,
    ]
  );

  const recentCategoryAffinity = useMemo(
    () => buildCategoryAffinity(favorites, recents, nearbyMerchants),
    [favorites, recents, nearbyMerchants]
  );

  const favoriteIds = useMemo(() => new Set(favorites.map((m) => m.id)), [favorites]);
  const recentIds = useMemo(() => new Set(recents.map((m) => m.id)), [recents]);
  const nearbyIds = useMemo(() => new Set(nearbyMerchants.map((m) => m.id)), [nearbyMerchants]);

  const landingRecents = useMemo(() => recents.slice(0, 4), [recents]);
  const landingNearby = useMemo(() => nearbyMerchants.slice(0, 4), [nearbyMerchants]);

  const exploreCandidates = useMemo(() => {
    const suppressedIds = new Set<number>([
      ...Array.from(favoriteIds),
      ...Array.from(recentIds),
      ...Array.from(nearbyIds),
    ]);
    return rankExploreCandidates(
      allMerchants,
      suppressedIds,
      recentCategoryAffinity,
      defaultChannelPreference
    );
  }, [allMerchants, defaultChannelPreference, favoriteIds, recentIds, nearbyIds, recentCategoryAffinity]);

  const landingExplore = useMemo(
    () => dedupeMerchantsById(exploreCandidates.map((entry) => entry.merchant)).slice(0, 6),
    [exploreCandidates]
  );

  const landingTrendingCategories = useMemo(
    () => deriveCategoryChips(favorites, recents, nearbyMerchants, landingExplore, 4),
    [favorites, recents, nearbyMerchants, landingExplore]
  );

  const landingRecentTiles = useMemo(() => dedupeMerchantsById(landingRecents).slice(0, 4), [landingRecents]);
  const landingNearbyTiles = useMemo(() => dedupeMerchantsById(landingNearby).slice(0, 4), [landingNearby]);

  const landingCategoryChips = useMemo(() => {
    const fallback = ['dining', 'groceries', 'shopping', 'travel'];
    const merged = [...landingTrendingCategories, ...fallback];
    const seen = new Set<string>();
    const chips: string[] = [];
    for (const item of merged) {
      const key = item.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      chips.push(key);
      if (chips.length >= 5) break;
    }
    return chips;
  }, [landingTrendingCategories]);

  const hasLandingModules =
    favorites.length > 0 ||
    landingRecentTiles.length > 0 ||
    (locationSuggestions.enabled && (landingNearbyTiles.length > 0 || locationSuggestions.permission !== 'granted')) ||
    landingExplore.length > 0;

  useEffect(() => {
    trackAnalyticsEvent('search_landing_viewed', {
      userId,
      favoritesCount: favorites.length,
      recentsCount: recents.length,
      nearbyCount: nearbyMerchants.length,
      exploreCount: landingExplore.length,
    }, { dedupeMs: 15_000 });
  }, [userId, favorites.length, recents.length, nearbyMerchants.length, landingExplore.length]);

  const clearSearch = () => {
    setSearchTerm('');
    setSelectedMerchant(null);
    setAmount('');
    setSelectedChannel(null);
    setLockedMerchantId(null);
  };

  const selectMerchantWithIntent = useCallback((
    merchant: MerchantSearchResult | Merchant,
    intentOverride = typedIntent
  ) => {
    setLockedMerchantId(merchant.id);
    triggerMotionHaptic('selection');
    Keyboard.dismiss();
    setSelectedMerchant(merchant as MerchantSearchResult);
    setSearchTerm('');
    setAmount(
      intentOverride.amount && intentOverride.amount > 0
        ? String(intentOverride.amount)
        : DEFAULT_RECOMMENDATION_AMOUNT
    );
    const availableChannels = Object.keys(parseChannelSupport(merchant.channelSupport));
    const fallbackChannel = merchant.defaultChannel || availableChannels[0] || null;
    const preferredChannel = availableChannels.includes(defaultChannelPreference)
      ? defaultChannelPreference
      : fallbackChannel;
    setSelectedChannel(resolvePreferredChannel(intentOverride.channel, availableChannels, preferredChannel));
    setIsSearchFocused(false);
    addRecentMutation.mutate(merchant.id);
    trackAnalyticsEvent('recommendation_merchant_selected', {
      userId,
      merchantId: merchant.id,
      merchantName: merchant.name,
      category: merchant.primaryCategory,
    });
    setLockedMerchantId(null);
  }, [addRecentMutation, defaultChannelPreference, typedIntent, userId]);

  const handleMerchantSelect = useCallback(
    (merchant: MerchantSearchResult | Merchant, intentOverride = typedIntent) => {
      selectMerchantWithIntent(merchant, intentOverride);
    },
    [selectMerchantWithIntent, typedIntent]
  );

  useEffect(() => {
    if (appliedEntrySourceIntent.current) return;
    if (allMerchants.length === 0) return;
    const queryValue = Array.isArray(initialQuery) ? initialQuery[0] : initialQuery;
    if (!queryValue || queryValue.trim().length < 2) return;
    if (incomingSource !== 'share' && incomingSource !== 'voice') return;

    if (incomingSource === 'share' && !shareIntentEnabled) {
      appliedEntrySourceIntent.current = true;
      trackAnalyticsEvent('share_intake_blocked', { userId, reason: 'consent_disabled' });
      Alert.alert(
        'Enable shared-intent intake',
        'Turn on Share-to-search intake in Settings to prefill search from shared text.',
        [
          { text: 'Not now', style: 'cancel' },
          {
            text: 'Open Settings',
            onPress: () => router.push(buildDataAccessSettingsRoute('merchant_search_share_intake') as never),
          },
        ]
      );
      return;
    }

    const shareAssessment = assessShareIntentText(queryValue, allMerchants);
    if (shareAssessment.merchantHint) {
      const matchedMerchant = allMerchants.find((item) => item.id === shareAssessment.merchantHint?.merchantId);
      if (matchedMerchant) {
        selectMerchantWithIntent(
          { ...matchedMerchant, confidence: 100 },
          {
            ...shareAssessment.parsedIntent,
            merchantQuery: matchedMerchant.name,
          }
        );
        appliedEntrySourceIntent.current = true;
        trackAnalyticsEvent('share_intake_applied', {
          userId,
          source: incomingSource,
          merchantId: matchedMerchant.id,
          merchantName: matchedMerchant.name,
          quality: shareAssessment.quality,
          reasonCodes: shareAssessment.reasonCodes.join(','),
        });
        return;
      }
    }

    if (shareAssessment.quality === 'reject') {
      appliedEntrySourceIntent.current = true;
      trackAnalyticsEvent('share_intake_no_match', {
        userId,
        source: incomingSource,
        queryLength: queryValue.length,
        quality: shareAssessment.quality,
        reasonCodes: shareAssessment.reasonCodes.join(','),
      });
      return;
    }

    const fallbackQuery = shareAssessment.prefillQuery || queryValue;
    setSearchTerm(fallbackQuery);
    appliedEntrySourceIntent.current = true;
    trackAnalyticsEvent('share_intake_no_match', {
      userId,
      source: incomingSource,
      queryLength: queryValue.length,
      quality: shareAssessment.quality,
      reasonCodes: shareAssessment.reasonCodes.join(','),
    });
  }, [
    allMerchants,
    incomingSource,
    initialQuery,
    router,
    selectMerchantWithIntent,
    shareIntentEnabled,
    userId,
  ]);

  useEffect(() => {
    if (appliedInitialMerchant.current) return;
    if (!initialMerchantId || initialMerchantId <= 0) return;
    if (allMerchants.length === 0) return;

    const merchant = allMerchants.find((item) => item.id === initialMerchantId);
    if (!merchant) {
      appliedInitialMerchant.current = true;
      return;
    }

    appliedInitialMerchant.current = true;
    selectMerchantWithIntent(
      {
        ...merchant,
        confidence: 100,
      },
      initialIntent
    );
  }, [allMerchants, initialIntent, initialMerchantId, selectMerchantWithIntent]);

  const handleFavoriteToggleFromRecent = useCallback(
    (merchantId: number) => {
      triggerMotionHaptic('favoriteToggled');
      toggleFavoriteMutation.mutate(merchantId);
    },
    [toggleFavoriteMutation]
  );

  const handleRemoveFavorite = useCallback(
    (merchantId: number, merchantName: string) => {
      Alert.alert(
        'Remove Favorite',
        `Remove ${merchantName} from favorites?`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Remove',
            style: 'destructive',
            onPress: () => {
              triggerMotionHaptic('favoriteToggled');
              toggleFavoriteMutation.mutate(merchantId);
            },
          },
        ]
      );
    },
    [toggleFavoriteMutation]
  );

  const clearSelection = () => {
    setSelectedMerchant(null);
    setAmount('');
    setSelectedChannel(null);
    setLockedMerchantId(null);
  };

  const setQuickAmount = (value: number) => {
    triggerMotionHaptic('selection');
    setAmount(value.toString());
  };

  const openVoiceEntry = async () => {
    if (!voiceQueryEnabled) {
      trackAnalyticsEvent('voice_entry_disabled', { userId, reason: 'consent_disabled' });
      Alert.alert(
        'Enable voice query',
        'Turn on Voice query (beta) in Settings before using guided voice entry.',
        [
          { text: 'Not now', style: 'cancel' },
          {
            text: 'Open Settings',
            onPress: () => router.push(buildDataAccessSettingsRoute('merchant_search_voice_query') as never),
          },
        ]
      );
      return;
    }
    setVoiceDraft(searchTerm);
    setVoiceEntryOpen(true);
    const voiceRuntime = getVoiceQueryRuntimeInfo();
    trackAnalyticsEvent('voice_entry_opened', {
      userId,
      runtimeProvider: voiceRuntime.provider,
      runtimeAvailable: voiceRuntime.available,
    });

    if (!voiceRuntime.available) {
      trackAnalyticsEvent('voice_runtime_capture', {
        userId,
        status: 'unavailable',
        provider: voiceRuntime.provider,
        transcriptLength: 0,
      });
      return;
    }

    if (voiceRuntime.permissionGranted === false) {
      const permissionResult = await requestVoiceQueryRuntimePermission();
      trackAnalyticsEvent('voice_runtime_capture', {
        userId,
        status: `permission_${permissionResult.status}`,
        provider: permissionResult.provider,
        transcriptLength: 0,
      });
      if (!permissionResult.permissionGranted) {
        return;
      }
    }

    if (voiceCaptureLoading) return;
    setVoiceCaptureLoading(true);
    try {
      const capture = await captureVoiceQueryFromRuntime({
        language: 'en-IN',
        prompt: 'Speak merchant, amount, and payment channel',
      });
      trackAnalyticsEvent('voice_runtime_capture', {
        userId,
        status: capture.status,
        provider: capture.provider,
        transcriptLength: capture.transcript?.length ?? 0,
      });
      if (capture.status === 'success' && capture.transcript) {
        setVoiceDraft(capture.transcript);
      }
    } finally {
      setVoiceCaptureLoading(false);
    }
  };

  const applyVoiceEntry = () => {
    const assessment = assessVoiceQueryDraft(voiceDraft);
    const next = assessment.suggestedQuery;
    if (assessment.readiness === 'empty' || !next) {
      setVoiceEntryOpen(false);
      return;
    }
    triggerMotionHaptic('selection');
    setSearchTerm(next);
    setVoiceEntryOpen(false);
    trackAnalyticsEvent('voice_entry_applied', {
      userId,
      hasAmount: assessment.parsedIntent.amount !== null,
      hasChannel: assessment.parsedIntent.channel !== null,
      length: next.length,
      readiness: assessment.readiness,
      reasonCodes: assessment.reasons.join(','),
    });
  };

  const getConfidenceColor = (confidence: number) => {
    if (confidence >= 90) return colors.accent.success;
    if (confidence >= 70) return colors.accent.success;
    return colors.text.muted;
  };

  const renderMerchantItem = ({ item, index }: { item: MerchantSearchResult; index: number }) => {
    const channelSupport = parseChannelSupport(item.channelSupport);
    const supportedChannels = Object.keys(channelSupport || {});
    const accentColor = ACCENT_COLORS[index % ACCENT_COLORS.length];
    const isLocked = lockedMerchantId === item.id;
    const primaryChannels = supportedChannels.slice(0, 2).map(formatChannelLabel).join(' · ');
    const extraChannels = supportedChannels.length > 2 ? ` +${supportedChannels.length - 2}` : '';

    return (
      <Animated.View
        entering={LIST_ITEM_ENTER.delay(withMotionStagger(index, 50, reducedMotion))}
        layout={LinearTransition
          .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.state)
          .easing(MOTION_LANGUAGE.easings.standard)}
      >
        <ScalePressable
          onPress={() => handleMerchantSelect(item)}
          style={[
            s.resultCard,
            { borderLeftColor: accentColor, borderLeftWidth: 3 },
            isLocked && { borderColor: colors.accent.primary, borderWidth: 1.5 },
          ]}
          hapticStyle="light"
          accessibilityRole="button"
          accessibilityLabel={`${item.name}, ${item.primaryCategory}`}
          accessibilityHint="Select merchant and continue to recommendations"
        >
          <View style={s.resultCardInner}>
            <View style={s.resultLeftCluster}>
              <MerchantAvatar merchantName={item.name} size={40} borderRadius={12} accentColor={accentColor} />
              <View style={{ flex: 1 }}>
                <Text style={s.resultName}>{item.name}</Text>
                <View style={s.resultMetaRow}>
                  <View style={[s.categoryPill, { backgroundColor: accentColor + '25' }]}>
                    <Text style={[s.categoryPillText, { color: accentColor }]}>
                      {item.primaryCategory}
                    </Text>
                  </View>
                  {item.confidence < 100 && (
                    <Text style={{ fontSize: 11, color: getConfidenceColor(item.confidence) }}>
                      {item.confidence}% match
                    </Text>
                  )}
                </View>
              </View>
            </View>
            <View style={s.channelRow}>
              <Text style={s.channelSummary} numberOfLines={1}>
                {supportedChannels.length > 0 ? `${primaryChannels}${extraChannels}` : 'No channel data'}
              </Text>
              {isLocked ? (
                <Check size={16} color={colors.accent.primary} />
              ) : (
                <ArrowRight size={16} color={colors.text.muted} />
              )}
            </View>
          </View>
        </ScalePressable>
      </Animated.View>
    );
  };

  const selectedMerchantChannels = useMemo(
    () => (selectedMerchant ? Object.keys(parseChannelSupport(selectedMerchant.channelSupport)) : []),
    [selectedMerchant]
  );

  const channelOptions = useMemo<SegmentedOption[]>(
    () =>
      selectedMerchantChannels.map((channel) => ({
        key: channel,
        label: formatChannelLabel(channel),
      })),
    [selectedMerchantChannels]
  );

  const selectedChannelIndex = channelOptions.findIndex((option) => option.key === selectedChannel);

  const showResults =
    selectedMerchant && selectedChannel && amountNumber && amountNumber > 0;
  const recommendationContextKey = selectedMerchant && selectedChannel && amountNumber
    ? `${selectedMerchant.id}:${selectedChannel}:${Math.round(amountNumber)}`
    : null;

  useEffect(() => {
    if (!recommendationContextKey || !selectedMerchant || !amountNumber || amountNumber <= 0 || !selectedChannel) return;
    if (lastRecommendationRequestKey.current === recommendationContextKey) return;
    lastRecommendationRequestKey.current = recommendationContextKey;
    trackAnalyticsEvent('recommendation_requested', {
      userId,
      merchantId: selectedMerchant.id,
      merchantName: selectedMerchant.name,
      channel: selectedChannel,
      amount: Math.round(amountNumber),
    });
  }, [amountNumber, recommendationContextKey, selectedChannel, selectedMerchant, userId]);

  useEffect(() => {
    if (!recommendationContextKey || !showResults || !hasNoCards) return;
    if (lastNoCardsKey.current === recommendationContextKey) return;
    lastNoCardsKey.current = recommendationContextKey;
    trackAnalyticsEvent('recommendation_no_cards', {
      userId,
      context: recommendationContextKey,
    });
  }, [hasNoCards, recommendationContextKey, showResults, userId]);

  useEffect(() => {
    if (!activeMerchantQuery || activeMerchantQuery.length < 2) return;
    if (results.length !== 1) return;
    if (typedIntent.amount === null && typedIntent.channel === null) return;
    const soleResult = results[0];
    if (!soleResult) return;
    setLockedMerchantId(soleResult.id);
  }, [activeMerchantQuery, results, typedIntent.amount, typedIntent.channel]);

  useEffect(() => {
    if (!recommendationContextKey || !showResults) return;
    if (recommendationsLoading) return;
    if (!recommendations || recommendations.length === 0) return;

    const loadedKey = `${recommendationContextKey}:${recommendations[0].userCardId}:${recommendations.length}`;
    if (lastRecommendationLoadedKey.current === loadedKey) return;
    lastRecommendationLoadedKey.current = loadedKey;

    trackAnalyticsEvent('recommendation_loaded', {
      userId,
      context: recommendationContextKey,
      resultCount: recommendations.length,
      topCardId: recommendations[0].cardDbId,
      topCardName: recommendations[0].cardName,
    });
  }, [recommendationContextKey, recommendations, recommendationsLoading, showResults, userId]);

  useEffect(() => {
    if (!locationSuggestions.enabled) return;
    if (locationSuggestions.permission !== 'granted') return;
    if (locationSuggestions.suggestions.length === 0) return;
    trackAnalyticsEvent(
      'location_suggestions_loaded',
      {
        userId,
        region: locationSuggestions.regionLabel ?? 'unknown',
        count: locationSuggestions.suggestions.length,
      },
      { dedupeMs: 15_000 }
    );
  }, [
    locationSuggestions.enabled,
    locationSuggestions.permission,
    locationSuggestions.regionLabel,
    locationSuggestions.suggestions.length,
    userId,
  ]);

  const renderLandingMerchantTile = useCallback((
    merchant: Merchant,
    index: number,
    options?: {
      source?: 'favorite' | 'recent' | 'nearby' | 'explore';
      fullWidth?: boolean;
      isHero?: boolean;
    }
  ) => {
    const source = options?.source ?? 'explore';
    const isHero = options?.isHero;
    const accentColor = ACCENT_COLORS[index % ACCENT_COLORS.length];
    const support = parseChannelSupport(merchant.channelSupport);
    const channels = Object.keys(support).map((key) => formatChannelLabel(key)).slice(0, 2);
    const channelText = channels.length > 0
      ? channels.join(' · ')
      : formatChannelLabel(merchant.defaultChannel || defaultChannelPreference);

    const onLongPress =
      source === 'favorite'
        ? () => handleRemoveFavorite(merchant.id, merchant.name)
        : source === 'recent'
          ? () => handleFavoriteToggleFromRecent(merchant.id)
          : undefined;

    return (
      <Animated.View
        key={`${source}-${merchant.id}`}
        entering={FadeInDown
          .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.enter)
          .delay(withMotionStagger(index, 42, reducedMotion))
          .springify()
          .damping(16)
        }
        layout={LinearTransition
          .duration(reducedMotion ? 1 : MOTION_LANGUAGE.durations.state)
          .easing(MOTION_LANGUAGE.easings.standard)}
        style={[
          isHero ? s.bentoWrapHero : (options?.fullWidth ? s.bentoWrapFull : s.bentoWrapHalf),
          source === 'favorite' && s.bentoWrapFavorite
        ]}
      >
        <ScalePressable
          onPress={() => {
            trackAnalyticsEvent('search_landing_tile_tapped', {
              userId,
              merchantId: merchant.id,
              merchantName: merchant.name,
              source,
              position: index,
            });
            handleMerchantSelect(merchant);
          }}
          onLongPress={onLongPress}
          style={s.bentoTile}
          hapticStyle="light"
          scaleValue={0.96}
        >
          <View style={s.bentoTileHeader}>
            <MerchantAvatar merchantName={merchant.name} size={isHero ? 48 : 42} borderRadius={14} accentColor={accentColor} />
            <View style={[s.bentoCategoryPill, { backgroundColor: accentColor + '15' }]}>
              <Text style={[s.bentoCategoryText, { color: accentColor }]}>{merchant.primaryCategory}</Text>
            </View>
          </View>

          <View style={s.bentoTileFooter}>
            <Text style={[s.bentoTileName, isHero && { fontSize: 18 }]} numberOfLines={1}>{merchant.name}</Text>
            <Text style={s.bentoTileMeta} numberOfLines={1}>
              {channelText}
            </Text>
          </View>
        </ScalePressable>
      </Animated.View>
    );
  }, [
    ACCENT_COLORS,
    defaultChannelPreference,
    handleFavoriteToggleFromRecent,
    handleMerchantSelect,
    handleRemoveFavorite,
    reducedMotion,
    s.bentoCategoryPill,
    s.bentoCategoryText,
    s.bentoTile,
    s.bentoTileFooter,
    s.bentoTileHeader,
    s.bentoTileMeta,
    s.bentoTileName,
    s.bentoWrapFavorite,
    s.bentoWrapFull,
    s.bentoWrapHalf,
    s.bentoWrapHero,
    userId,
  ]);

  return (
    <View style={{ flex: 1, backgroundColor: selectedMerchant ? colors.bg.primary : colors.bg.secondary }}>
      {/* -- Merchant Selected Flow -- */}
      {selectedMerchant ? (
        <ScrollView
          {...scrollProps}
          style={{ flex: 1 }}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: tabBarHeight + 18 }}
        >
          {/* Selected Merchant Header */}
          <MotionStage index={0}>
            <View style={s.selectedHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <View style={{ flex: 1 }}>
                  <Text style={s.selectedName}>{selectedMerchant.name}</Text>
                  <View style={[s.categoryPill, { backgroundColor: colors.accent.primary + '22', alignSelf: 'flex-start', marginTop: 6 }]}>
                    <Text style={[s.categoryPillText, { color: colors.accent.primary }]}>
                      {selectedMerchant.primaryCategory}
                    </Text>
                  </View>
                </View>
                <ScalePressable
                  onPress={clearSelection}
                  style={s.closeBtn}
                  hapticStyle="light"
                >
                  <X size={18} color={colors.text.primary} />
                </ScalePressable>
              </View>
            </View>
          </MotionStage>

          <MotionStage index={1} direction="down" style={s.contextBar}>
            <Text style={s.contextBarText}>
              {selectedMerchant.name} · {selectedMerchant.primaryCategory} · {formatChannelLabel(selectedChannel || selectedMerchant.defaultChannel)} · {'\u20B9'}{amount || '\u2014'}
            </Text>
          </MotionStage>

          {!showResults && (
            <MotionStage index={2} direction="down" style={s.selectionHintCard}>
              <View style={s.selectionHintIcon}>
                <Sparkle size={14} color={colors.accent.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.selectionHintTitle}>Next: set amount and payment mode</Text>
                <Text style={s.selectionHintSubtitle}>We’ll rank your cards once both are set.</Text>
              </View>
            </MotionStage>
          )}

          {/* Amount Input */}
          <MotionStage index={showResults ? 2 : 3}>
            <View style={s.section}>
              <Text style={s.sectionLabel}>How much are you spending?</Text>

              {/* Quick Amounts */}
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
                {[500, 1000, 2000, 5000].map((value, i) => {
                  const isActive = amount === value.toString();
                  return (
                    <ScalePressable
                      key={value}
                      onPress={() => setQuickAmount(value)}
                      style={[
                        s.quickChip,
                        isActive
                          ? { backgroundColor: colors.accent.primary }
                          : { backgroundColor: colors.interactive.secondaryBg, borderWidth: 1, borderColor: colors.border.default },
                      ]}
                      hapticStyle="light"
                      scaleValue={0.93}
                    >
                      <Text style={[
                        s.quickChipText,
                        isActive ? { color: colors.text.inverse, fontWeight: '700' } : { color: colors.text.secondary },
                      ]}>
                        {'\u20B9'}{value.toLocaleString()}
                      </Text>
                    </ScalePressable>
                  );
                })}
              </View>

              {/* Custom Amount */}
              <View style={s.amountInputRow}>
                <Text style={s.rupeeSign}>{'\u20B9'}</Text>
                <TextInput
                  style={s.amountInput}
                  placeholder="Or enter custom amount"
                  placeholderTextColor={colors.text.muted}
                  value={amount}
                  onChangeText={(value) => setAmount(value.replace(/[^\d]/g, ''))}
                  keyboardType="numeric"
                />
              </View>
            </View>
          </MotionStage>

          {/* Channel Selector */}
          <MotionStage index={showResults ? 3 : 4}>
            <View style={s.section}>
              <Text style={s.sectionLabel}>How will you pay?</Text>
              {channelOptions.length > 0 && (
                <SegmentedControl
                  options={channelOptions}
                  value={selectedChannelIndex >= 0 ? selectedChannelIndex : 0}
                  onChange={(index) => {
                    const next = channelOptions[index]?.key ?? null;
                    setSelectedChannel(next);
                    triggerMotionHaptic('selection');
                  }}
                />
              )}
            </View>
          </MotionStage>

          {/* Results */}
          {showResults && (
            <MotionStage index={5} style={{ padding: 20 }}>
              <RecommendationErrorBoundary
                resetKey={`${selectedMerchant.id}:${selectedChannel ?? 'none'}:${amountNumber ?? 0}`}
              >
                <RecommendationResults
                  recommendations={recommendations}
                  missingRuleCards={missingRuleCards}
                  isLoading={recommendationsLoading}
                  hasNoCards={hasNoCards}
                  error={recommendationsError}
                  merchantName={selectedMerchant.name}
                  merchantCategory={selectedMerchant.primaryCategory}
                  merchantId={selectedMerchant.id}
                  userId={userId}
                  amount={amountNumber}
                  channel={selectedChannel}
                  deadlineNudges={deadlineNudges}
                  onPanelOpened={reveal}
                  ruleVersionRegistry={ruleVersionRegistry}
                  experimentAssignments={experimentAssignments}
                />
              </RecommendationErrorBoundary>
            </MotionStage>
          )}
        </ScrollView>
      ) : (
        /* -- Search Mode -- */
        <>
          {/* Search Input */}
          <MotionStage index={0} style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 4 }}>
            <Animated.View style={[s.searchBarOuter, searchBarAnimatedStyle]}>
              <MagnifyingGlass size={18} color={colors.text.muted} />
              <TextInput
                style={s.searchInput}
                placeholder="Search merchants"
                placeholderTextColor={colors.text.muted}
                value={searchTerm}
                onChangeText={setSearchTerm}
                autoFocus={hasIncomingPrefill}
                onSubmitEditing={() => {
                  if (results.length > 0) {
                    handleMerchantSelect(results[0], typedIntent);
                  }
                }}
                onFocus={() => setIsSearchFocused(true)}
                onBlur={() => setIsSearchFocused(false)}
                accessibilityLabel="Search merchants"
              />
              <ScalePressable
                onPress={openVoiceEntry}
                hapticStyle="light"
                style={[s.inlineActionButton, !voiceQueryEnabled && { opacity: 0.55 }]}
                accessibilityRole="button"
                accessibilityLabel="Voice query entry"
              >
                <Microphone size={16} color={voiceQueryEnabled ? colors.accent.primary : colors.text.muted} />
              </ScalePressable>
              <Animated.View style={cancelAnimatedStyle}>
                <ScalePressable
                  onPress={clearSearch}
                  hapticStyle="light"
                  disabled={searchTerm.length === 0}
                  accessibilityRole="button"
                  accessibilityLabel="Clear merchant search"
                >
                  <X size={18} color={colors.text.muted} />
                </ScalePressable>
              </Animated.View>
            </Animated.View>

            {/* Status metadata */}
            <View style={s.statusMetaWrap}>
              {isSearching && (
                <View style={s.statusNeutralPill}>
                  <Text style={s.statusNeutralPillText}>Searching…</Text>
                </View>
              )}
              {!isSearching && searchTerm.length > 0 && activeMerchantQuery.length === 0 && (
                <View style={s.statusHintPill}>
                  <Text style={s.statusHintPillText}>Add a merchant name to search</Text>
                </View>
              )}
              {!isSearching && activeMerchantQuery.length > 0 && activeMerchantQuery.length < 2 && (
                <View style={s.statusNeutralPill}>
                  <Text style={s.statusNeutralPillText}>Keep typing to search</Text>
                </View>
              )}
              {!isSearching && activeMerchantQuery.length >= 2 && results.length === 0 && (
                <View style={s.statusNeutralPill}>
                  <Text style={s.statusNeutralPillText}>No match — try a different name or spelling</Text>
                </View>
              )}
              {!isSearching && results.length > 0 && (
                <View style={s.statusCountPill}>
                  <Text style={s.statusCountPillText}>
                    {results.length} match{results.length !== 1 ? 'es' : ''} found
                  </Text>
                </View>
              )}
              {!isSearching && (typedIntent.amount !== null || typedIntent.channel !== null) && (
                <View style={s.intentPill}>
                  <Text style={s.intentPillText}>
                    {typedIntent.amount ? `\u20B9${typedIntent.amount.toLocaleString()}` : 'Amount'}
                    {typedIntent.channel ? ` · ${formatChannelLabel(typedIntent.channel)}` : ''}
                  </Text>
                </View>
              )}
            </View>
          </MotionStage>

          {/* Favorites / Recents or Results */}
          {activeMerchantQuery === '' ? (
            <ScrollView
              style={{ flex: 1 }}
              showsVerticalScrollIndicator={false}
              keyboardDismissMode="on-drag"
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingBottom: tabBarHeight + 18, paddingTop: 16 }}
            >
              {/* -- Favorites (premium tile rail) -- */}
              {favorites.length > 0 && (
                <View style={[s.sectionOuter, { paddingTop: 6 }]}>
                  <View style={s.sectionHeader}>
                    <Star size={14} color={colors.accent.primary} weight="fill" />
                    <Text style={s.sectionTitle}>Favorites</Text>
                  </View>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.discoveryRailContent}>
                    {favorites.slice(0, 8).map((merchant, i) => renderLandingMerchantTile(merchant, i, { source: 'favorite' }))}
                  </ScrollView>
                </View>
              )}

              {/* -- Quick Access (Recents + Nearby Bento grid) -- */}
              {(landingRecentTiles.length > 0 || landingNearbyTiles.length > 0) && (
                <View style={s.sectionOuter}>
                  <View style={s.sectionHeader}>
                    <Clock size={14} color={colors.accent.selection} weight="fill" />
                    <Text style={s.sectionTitle}>Quick Access</Text>
                  </View>
                  <View style={s.bentoGrid}>
                    {landingRecentTiles.map((merchant, i) =>
                      renderLandingMerchantTile(merchant, i, { source: 'recent' })
                    )}
                    {landingNearbyTiles.map((merchant, i) =>
                      renderLandingMerchantTile(merchant, landingRecentTiles.length + i, { source: 'nearby' })
                    )}
                  </View>
                  {recents.length > 0 && (
                    <Text style={s.hintText}>Long press a recent merchant to save as favorite</Text>
                  )}
                </View>
              )}

              {/* -- Nearby permission / onboarding -- */}
              {locationSuggestions.enabled && locationSuggestions.permission !== 'granted' && (
                <View style={s.sectionOuter}>
                  <View style={s.sectionHeader}>
                    <MapPin size={14} color={colors.accent.selection} weight="fill" />
                    <Text style={s.sectionTitle}>Nearby Picks</Text>
                  </View>
                  <View style={{ paddingHorizontal: 20 }}>
                    <View style={s.locationCard}>
                      <Text style={s.locationCardTitle}>Enable local suggestions</Text>
                      <Text style={s.locationCardHint}>
                        We use on-device location only to surface nearby merchants you’re likely to search.
                      </Text>
                      <ScalePressable
                        onPress={async () => {
                          trackAnalyticsEvent('location_suggestions_permission_requested', { userId });
                          const granted = await locationSuggestions.requestPermission();
                          if (!granted) {
                            trackAnalyticsEvent('location_suggestions_permission_denied', { userId });
                            Alert.alert(
                              'Location permission denied',
                              'You can enable location suggestions in Data Access settings.',
                              [
                                { text: 'Not now', style: 'cancel' },
                                {
                                  text: 'Open Settings',
                                  onPress: () =>
                                    router.push(
                                      buildDataAccessSettingsRoute('merchant_search_location_suggestions') as never
                                    ),
                                },
                              ]
                            );
                          }
                        }}
                        style={s.locationEnableButton}
                        hapticStyle="light"
                      >
                        <Text style={s.locationEnableButtonText}>
                          {locationSuggestions.isLoading ? 'Checking location...' : 'Enable location access'}
                        </Text>
                      </ScalePressable>
                    </View>
                  </View>
                </View>
              )}

              {/* -- Explore discovery surface -- */}
              {(landingExplore.length > 0 || !hasLandingModules) && (
                <View style={[s.sectionOuter, { marginBottom: 30 }]}>
                  <View style={s.sectionHeader}>
                    <Sparkle size={14} color={colors.accent.primary} weight="fill" />
                    <Text style={s.sectionTitle}>Explore</Text>
                  </View>

                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.exploreCategoryRow}>
                    {landingCategoryChips.map((category) => (
                      <ScalePressable
                        key={`category-${category}`}
                        onPress={() => {
                          triggerMotionHaptic('selection');
                          trackAnalyticsEvent('search_landing_category_chip_tapped', {
                            userId,
                            category,
                          });
                          setSearchTerm(category);
                        }}
                        style={s.exploreCategoryChip}
                        hapticStyle="light"
                        scaleValue={0.96}
                      >
                        <Text style={s.exploreCategoryChipText}>{category}</Text>
                      </ScalePressable>
                    ))}
                  </ScrollView>

                  <View style={s.bentoGrid}>
                    {landingExplore.map((merchant, i) =>
                      renderLandingMerchantTile(merchant, i, { source: 'explore', isHero: i === 0 && landingExplore.length % 2 !== 0 })
                    )}
                  </View>
                </View>
              )}

              {/* -- Minimal helper only when focused and empty -- */}
              {!hasLandingModules && (
                <Animated.View entering={FadeInDown.duration(reducedMotion ? 1 : 250)} style={s.emptyState}>
                  <View style={s.searchFocusHelperCard}>
                    <View style={s.searchFocusHelperIcon}>
                      <Sparkle size={14} color={colors.accent.primary} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.searchFocusHelperTitle}>Search any merchant</Text>
                      <Text style={s.searchFocusHelperSubtitle}>Try Swiggy, Amazon, or Shell to find your best card</Text>
                    </View>
                  </View>
                </Animated.View>
              )}
            </ScrollView>
          ) : activeMerchantQuery.length >= 2 && results.length > 0 ? (
            <MotionStage index={1} style={{ flex: 1 }}>
              <FlashList
                data={results}
                renderItem={renderMerchantItem}
                keyExtractor={(item) => item.id.toString()}
                estimatedItemSize={120}
                keyboardDismissMode="on-drag"
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: tabBarHeight + 18 }}
              />
            </MotionStage>
          ) : activeMerchantQuery.length >= 2 && results.length === 0 && !isSearching ? (
            <Animated.View entering={FadeInDown.duration(reducedMotion ? 1 : 200)} style={s.noResultsWrap}>
              <View style={s.noResultsCard}>
                <MagnifyingGlass size={20} color={colors.text.muted} />
                <Text style={s.noResultsTitle}>No merchants found</Text>
                <Text style={s.noResultsHint}>
                  Check the spelling or try a shorter name.{'\n'}
                  You can also use voice entry for natural queries.
                </Text>
              </View>
            </Animated.View>
          ) : null}
        </>
      )}

      <Modal
        transparent
        visible={voiceEntryOpen}
        animationType="fade"
        onRequestClose={() => setVoiceEntryOpen(false)}
      >
        <View style={s.voiceModalBackdrop}>
          <View style={s.voiceModalCard}>
            <Text style={s.voiceModalTitle}>Voice query (beta)</Text>
            <Text style={s.voiceModalHint}>
              {'Dictate or type naturally, for example: "Swiggy 1200 upi".'}
            </Text>
            <TextInput
              style={s.voiceInput}
              placeholder="Type your spoken query"
              placeholderTextColor={colors.text.muted}
              value={voiceDraft}
              onChangeText={setVoiceDraft}
              multiline
              autoFocus
            />
            <View style={s.voiceModalActions}>
              <ScalePressable onPress={() => setVoiceEntryOpen(false)} style={s.voiceCancelButton} hapticStyle="light">
                <Text style={s.voiceCancelText}>Cancel</Text>
              </ScalePressable>
              <ScalePressable onPress={applyVoiceEntry} style={s.voiceApplyButton} hapticStyle="light">
                <Text style={s.voiceApplyText}>{voiceCaptureLoading ? 'Listening…' : 'Use query'}</Text>
              </ScalePressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function createStyles(c: ThemeColors, isLight: boolean) {
  return StyleSheet.create({
    /* -- Search Bar -- */
    searchBarOuter: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: c.surface.card,
      borderRadius: 18,
      paddingHorizontal: 16,
      minHeight: 58,
      borderWidth: 1,
      borderColor: isLight ? c.border.default : c.border.subtle,
      shadowColor: '#0B1020',
      shadowOpacity: isLight ? 0.028 : 0,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 5 },
      elevation: isLight ? 2 : 0,
    },
    inlineActionButton: {
      width: 30,
      height: 30,
      borderRadius: 15,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: 6,
      backgroundColor: isLight ? c.bg.secondary : 'transparent',
    },
    searchInput: {
      flex: 1,
      color: c.text.primary,
      fontSize: 16,
      paddingVertical: 14,
      paddingHorizontal: 10,
    },
    statusMetaWrap: {
      marginTop: 10,
      minHeight: 26,
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 6,
    },
    statusText: {
      fontSize: 12,
      color: c.text.secondary,
      lineHeight: 18,
    },
    statusNeutralPill: {
      borderRadius: 999,
      borderWidth: 1,
      borderColor: c.surface.cardBorder,
      backgroundColor: c.surface.card,
      paddingHorizontal: 10,
      paddingVertical: 4,
      maxWidth: '100%',
    },
    statusNeutralPillText: {
      fontSize: 11,
      fontWeight: '600',
      color: c.text.secondary,
    },
    statusCountPill: {
      borderRadius: 999,
      borderWidth: 1,
      borderColor: isLight ? c.accent.selection + '24' : c.border.default,
      backgroundColor: isLight ? c.accent.selection + '0B' : c.interactive.secondaryBg,
      paddingHorizontal: 10,
      paddingVertical: 4,
    },
    statusCountPillText: {
      fontSize: 11,
      fontWeight: '700',
      color: c.accent.selection,
    },
    statusHintPill: {
      alignSelf: 'flex-start',
      borderRadius: 999,
      borderWidth: 1,
      borderColor: isLight ? c.accent.primary + '1C' : c.border.default,
      backgroundColor: isLight ? c.accent.primary + '06' : c.interactive.secondaryBg,
      paddingHorizontal: 10,
      paddingVertical: 4,
    },
    statusHintPillText: {
      fontSize: 11,
      fontWeight: '600',
      color: c.text.secondary,
    },
    intentPill: {
      alignSelf: 'flex-start',
      backgroundColor: isLight ? c.accent.primary + '0A' : c.interactive.secondaryBg,
      borderWidth: 1,
      borderColor: isLight ? c.accent.primary + '20' : c.border.default,
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 4,
    },
    intentPillText: {
      fontSize: 11,
      fontWeight: '700',
      color: c.accent.primary,
    },

    /* -- Result Cards -- */
    resultCard: {
      backgroundColor: c.surface.card,
      borderRadius: 16,
      marginBottom: 12,
      borderWidth: 1,
      borderColor: c.border.default,
      shadowColor: '#0B1220',
      shadowOpacity: isLight ? 0.025 : 0,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 5 },
      elevation: isLight ? 1 : 0,
    },
    resultCardInner: {
      flexDirection: 'row',
      alignItems: 'center',
      padding: 16,
      minHeight: 72,
    },
    resultLeftCluster: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      minWidth: 0,
    },
    merchantAvatar: {
      width: 40,
      height: 40,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      flexShrink: 0,
    },
    merchantAvatarText: {
      fontSize: 16,
      fontWeight: '800',
    },
    resultName: {
      fontSize: 15,
      fontWeight: '700',
      color: c.text.primary,
    },
    resultMetaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: 4,
      gap: 8,
      flexWrap: 'wrap',
    },
    channelRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginLeft: 12,
    },
    channelSummary: {
      color: c.text.secondary,
      fontSize: 11,
      maxWidth: 128,
      textAlign: 'right',
    },

    /* -- Pills / Chips -- */
    categoryPill: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 20,
    },
    categoryPillText: {
      fontSize: 11,
      fontWeight: '600',
    },

    /* -- Bento Grid Sections (Restored App Consistency) -- */
    sectionOuter: {
      paddingTop: 22,
    },
    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginBottom: 12,
      paddingHorizontal: 20,
    },
    sectionTitle: {
      fontSize: 11,
      fontFamily: 'Satoshi-Bold',
      color: c.text.secondary,
      letterSpacing: 0.55,
      textTransform: 'uppercase',
    },
    discoveryRailContent: {
      paddingHorizontal: 20,
    },
    bentoGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 12,
      paddingHorizontal: 20,
    },
    bentoWrapHalf: {
      flexBasis: '47%',
      flexGrow: 1,
      maxWidth: '50%',
    },
    bentoWrapFull: {
      flexBasis: '100%',
      width: '100%',
    },
    bentoWrapFavorite: {
      width: 140,
      marginRight: 12,
    },
    bentoWrapHero: {
      flexBasis: '100%',
      width: '100%',
    },
    bentoTile: {
      borderRadius: 20,
      borderWidth: 1,
      borderColor: c.surface.cardBorder,
      backgroundColor: c.surface.card,
      padding: 16,
      minHeight: 110,
      justifyContent: 'space-between',
      shadowColor: '#0B1220',
      shadowOpacity: isLight ? 0.04 : 0,
      shadowRadius: 14,
      shadowOffset: { width: 0, height: 6 },
      elevation: isLight ? 1 : 0,
    },
    bentoTileHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      marginBottom: 16,
    },
    bentoCategoryPill: {
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 999,
    },
    bentoCategoryText: {
      fontSize: 10,
      fontFamily: 'Satoshi-Bold',
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    bentoTileFooter: {
      gap: 4,
    },
    bentoTileName: {
      fontSize: 15,
      fontFamily: 'Satoshi-Black',
      color: c.text.primary,
    },
    bentoTileMeta: {
      fontSize: 12,
      fontFamily: 'Satoshi-Medium',
      color: c.text.muted,
      letterSpacing: 0.2,
      textTransform: 'capitalize',
    },
    exploreCategoryRow: {
      paddingHorizontal: 20,
      gap: 10,
      marginBottom: 16,
    },
    exploreCategoryChip: {
      borderWidth: 1,
      borderColor: isLight ? c.accent.selection + '22' : c.border.default,
      backgroundColor: isLight ? c.accent.selection + '08' : c.interactive.secondaryBg,
      borderRadius: 999,
      paddingHorizontal: 16,
      paddingVertical: 10,
    },
    exploreCategoryChipText: {
      fontSize: 13,
      fontWeight: '700',
      color: c.accent.selection,
      textTransform: 'capitalize',
    },
    hintText: {
      fontSize: 12,
      color: c.text.muted,
      textAlign: 'center',
      marginTop: 16,
      paddingHorizontal: 20,
    },
    locationCard: {
      backgroundColor: c.surface.card,
      borderWidth: 1,
      borderColor: c.border.default,
      borderRadius: 15,
      padding: 14,
      gap: 8,
      shadowColor: '#0B1220',
      shadowOpacity: isLight ? 0.03 : 0,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 5 },
      elevation: isLight ? 1 : 0,
    },
    locationCardTitle: {
      color: c.text.primary,
      fontSize: 14,
      fontWeight: '700',
    },
    locationCardHint: {
      color: c.text.secondary,
      fontSize: 12,
      lineHeight: 18,
    },
    locationEnableButton: {
      alignSelf: 'flex-start',
      backgroundColor: c.interactive.secondaryBg,
      borderWidth: 1,
      borderColor: c.border.default,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    locationEnableButtonText: {
      color: c.text.primary,
      fontSize: 12,
      fontWeight: '600',
    },

    /* -- Empty State -- */
    emptyState: {
      flex: 1,
      paddingHorizontal: 20,
      marginTop: 10,
    },
    searchFocusHelperCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: c.surface.card,
      borderWidth: 1,
      borderColor: c.surface.cardBorder,
      borderRadius: 14,
      paddingHorizontal: 12,
      paddingVertical: 10,
      shadowColor: '#0B1220',
      shadowOpacity: isLight ? 0.02 : 0,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 4 },
      elevation: isLight ? 1 : 0,
    },
    searchFocusHelperIcon: {
      width: 28,
      height: 28,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: isLight ? c.accent.primary + '10' : c.accent.primary + '16',
    },
    searchFocusHelperTitle: {
      fontSize: 12,
      fontWeight: '700',
      color: c.text.primary,
    },
    searchFocusHelperSubtitle: {
      marginTop: 2,
      fontSize: 11,
      lineHeight: 16,
      color: c.text.secondary,
    },
    noResultsWrap: {
      flex: 1,
      paddingHorizontal: 20,
      paddingTop: 32,
      alignItems: 'center',
    },
    noResultsCard: {
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 20,
      paddingVertical: 20,
      backgroundColor: c.surface.card,
      borderWidth: 1,
      borderColor: c.surface.cardBorder,
      borderRadius: 16,
      width: '100%',
      maxWidth: 340,
    },
    noResultsTitle: {
      fontSize: 14,
      fontWeight: '700',
      color: c.text.primary,
    },
    noResultsHint: {
      fontSize: 12,
      lineHeight: 18,
      color: c.text.secondary,
      textAlign: 'center',
    },
    emptyCard: {
      position: 'relative',
      overflow: 'hidden',
      backgroundColor: c.surface.card,
      borderWidth: 1,
      borderColor: c.surface.cardBorder,
      borderRadius: 20,
      paddingVertical: 20,
      paddingHorizontal: 20,
      alignItems: 'center',
      shadowColor: '#101729',
      shadowOpacity: isLight ? 0.03 : 0,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 6 },
      elevation: isLight ? 2 : 0,
    },
    emptyBadgeShadow: {
      shadowColor: '#0B1220',
      shadowOpacity: isLight ? 0.12 : 0,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 6 },
    },
    emptyBadgeGradient: {
      width: 54,
      height: 54,
      borderRadius: 27,
      padding: 1.5,
    },
    emptyBadgeInner: {
      flex: 1,
      borderRadius: 25,
      backgroundColor: c.surface.card,
      alignItems: 'center',
      justifyContent: 'center',
    },
    emptyEyebrow: {
      fontSize: 11,
      fontWeight: '800',
      color: c.accent.primary,
      textTransform: 'uppercase',
      letterSpacing: 0.8,
      marginTop: 14,
    },
    emptyTitle: {
      fontSize: 21,
      fontWeight: '800',
      color: c.text.primary,
      textAlign: 'center',
      marginTop: 8,
      letterSpacing: -0.3,
    },
    emptySubtitle: {
      fontSize: 13,
      color: c.text.secondary,
      textAlign: 'center',
      marginTop: 10,
      lineHeight: 19,
      maxWidth: 280,
    },
    emptyBrandLine: {
      width: 90,
      height: 4,
      borderRadius: 999,
      marginTop: 12,
      marginBottom: 2,
      opacity: 0.9,
    },
    suggestionLabel: {
      marginTop: 16,
      fontSize: 11,
      fontWeight: '700',
      color: c.text.secondary,
      letterSpacing: 0.4,
    },
    suggestionRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'center',
      gap: 8,
      marginTop: 10,
    },
    suggestionChip: {
      borderWidth: 1,
      borderColor: c.surface.cardBorder,
      backgroundColor: c.surface.card,
      borderRadius: 999,
      minHeight: 32,
      paddingHorizontal: 14,
      paddingVertical: 6,
    },
    suggestionText: {
      fontSize: 12,
      fontWeight: '700',
      color: c.text.secondary,
    },

    /* -- Selected Merchant Flow -- */
    selectedHeader: {
      position: 'relative',
      overflow: 'hidden',
      backgroundColor: c.surface.card,
      padding: 20,
      paddingTop: 14,
      borderBottomWidth: 1,
      borderBottomColor: c.border.subtle,
    },
    contextBar: {
      marginHorizontal: 20,
      marginTop: 10,
      marginBottom: 8,
      paddingHorizontal: 13,
      paddingVertical: 10,
      borderRadius: 13,
      borderWidth: 1,
      borderColor: isLight ? c.accent.primary + '1E' : c.border.default,
      backgroundColor: c.interactive.secondaryBg,
    },
    contextBarText: {
      fontSize: 12,
      color: c.text.secondary,
      fontWeight: '600',
    },
    selectionHintCard: {
      marginHorizontal: 20,
      marginTop: 2,
      marginBottom: 2,
      borderRadius: 13,
      borderWidth: 1,
      borderColor: isLight ? c.accent.primary + '1A' : c.border.default,
      backgroundColor: isLight ? c.accent.primary + '07' : c.interactive.secondaryBg,
      paddingHorizontal: 12,
      paddingVertical: 10,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    selectionHintIcon: {
      width: 28,
      height: 28,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: isLight ? c.accent.primary + '10' : c.accent.primary + '18',
    },
    selectionHintTitle: {
      fontSize: 12,
      fontWeight: '700',
      color: c.text.primary,
    },
    selectionHintSubtitle: {
      marginTop: 2,
      fontSize: 11,
      lineHeight: 16,
      color: c.text.secondary,
    },
    selectedName: {
      fontSize: 24,
      fontWeight: '800',
      color: c.text.primary,
      letterSpacing: -0.3,
    },
    closeBtn: {
      width: 38,
      height: 38,
      borderRadius: 19,
      backgroundColor: c.bg.elevated,
      borderWidth: 1,
      borderColor: c.border.default,
      alignItems: 'center',
      justifyContent: 'center',
    },
    section: {
      marginHorizontal: 20,
      marginTop: 10,
      paddingHorizontal: 16,
      paddingVertical: 16,
      borderRadius: 15,
      borderWidth: 1,
      borderColor: c.surface.cardBorder,
      backgroundColor: c.surface.card,
      shadowColor: '#0B1220',
      shadowOpacity: isLight ? 0.03 : 0,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 5 },
      elevation: isLight ? 1 : 0,
    },
    sectionLabel: {
      fontSize: 14,
      fontWeight: '700',
      color: c.text.primary,
      marginBottom: 12,
    },
    quickChip: {
      paddingHorizontal: 18,
      minHeight: 44,
      justifyContent: 'center',
      borderRadius: 14,
    },
    quickChipText: {
      fontSize: 14,
      fontWeight: '600',
    },
    amountInputRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: c.bg.elevated,
      borderRadius: 15,
      borderWidth: 1,
      borderColor: isLight ? c.accent.primary + '18' : c.border.subtle,
    },
    rupeeSign: {
      color: c.accent.primary,
      fontSize: 20,
      fontWeight: '700',
      paddingLeft: 16,
    },
    amountInput: {
      flex: 1,
      color: c.text.primary,
      fontSize: 18,
      paddingVertical: 14,
      paddingHorizontal: 8,
    },
    voiceModalBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.6)',
      justifyContent: 'center',
      paddingHorizontal: 20,
    },
    voiceModalCard: {
      backgroundColor: c.surface.card,
      borderRadius: 15,
      borderWidth: 1,
      borderColor: c.border.default,
      padding: 16,
    },
    voiceModalTitle: {
      color: c.text.primary,
      fontSize: 18,
      fontWeight: '700',
    },
    voiceModalHint: {
      color: c.text.secondary,
      fontSize: 12,
      marginTop: 6,
      lineHeight: 18,
    },
    voiceInput: {
      marginTop: 12,
      minHeight: 90,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.border.default,
      backgroundColor: c.interactive.secondaryBg,
      color: c.text.primary,
      fontSize: 14,
      paddingHorizontal: 12,
      paddingVertical: 10,
      textAlignVertical: 'top',
    },
    voiceModalActions: {
      marginTop: 14,
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 10,
    },
    voiceCancelButton: {
      borderWidth: 1,
      borderColor: c.border.default,
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 9,
      backgroundColor: c.interactive.secondaryBg,
    },
    voiceCancelText: {
      color: c.text.secondary,
      fontSize: 12,
      fontWeight: '600',
    },
    voiceApplyButton: {
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 9,
      backgroundColor: c.accent.primary,
    },
    voiceApplyText: {
      color: '#FFFFFF',
      fontSize: 12,
      fontWeight: '700',
    },
    channelChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 18,
      paddingVertical: 12,
      borderRadius: 24,
      borderWidth: 1,
    },
    channelChipText: {
      fontSize: 14,
      fontWeight: '600',
    },
  });
}
