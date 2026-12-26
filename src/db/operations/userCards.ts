import { db } from '@/db/client';
import { userCards, cardDatabase } from '@/db/schema';
import { eq, sql } from 'drizzle-orm';
import { queueSupabaseUserSync } from '@/remote/sync';

/**
 * Add a card to user's wallet
 * @param userId - User ID
 * @param cardDbId - Card database ID
 * @returns Created user card
 * @throws Error if cardDbId doesn't exist
 */
export async function addCardToWallet(userId: number, cardDbId: number) {
  // Fetch card from database to get details
  const [card] = await db
    .select()
    .from(cardDatabase)
    .where(eq(cardDatabase.id, cardDbId))
    .limit(1);

  if (!card) {
    throw new Error(`Card with id ${cardDbId} not found in database`);
  }

  // Insert into userCards
  const [newUserCard] = await db
    .insert(userCards)
    .values({
      userId,
      cardDbId,
      displayName: card.cardName,
      network: card.network,
      isActive: true,
    })
    .returning();

  queueSupabaseUserSync(userId);
  return newUserCard;
}

export interface DetectedCardPlaceholderInput {
  issuerHint: string | null;
  last4Digits: string | null;
  confidence: number;
  sourceEventId: string;
  reasonCodes: string[];
  networkHint?: string | null;
  productHint?: string | null;
}

export interface DetectedCardPlaceholderUpsertResult {
  status: 'created' | 'duplicate_skipped' | 'invalid';
  userCardId?: number;
  normalizedIssuer?: string | null;
  last4Digits?: string | null;
  resolvedCardDbId?: number | null;
}

function normalizeIssuer(value: string | null | undefined): string | null {
  if (!value) return null;
  const normalized = value
    .toLowerCase()
    .replace(/credit card/gi, '')
    .replace(/bank/gi, '')
    .replace(/[^a-z0-9]+/g, '');
  return normalized.length > 0 ? normalized : null;
}

function normalizeLast4(value: string | null | undefined): string | null {
  if (!value) return null;
  const digits = value.replace(/\D/g, '').slice(-4);
  return digits.length === 4 ? digits : null;
}

function formatDisplayName(issuerHint: string): string {
  const base = issuerHint.trim();
  return /\bcredit card\b/i.test(base) ? base : `${base} Credit Card`;
}

function resolvePlaceholderNetwork(networkHint: string | null | undefined): string {
  if (!networkHint) return 'Unknown';
  const normalized = networkHint.trim().toLowerCase();
  if (normalized === 'visa') return 'Visa';
  if (normalized === 'mastercard') return 'Mastercard';
  if (normalized === 'rupay') return 'RuPay';
  if (normalized === 'amex') return 'Amex';
  return 'Unknown';
}

function normalizeProductHint(value: string | null | undefined): string | null {
  if (!value) return null;
  const normalized = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(credit|card|statement|monthly|bank|your|for|the|period|ending|month|of)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return normalized.length > 0 ? normalized : null;
}

function scoreCardNameMatch(productHint: string, cardName: string): number {
  const normalizedHint = normalizeProductHint(productHint);
  const normalizedCard = normalizeProductHint(cardName);
  if (!normalizedHint || !normalizedCard) return 0;
  if (normalizedHint === normalizedCard) return 1;
  if (normalizedCard.includes(normalizedHint) || normalizedHint.includes(normalizedCard)) return 0.92;

  const hintTokens = new Set(normalizedHint.split(' ').filter(Boolean));
  const cardTokens = new Set(normalizedCard.split(' ').filter(Boolean));
  if (hintTokens.size === 0 || cardTokens.size === 0) return 0;

  let intersection = 0;
  for (const token of hintTokens) {
    if (cardTokens.has(token)) intersection += 1;
  }
  if (intersection === 0) return 0;

  const union = hintTokens.size + cardTokens.size - intersection;
  let score = intersection / Math.max(union, 1);
  if (intersection === hintTokens.size && hintTokens.size >= 2) {
    score += 0.2;
  }
  return Math.min(score, 0.95);
}

async function resolveDetectedCardDbMatch(input: {
  issuerHint: string | null;
  productHint: string | null | undefined;
}): Promise<{ id: number; cardName: string; network: string } | null> {
  const normalizedIssuer = normalizeIssuer(input.issuerHint);
  const normalizedProduct = normalizeProductHint(input.productHint);
  if (!normalizedIssuer || !normalizedProduct) return null;

  const allCards = await db
    .select({
      id: cardDatabase.id,
      issuer: cardDatabase.issuer,
      cardName: cardDatabase.cardName,
      network: cardDatabase.network,
    })
    .from(cardDatabase);

  const issuerCards = allCards.filter((card) => normalizeIssuer(card.issuer) === normalizedIssuer);
  if (issuerCards.length === 0) return null;

  let best: { id: number; cardName: string; network: string; score: number } | null = null;
  let secondBestScore = 0;

  for (const card of issuerCards) {
    const score = scoreCardNameMatch(normalizedProduct, card.cardName);
    if (!best || score > best.score) {
      secondBestScore = best?.score ?? 0;
      best = { id: card.id, cardName: card.cardName, network: card.network, score };
      continue;
    }
    if (score > secondBestScore) {
      secondBestScore = score;
    }
  }

  if (!best) return null;
  if (best.score < 0.55) return null;
  if (best.score - secondBestScore < 0.12) return null;

  return {
    id: best.id,
    cardName: best.cardName,
    network: best.network,
  };
}

export async function upsertDetectedCardPlaceholder(
  userId: number,
  detection: DetectedCardPlaceholderInput,
): Promise<DetectedCardPlaceholderUpsertResult> {
  const normalizedIssuer = normalizeIssuer(detection.issuerHint);
  const normalizedLast4 = normalizeLast4(detection.last4Digits);
  const matchedCard = await resolveDetectedCardDbMatch({
    issuerHint: detection.issuerHint,
    productHint: detection.productHint,
  });

  if (!normalizedIssuer || !detection.sourceEventId) {
    return {
      status: 'invalid',
      normalizedIssuer,
      last4Digits: normalizedLast4,
      resolvedCardDbId: matchedCard?.id ?? null,
    };
  }

  if (!normalizedLast4 && !matchedCard) {
    return {
      status: 'invalid',
      normalizedIssuer,
      last4Digits: normalizedLast4,
      resolvedCardDbId: null,
    };
  }

  const existingCards = await getUserCards(userId);
  const duplicateByIssuerLast4 = normalizedLast4 ? existingCards.find((card) => {
    const rowIssuer = normalizeIssuer(card.issuer ?? card.displayName);
    const rowLast4 = normalizeLast4(card.last4Digits);
    return rowIssuer === normalizedIssuer && rowLast4 === normalizedLast4;
  }) : undefined;

  if (duplicateByIssuerLast4) {
    return {
      status: 'duplicate_skipped',
      userCardId: duplicateByIssuerLast4.id,
      normalizedIssuer,
      last4Digits: normalizedLast4,
      resolvedCardDbId: matchedCard?.id ?? null,
    };
  }

  if (matchedCard) {
    const duplicateByResolvedCard = existingCards.find((card) => {
      if (card.cardDbId === matchedCard.id) return true;
      const rowIssuer = normalizeIssuer(card.issuer ?? card.displayName);
      const rowCardName = normalizeProductHint(card.cardName ?? card.displayName);
      const resolvedCardName = normalizeProductHint(matchedCard.cardName);
      return rowIssuer === normalizedIssuer && rowCardName === resolvedCardName;
    });

    if (duplicateByResolvedCard) {
      return {
        status: 'duplicate_skipped',
        userCardId: duplicateByResolvedCard.id,
        normalizedIssuer,
        last4Digits: normalizedLast4,
        resolvedCardDbId: matchedCard.id,
      };
    };
  }

  const [created] = await db
    .insert(userCards)
    .values({
      userId,
      cardDbId: matchedCard?.id ?? null,
      displayName: matchedCard?.cardName ?? formatDisplayName(detection.issuerHint ?? 'Detected Card'),
      last4Digits: normalizedLast4 ?? null,
      network: matchedCard?.network ?? resolvePlaceholderNetwork(detection.networkHint),
      isActive: true,
    })
    .returning();

  queueSupabaseUserSync(userId);

  return {
    status: 'created',
    userCardId: created.id,
    normalizedIssuer,
    last4Digits: normalizedLast4,
    resolvedCardDbId: matchedCard?.id ?? null,
  };
}

/**
 * Get all cards for a user with joined card database details
 * @param userId - User ID
 * @returns Array of user cards with card details
 */
export async function getUserCards(userId: number) {
  return await db
    .select({
      id: userCards.id,
      userId: userCards.userId,
      cardDbId: userCards.cardDbId,
      displayName: userCards.displayName,
      last4Digits: userCards.last4Digits,
      network: userCards.network,
      isActive: userCards.isActive,
      customRewards: userCards.customRewards,
      createdAt: userCards.createdAt,
      updatedAt: userCards.updatedAt,
      issuer: cardDatabase.issuer,
      cardName: cardDatabase.cardName,
      annualFee: cardDatabase.annualFee,
    })
    .from(userCards)
    .leftJoin(cardDatabase, eq(userCards.cardDbId, cardDatabase.id))
    .where(eq(userCards.userId, userId));
}

/**
 * Remove card from user's wallet (hard delete)
 * @param userCardId - User card ID
 * @returns Deleted user card
 */
export async function removeCardFromWallet(userCardId: number) {
  const [existing] = await db
    .select({ userId: userCards.userId })
    .from(userCards)
    .where(eq(userCards.id, userCardId))
    .limit(1);

  const [deleted] = await db
    .delete(userCards)
    .where(eq(userCards.id, userCardId))
    .returning();

  if (existing) {
    queueSupabaseUserSync(existing.userId);
  }

  return deleted;
}

/**
 * Update editable user card fields.
 * @param userCardId - User card ID
 * @param updates - Editable fields
 */
export async function updateUserCardDetails(
  userCardId: number,
  updates: {
    displayName?: string;
    last4Digits?: string | null;
  }
) {
  const [existing] = await db
    .select({ userId: userCards.userId })
    .from(userCards)
    .where(eq(userCards.id, userCardId))
    .limit(1);

  const [updated] = await db
    .update(userCards)
    .set({
      ...updates,
      updatedAt: sql`(unixepoch())`,
    })
    .where(eq(userCards.id, userCardId))
    .returning();

  if (existing) {
    queueSupabaseUserSync(existing.userId);
  }

  return updated;
}
