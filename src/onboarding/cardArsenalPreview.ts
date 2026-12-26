export interface OnboardingCardArsenalSourceCard {
  id?: number | string;
  displayName?: string | null;
  cardName?: string | null;
  issuer?: string | null;
  network?: string | null;
}

export interface OnboardingCardArsenalPreviewCard {
  id: string;
  title: string;
  subtitle: string;
  tint: 'primary' | 'coral' | 'neutral';
}

const PLACEHOLDER_CARDS: OnboardingCardArsenalPreviewCard[] = [
  {
    id: 'placeholder-market-1',
    title: 'Market rewards card',
    subtitle: 'Travel + dining accelerator',
    tint: 'primary',
  },
  {
    id: 'placeholder-market-2',
    title: 'Cashback card',
    subtitle: 'Online + utility baseline',
    tint: 'coral',
  },
  {
    id: 'placeholder-market-3',
    title: 'Entry rewards card',
    subtitle: 'Everyday spend fallback',
    tint: 'neutral',
  },
];

function resolveTint(index: number): OnboardingCardArsenalPreviewCard['tint'] {
  if (index % 3 === 0) return 'primary';
  if (index % 3 === 1) return 'coral';
  return 'neutral';
}

function toTitle(card: OnboardingCardArsenalSourceCard): string {
  return card.displayName?.trim() || card.cardName?.trim() || 'Your rewards card';
}

function toSubtitle(card: OnboardingCardArsenalSourceCard): string {
  const issuer = card.issuer?.trim();
  const network = card.network?.trim();
  if (issuer && network) return `${issuer} • ${network}`;
  if (issuer) return issuer;
  if (network) return network;
  return 'Card linked to your wallet';
}

export function buildOnboardingCardArsenalPreview(
  cards: OnboardingCardArsenalSourceCard[],
  targetCount: number = 3
): OnboardingCardArsenalPreviewCard[] {
  const normalizedTargetCount = Math.max(1, Math.min(5, targetCount));

  const realCards = cards.slice(0, normalizedTargetCount).map((card, index) => ({
    id: String(card.id ?? `wallet-${index + 1}`),
    title: toTitle(card),
    subtitle: toSubtitle(card),
    tint: resolveTint(index),
  }));

  if (realCards.length >= normalizedTargetCount) {
    return realCards;
  }

  const result = [...realCards];
  const placeholdersNeeded = normalizedTargetCount - result.length;
  for (let i = 0; i < placeholdersNeeded; i += 1) {
    result.push(PLACEHOLDER_CARDS[i % PLACEHOLDER_CARDS.length]);
  }

  return result;
}
