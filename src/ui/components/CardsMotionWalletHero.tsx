import { memo, useCallback, useMemo, useRef, useState } from 'react';
import {
  Dimensions,
  FlatList,
  StyleSheet,
  Text,
  View,
  type ViewToken,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { triggerMotionHaptic } from '@/ui/motion/haptics';
import { useColors, useTheme } from '@/ui/design-system/ThemeProvider';
import type { ThemeColors } from '@/ui/design-system/theme';

// ── Types ───────────────────────────────────────────────────────
type WalletCard = {
  id: number;
  displayName: string;
  cardName: string | null;
  issuer: string | null;
  network: string;
  last4Digits: string | null;
};

type CardsMotionWalletHeroProps = {
  cards: WalletCard[];
};

type Palette = {
  readonly bg: readonly [string, string];
  readonly text: string;
  readonly accent: string;
  readonly chip: string;
};

// ── Placeholder data ────────────────────────────────────────────
const PLACEHOLDER_CARDS: WalletCard[] = [
  { id: -1, displayName: 'Card Co-Pilot Silver', cardName: 'Primary', issuer: 'Card Co-Pilot', network: 'Visa', last4Digits: '8832' },
  { id: -2, displayName: 'Card Co-Pilot Gold', cardName: 'Travel', issuer: 'Card Co-Pilot', network: 'Mastercard', last4Digits: '4289' },
  { id: -3, displayName: 'Card Co-Pilot Platinum', cardName: 'Rewards', issuer: 'Card Co-Pilot', network: 'RuPay', last4Digits: '5571' },
];

// ── Realistic card palettes (dark/metallic) ─────────────────────
const PALETTES: Record<string, Palette> = {
  Visa: {
    bg: ['#1A1F2E', '#2C3345'],
    text: '#E8ECF4',
    accent: 'rgba(255,255,255,0.08)',
    chip: '#C4A44A',
  },
  Mastercard: {
    bg: ['#1C1410', '#3A2A1A'],
    text: '#F0E6D6',
    accent: 'rgba(255,255,255,0.06)',
    chip: '#D4A853',
  },
  RuPay: {
    bg: ['#0D1F1A', '#1A3D32'],
    text: '#D8F0E8',
    accent: 'rgba(255,255,255,0.06)',
    chip: '#7BC4A5',
  },
  Amex: {
    bg: ['#0A1628', '#1B3050'],
    text: '#D0E4F8',
    accent: 'rgba(255,255,255,0.07)',
    chip: '#6BADD6',
  },
};

// ── Layout constants ────────────────────────────────────────────
const SCREEN_W = Dimensions.get('window').width;
const H_PAD = 16;         // horizontal padding in cards.tsx
const CARD_GAP = 12;
const CARD_W = SCREEN_W - H_PAD * 2 - 24; // leave peek room for side cards
const CARD_H = 190;
const SNAP_INTERVAL = CARD_W + CARD_GAP;
const HERO_H = CARD_H + 52; // card + dots + spacing

// ── Helpers ─────────────────────────────────────────────────────
function getDisplayName(card: WalletCard) {
  return card.displayName || card.cardName || 'Card';
}

function getIssuerInitial(card: WalletCard) {
  const name = card.issuer || card.displayName || card.cardName || '';
  return name.charAt(0).toUpperCase() || 'C';
}

// ── Realistic card face ─────────────────────────────────────────
const CardFace = memo(function CardFace({ card }: { card: WalletCard }) {
  const palette = PALETTES[card.network] ?? PALETTES.Visa;

  return (
    <View style={[staticStyles.card, { width: CARD_W }]}>
      <LinearGradient
        colors={palette.bg}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      {/* Subtle texture overlay */}
      <View style={[staticStyles.cardSheen, { backgroundColor: palette.accent }]} />

      {/* Top row: issuer badge + network name */}
      <View style={staticStyles.topRow}>
        <View style={staticStyles.issuerRow}>
          <View style={[staticStyles.issuerBadge, { backgroundColor: palette.accent }]}>
            <Text style={[staticStyles.issuerInitial, { color: palette.text }]}>
              {getIssuerInitial(card)}
            </Text>
          </View>
          <Text style={[staticStyles.issuerName, { color: palette.text }]} numberOfLines={1}>
            {card.issuer || 'Card Co-Pilot'}
          </Text>
        </View>
        <Text style={[staticStyles.networkLabel, { color: palette.text }]}>
          {card.network.toUpperCase()}
        </Text>
      </View>

      {/* EMV chip + contactless */}
      <View style={staticStyles.chipRow}>
        {/* Chip */}
        <View style={[staticStyles.emvChip, { borderColor: palette.chip + '60' }]}>
          <View style={[staticStyles.chipLine, { backgroundColor: palette.chip + '40' }]} />
          <View style={[staticStyles.chipLineH, { backgroundColor: palette.chip + '40' }]} />
        </View>
        {/* Contactless icon (3 arcs) */}
        <View style={staticStyles.contactless}>
          <View style={[staticStyles.arc, staticStyles.arc1, { borderColor: palette.text + '50' }]} />
          <View style={[staticStyles.arc, staticStyles.arc2, { borderColor: palette.text + '40' }]} />
          <View style={[staticStyles.arc, staticStyles.arc3, { borderColor: palette.text + '30' }]} />
        </View>
      </View>

      {/* Card number (masked) */}
      <Text style={[staticStyles.cardNumber, { color: palette.text }]}>
        ••••  ••••  ••••  {card.last4Digits ?? '0000'}
      </Text>

      {/* Bottom: cardholder + card name */}
      <View style={staticStyles.bottomRow}>
        <Text style={[staticStyles.holderName, { color: palette.text }]} numberOfLines={1}>
          {getDisplayName(card)}
        </Text>
      </View>
    </View>
  );
});

// ── Dot indicators ──────────────────────────────────────────────
function DotIndicators({
  count,
  activeIndex,
  colors,
}: {
  count: number;
  activeIndex: number;
  colors: ThemeColors;
}) {
  if (count < 2) return null;
  return (
    <View style={staticStyles.dotsRow}>
      {Array.from({ length: count }, (_, i) => (
        <View
          key={i}
          style={[
            staticStyles.dot,
            {
              backgroundColor: i === activeIndex ? colors.accent.primary : colors.text.muted + '40',
              width: i === activeIndex ? 18 : 6,
            },
          ]}
        />
      ))}
    </View>
  );
}

// ── Main hero component ─────────────────────────────────────────
export function CardsMotionWalletHero({ cards }: CardsMotionWalletHeroProps) {
  const colors = useColors();
  const { mode } = useTheme();
  const s = useMemo(() => createStyles(colors, mode === 'light'), [colors, mode]);
  const [activeIndex, setActiveIndex] = useState(0);
  const flatListRef = useRef<FlatList<WalletCard>>(null);

  const visibleCards = useMemo(() => {
    return cards.length > 0 ? cards.slice(0, 5) : PLACEHOLDER_CARDS;
  }, [cards]);

  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: ViewToken[] }) => {
      if (viewableItems.length > 0 && viewableItems[0].index != null) {
        const newIndex = viewableItems[0].index;
        setActiveIndex((prev) => {
          if (prev !== newIndex) triggerMotionHaptic('selection');
          return newIndex;
        });
      }
    },
    [],
  );

  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 60 }).current;

  const renderItem = useCallback(
    ({ item }: { item: WalletCard }) => (
      <View style={{ width: CARD_W, marginRight: CARD_GAP }}>
        <CardFace card={item} />
      </View>
    ),
    [],
  );

  const keyExtractor = useCallback((item: WalletCard) => String(item.id), []);

  return (
    <View style={s.container}>
      <FlatList
        ref={flatListRef}
        data={visibleCards}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={SNAP_INTERVAL}
        decelerationRate="fast"
        contentContainerStyle={staticStyles.listContent}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={viewabilityConfig}
      />
      <DotIndicators count={visibleCards.length} activeIndex={activeIndex} colors={colors} />
    </View>
  );
}

// ── Static styles ───────────────────────────────────────────────
const staticStyles = StyleSheet.create({
  listContent: {
    paddingHorizontal: 12,
    paddingTop: 8,
  },
  card: {
    height: CARD_H,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 8,
  },
  cardSheen: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 16,
  },
  // Top row
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 18,
    marginHorizontal: 18,
  },
  issuerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  issuerBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  issuerInitial: {
    fontSize: 13,
    fontFamily: 'Satoshi-Black',
  },
  issuerName: {
    fontSize: 13,
    fontFamily: 'Satoshi-Bold',
    opacity: 0.8,
    flex: 1,
  },
  networkLabel: {
    fontSize: 11,
    fontFamily: 'Satoshi-Black',
    letterSpacing: 1.5,
    opacity: 0.7,
  },
  // Chip row
  chipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 18,
    marginHorizontal: 18,
  },
  emvChip: {
    width: 36,
    height: 26,
    borderRadius: 5,
    borderWidth: 1.5,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  chipLine: {
    position: 'absolute',
    width: '100%',
    height: 1,
  },
  chipLineH: {
    position: 'absolute',
    width: 1,
    height: '100%',
  },
  contactless: {
    width: 20,
    height: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  arc: {
    position: 'absolute',
    borderWidth: 1.2,
    borderLeftColor: 'transparent',
    borderBottomColor: 'transparent',
    borderRadius: 999,
    transform: [{ rotate: '45deg' }],
  },
  arc1: { width: 8, height: 8 },
  arc2: { width: 13, height: 13 },
  arc3: { width: 18, height: 18 },
  // Card number
  cardNumber: {
    marginTop: 16,
    marginHorizontal: 18,
    fontSize: 16,
    fontFamily: 'Satoshi-Bold',
    letterSpacing: 2,
  },
  // Bottom row
  bottomRow: {
    flex: 1,
    justifyContent: 'flex-end',
    marginHorizontal: 18,
    marginBottom: 16,
  },
  holderName: {
    fontSize: 12,
    fontFamily: 'Satoshi-Bold',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    opacity: 0.7,
  },
  // Dots
  dotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 5,
    marginTop: 14,
  },
  dot: {
    height: 6,
    borderRadius: 3,
  },
});

// ── Theme-aware styles ──────────────────────────────────────────
function createStyles(c: ThemeColors, isLight: boolean) {
  return StyleSheet.create({
    container: {
      height: HERO_H,
      marginBottom: 4,
    },
  });
}
