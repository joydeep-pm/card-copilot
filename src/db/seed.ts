import { and, eq, notExists } from 'drizzle-orm';
import { db } from './client';
import * as schema from './schema';

const cardsData = require('../../assets/data/cards.json');
const merchantsData = require('../../assets/data/merchants.json');
const categoriesData = require('../../assets/data/categories.json');
const merchantMatrixData = require('../../assets/data/card-merchant-reward-matrix.json');

const normalize = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');

function getFallbackMilestoneThreshold(annualFee: number): number {
  if (annualFee >= 10000) return 300000;
  if (annualFee >= 5000) return 250000;
  if (annualFee >= 1000) return 150000;
  return 100000;
}

function buildFallbackMilestone(card: { annual_fee?: number }) {
  const threshold = getFallbackMilestoneThreshold(Number(card.annual_fee ?? 0));
  return {
    type: 'spend_threshold',
    threshold,
    bonus_type: 'tracking_goal',
    bonus_value: 0,
    period: 'quarterly',
    description: `Track ₹${threshold.toLocaleString('en-IN')} spend this quarter (personal milestone).`,
  };
}

const bundleVersion = JSON.stringify([
  cardsData.version, merchantsData.version, categoriesData.version, merchantMatrixData.version,
]);

export async function seedDatabase() {
  db.transaction(seedBundle, { behavior: 'immediate' });
}

function seedBundle(tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) {
  const seedVersion = tx.select()
    .from(schema.metadata)
    .where(eq(schema.metadata.key, 'seed_version')).all();

  if (seedVersion.length > 0 && seedVersion[0].value === bundleVersion) {
    console.log('Database already seeded with version', cardsData.version);
    return;
  }

  console.log('Seeding database with version', cardsData.version);
  let insertedMerchants = 0;
  let insertedCards = 0;
  let updatedCards = 0;
  let insertedRules = 0;
  let insertedMilestones = 0;
  let insertedMerchantMatrixRows = 0;

  // Seed categories
  for (const cat of categoriesData.categories) {
    tx.insert(schema.categories).values({
      name: cat.name,
      parentCategory: cat.parent_category,
      commonMccs: cat.common_mccs,
    }).onConflictDoNothing().run();
  }

  // Seed only missing merchants by name.
  const existingMerchants = tx
    .select({ name: schema.merchants.name })
    .from(schema.merchants).all();
  const merchantNameSet = new Set(existingMerchants.map((row) => row.name.toLowerCase()));

  for (const merchant of merchantsData.merchants) {
    if (merchantNameSet.has(String(merchant.name).toLowerCase())) {
      continue;
    }

    tx.insert(schema.merchants).values({
      name: merchant.name,
      searchAliases: merchant.search_aliases,
      primaryCategory: merchant.primary_category,
      secondaryCategories: merchant.secondary_categories,
      defaultChannel: merchant.default_channel,
      channelSupport: merchant.channel_support,
      metadata: merchant.metadata,
    }).run();
    merchantNameSet.add(String(merchant.name).toLowerCase());
    insertedMerchants += 1;
  }

  // Seed only missing cards by (issuer, card_name) to prevent duplicates.
  const existingCards = tx
    .select({
      id: schema.cardDatabase.id,
      issuer: schema.cardDatabase.issuer,
      cardName: schema.cardDatabase.cardName,
    })
    .from(schema.cardDatabase).all();
  const cardMap = new Map(
    existingCards.map((row) => [`${normalize(row.issuer)}::${normalize(row.cardName)}`, row])
  );

  // Full cutover: replace all reward mappings for the new version.
  tx.delete(schema.rewardRules).run();
  tx.delete(schema.merchantRewardMatrix).run();
  const previous = tx.select().from(schema.milestoneDefinitions).all();

  for (const card of cardsData.cards) {
    const cardKey = `${normalize(card.issuer)}::${normalize(card.card_name)}`;
    const existingCard = cardMap.get(cardKey);
    let cardId: number;

    if (existingCard) {
      cardId = existingCard.id;
      tx.update(schema.cardDatabase)
        .set({
          cardType: card.card_type,
          network: card.network,
          annualFee: card.annual_fee,
          metadata: card.metadata,
        })
        .where(eq(schema.cardDatabase.id, cardId)).run();
      updatedCards += 1;
    } else {
      const [insertedCard] = tx.insert(schema.cardDatabase).values({
        issuer: card.issuer,
        cardName: card.card_name,
        cardType: card.card_type,
        network: card.network,
        annualFee: card.annual_fee,
        metadata: card.metadata,
      }).returning().all();
      insertedCards += 1;
      cardId = insertedCard.id;
      cardMap.set(cardKey, {
        id: cardId,
        issuer: card.issuer,
        cardName: card.card_name,
      });
    }

    // Insert reward rules
    for (const rule of card.reward_rules) {
      tx.insert(schema.rewardRules).values({
        cardId,
        category: rule.category,
        channels: rule.channels,
        rate: rule.rate,
        pointValue: rule.point_value,
        capType: rule.cap_type,
        capAmount: rule.cap_amount,
        priority: rule.priority,
        exclusions: rule.exclusions,
      }).run();
      insertedRules += 1;
    }

    // Insert milestone definitions.
    // If card has no explicit milestone bonus, add a personal tracking goal so milestone UX stays available.
    const milestonesToInsert =
      Array.isArray(card.milestone_bonuses) && card.milestone_bonuses.length > 0
        ? card.milestone_bonuses
        : [buildFallbackMilestone(card)];

    for (const milestone of milestonesToInsert) {
      const definition = {
        cardId,
        type: milestone.type,
        threshold: milestone.threshold,
        bonusType: milestone.bonus_type,
        bonusValue: milestone.bonus_value,
        period: milestone.period,
        description: milestone.description,
        retired: false,
      };
      const index = previous.findIndex((row) =>
        row.cardId === cardId && row.type === definition.type &&
        row.period === definition.period && row.threshold === definition.threshold &&
        row.bonusType === definition.bonusType
      );
      if (index >= 0) {
        const [existing] = previous.splice(index, 1);
        tx.update(schema.milestoneDefinitions).set(definition)
          .where(eq(schema.milestoneDefinitions.id, existing.id)).run();
      } else {
        tx.insert(schema.milestoneDefinitions).values(definition).run();
        insertedMilestones += 1;
      }
    }
  }

  // Retired definitions still referenced by progress must survive the cascade.
  for (const { id } of previous) {
    tx.update(schema.milestoneDefinitions).set({ retired: true })
      .where(eq(schema.milestoneDefinitions.id, id)).run();
    tx.delete(schema.milestoneDefinitions).where(and(
      eq(schema.milestoneDefinitions.id, id),
      notExists(tx.select().from(schema.milestoneState).where(eq(schema.milestoneState.milestoneDefId, id))),
    )).run();
  }

  // Seed merchant reward matrix rows (raw workbook rows + curated overrides).
  for (const row of merchantMatrixData.rows ?? []) {
    const cardKey = `${normalize(row.issuer)}::${normalize(row.card_name)}`;
    const mappedCard = cardMap.get(cardKey);
    tx.insert(schema.merchantRewardMatrix).values({
      source: row.source,
      issuer: row.issuer,
      cardName: row.card_name,
      cardId: mappedCard?.id ?? null,
      merchantKey: row.merchant_key,
      merchantLabel: row.merchant_label,
      channel: row.channel || 'any',
      rate: typeof row.rate === 'number' ? row.rate : null,
      pointValue: typeof row.point_value === 'number' ? row.point_value : 1,
      capText: row.cap_text || null,
      rawEarnRate: row.raw_earn_rate || '',
      parseStatus: row.parse_status || 'ambiguous',
      isScoreable: Boolean(row.is_scoreable),
      priority: typeof row.priority === 'number' ? row.priority : 100,
      metadata: row.metadata ?? null,
    }).run();
    insertedMerchantMatrixRows += 1;
  }

  // Mark seed version (upsert so version upgrades are persisted).
  tx.insert(schema.metadata).values({
    key: 'seed_version',
    value: bundleVersion,
  }).onConflictDoUpdate({
    target: schema.metadata.key,
    set: { value: bundleVersion },
  }).run();

  tx.insert(schema.metadata).values({
    key: 'reward_cutover_baseline_date',
    value: '2026-02-18',
  }).onConflictDoUpdate({
    target: schema.metadata.key,
    set: { value: '2026-02-18' },
  }).run();

  console.log(
    'Database seeded successfully with version',
    cardsData.version,
    `| merchants +${insertedMerchants}, cards +${insertedCards}/${updatedCards} updated, rules +${insertedRules}, milestones +${insertedMilestones}, merchant-matrix +${insertedMerchantMatrixRows}`
  );
}

export async function loadBundledData() {
  await seedDatabase();
}

export const checkAndReseedIfNeeded = seedDatabase;
