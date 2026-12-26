import { useState, useMemo } from 'react';
import { View, Text, TextInput, StyleSheet } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useQuery } from '@tanstack/react-query';
import { useDebounce } from 'use-debounce';
import { X } from 'phosphor-react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { db } from '@/db/client';
import { cardDatabase } from '@/db/schema';
import { like, or } from 'drizzle-orm';
import { SURFACE_SHEEN } from '@/ui/design-system/gradients';
import { useColors } from '@/ui/design-system/ThemeProvider';
import { ScalePressable } from '@/ui/design-system/pressables';
import type { ThemeColors } from '@/ui/design-system/theme';

const cardsData = require('../../../assets/data/cards.json');

interface CardBrowserProps {
  onSelectCard: (cardDbId: number) => void;
  onClose: () => void;
}

const TOP_CARD_PRESET: { issuer: string; cardName: string }[] = (cardsData.featured_cards ?? [])
  .slice()
  .sort((a: { rank?: number }, b: { rank?: number }) => (a.rank ?? 999) - (b.rank ?? 999))
  .map((item: { issuer: string; card_name: string }) => ({
    issuer: item.issuer,
    cardName: item.card_name,
  }));

const cardPresetKey = (issuer: string, cardName: string) =>
  `${issuer.toLowerCase()}::${cardName.toLowerCase()}`;

export function CardBrowser({ onSelectCard, onClose }: CardBrowserProps) {
  const [search, setSearch] = useState('');
  const [debouncedSearch] = useDebounce(search, 300);
  const trimmedSearch = debouncedSearch.trim();
  const isSearching = trimmedSearch.length >= 2;
  const colors = useColors();
  const s = useMemo(() => createStyles(colors), [colors]);

  const { data: cards = [], isLoading } = useQuery({
    queryKey: ['cardDatabase', isSearching ? trimmedSearch : 'top-25'],
    queryFn: async () => {
      if (!isSearching) {
        const allCards = await db.select().from(cardDatabase);
        if (TOP_CARD_PRESET.length === 0) {
          return allCards.slice(0, 25);
        }
        const cardMap = new Map(
          allCards.map((card) => [cardPresetKey(card.issuer, card.cardName), card])
        );
        const featured = TOP_CARD_PRESET.map((preset) => cardMap.get(cardPresetKey(preset.issuer, preset.cardName))).filter(
          (card): card is (typeof allCards)[number] => Boolean(card)
        );
        if (featured.length >= 25) {
          return featured;
        }
        const featuredIds = new Set(featured.map((card) => card.id));
        const fallback = allCards.filter((card) => !featuredIds.has(card.id)).slice(0, 25 - featured.length);
        return [...featured, ...fallback];
      }

      return await db
        .select()
        .from(cardDatabase)
        .where(or(
          like(cardDatabase.cardName, `%${trimmedSearch}%`),
          like(cardDatabase.issuer, `%${trimmedSearch}%`)
        ))
        .limit(100);
    },
  });

  return (
    <View style={s.container}>
      <View style={s.header}>
        <Text style={s.headerTitle}>Browse Cards</Text>
        <ScalePressable
          onPress={onClose}
          style={s.closeButton}
          hapticStyle="light"
          scaleValue={0.94}
          accessibilityLabel="Close card browser"
          accessibilityRole="button"
        >
          <X size={22} color={colors.accent.primary} />
        </ScalePressable>
      </View>

      <View style={s.searchWrap}>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search all cards..."
          placeholderTextColor={colors.text.muted}
          style={s.searchInput}
          accessibilityLabel="Search cards"
          accessibilityHint="Type to search for payment cards"
        />
        {!isSearching && (
          <Text style={s.topPresetHint}>
            Showing top {TOP_CARD_PRESET.length} cards. Search to browse all cards.
          </Text>
        )}
      </View>

      {isLoading ? (
        <View style={s.centerWrap}>
          <Text style={s.hintText}>Searching...</Text>
        </View>
      ) : cards.length === 0 ? (
        <View style={s.centerWrap}>
          <Text style={s.hintText}>No cards found</Text>
          {isSearching && (
            <Text style={s.hintSubText}>Try different search terms</Text>
          )}
        </View>
      ) : (
        <FlashList
          data={cards}
          keyboardShouldPersistTaps="handled"
          keyExtractor={(item) => item.id.toString()}
          contentContainerStyle={s.listContent}
          estimatedItemSize={96}
          renderItem={({ item }) => (
            <ScalePressable
              onPress={() => onSelectCard(item.id)}
              style={s.cardRow}
              hapticStyle="light"
              scaleValue={0.98}
              accessibilityRole="button"
              accessibilityLabel={`Add ${item.cardName}`}
              accessibilityHint={`Add ${item.issuer} ${item.network} card to wallet`}
            >
              <View style={s.cardRowTop}>
                <View style={s.cardTextWrap}>
                  <Text style={s.cardName}>{item.cardName}</Text>
                  <Text style={s.cardIssuer}>{item.issuer}</Text>
                </View>
                <View style={s.metaWrap}>
                  <Text style={s.networkText}>{item.network}</Text>
                  <Text style={s.feeText}>Fee: ₹{item.annualFee.toLocaleString('en-IN')}</Text>
                </View>
              </View>
              <LinearGradient
                colors={SURFACE_SHEEN.colors}
                locations={SURFACE_SHEEN.locations}
                start={SURFACE_SHEEN.start}
                end={SURFACE_SHEEN.end}
                style={s.gradientOverlay}
                pointerEvents="none"
              />
            </ScalePressable>
          )}
        />
      )}
    </View>
  );
}

function createStyles(c: ThemeColors) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: c.bg.primary,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingVertical: 14,
      borderBottomWidth: 1,
      borderBottomColor: c.border.default,
    },
    headerTitle: {
      color: c.text.primary,
      fontSize: 22,
      fontFamily: 'Satoshi-Black',
    },
    closeButton: {
      width: 36,
      height: 36,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.interactive.secondaryBg,
      borderWidth: 1,
      borderColor: c.border.default,
    },
    searchWrap: {
      paddingHorizontal: 16,
      paddingVertical: 14,
    },
    searchInput: {
      backgroundColor: c.surface.card,
      borderWidth: 1,
      borderColor: c.border.default,
      borderRadius: 12,
      color: c.text.primary,
      fontSize: 15,
      paddingHorizontal: 14,
      paddingVertical: 12,
    },
    topPresetHint: {
      color: c.text.muted,
      fontSize: 12,
      marginTop: 8,
      fontFamily: 'Satoshi-Regular',
    },
    centerWrap: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 24,
    },
    hintText: {
      color: c.text.muted,
      fontSize: 14,
      textAlign: 'center',
      fontFamily: 'Satoshi-Medium',
    },
    hintSubText: {
      color: c.text.muted,
      fontSize: 12,
      textAlign: 'center',
      marginTop: 6,
      fontFamily: 'Satoshi-Regular',
    },
    listContent: {
      paddingHorizontal: 16,
      paddingBottom: 18,
    },
    cardRow: {
      borderRadius: 12,
      backgroundColor: c.surface.card,
      borderWidth: 1,
      borderColor: c.border.default,
      padding: 14,
      marginBottom: 10,
      overflow: 'hidden',
    },
    cardRowTop: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
    },
    cardTextWrap: {
      flex: 1,
      paddingRight: 10,
    },
    cardName: {
      color: c.text.primary,
      fontSize: 15,
      fontFamily: 'Satoshi-Bold',
    },
    cardIssuer: {
      color: c.text.muted,
      fontSize: 12,
      marginTop: 3,
      fontFamily: 'Satoshi-Regular',
    },
    metaWrap: {
      alignItems: 'flex-end',
    },
    networkText: {
      color: c.accent.primary,
      fontSize: 11,
      fontFamily: 'Satoshi-Bold',
    },
    feeText: {
      color: c.text.muted,
      fontSize: 11,
      marginTop: 2,
      fontFamily: 'Satoshi-Regular',
    },
    gradientOverlay: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
    },
  });
}
