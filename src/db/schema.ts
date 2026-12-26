import { sqliteTable, text, integer, real, index, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

// User tables

export const users = sqliteTable('users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  googleId: text('google_id').notNull().unique(),
  email: text('email').notNull().unique(),
  displayName: text('display_name'),
  photoUrl: text('photo_url'),
  mobileNumber: text('mobile_number'),
  monthlySpend: text('monthly_spend'), // "0-25k", "25k-50k", "50k-1L", "1L-3L", "3L+"
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
});

export const userCards = sqliteTable('user_cards', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  cardDbId: integer('card_db_id').references(() => cardDatabase.id, { onDelete: 'set null' }),
  displayName: text('display_name').notNull(),
  last4Digits: text('last_4_digits'),
  network: text('network').notNull(), // Visa, Mastercard, RuPay, Amex
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  customRewards: text('custom_rewards', { mode: 'json' }), // JSON for manual override rules
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
}, (table) => ({
  userIdIdx: index('user_cards_user_id_idx').on(table.userId),
  cardDbIdIdx: index('user_cards_card_db_id_idx').on(table.cardDbId),
}));

export const milestoneState = sqliteTable('milestone_state', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userCardId: integer('user_card_id').notNull().references(() => userCards.id, { onDelete: 'cascade' }),
  milestoneDefId: integer('milestone_def_id').notNull().references(() => milestoneDefinitions.id, { onDelete: 'cascade' }),
  period: text('period').notNull(), // e.g., "2024-Q1", "2024-03"
  periodStart: integer('period_start', { mode: 'timestamp' }).notNull(),
  periodEnd: integer('period_end', { mode: 'timestamp' }).notNull(),
  currentValue: real('current_value').notNull().default(0),
  thresholdValue: real('threshold_value').notNull(),
  isAchieved: integer('is_achieved', { mode: 'boolean' }).notNull().default(false),
  lastUpdated: integer('last_updated', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
}, (table) => ({
  userCardIdIdx: index('milestone_state_user_card_id_idx').on(table.userCardId),
  periodLookupIdx: index('milestone_state_period_lookup_idx').on(table.userCardId, table.period),
}));

export const userPreferences = sqliteTable('user_preferences', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  key: text('key').notNull(),
  value: text('value').notNull(),
});

export const consentAuditEvents = sqliteTable('consent_audit_events', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  source: text('source').notNull(), // onboarding, settings_data_access, settings_advanced, system
  consentKey: text('consent_key').notNull(), // gmail_data_access_consent, sms_ingestion_mode, etc.
  eventType: text('event_type').notNull(), // granted, revoked, updated, permission_requested, ...
  previousValue: text('previous_value'),
  newValue: text('new_value'),
  metadata: text('metadata', { mode: 'json' }),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
}, (table) => ({
  userIdIdx: index('consent_audit_events_user_id_idx').on(table.userId),
  consentKeyIdx: index('consent_audit_events_consent_key_idx').on(table.consentKey),
  sourceIdx: index('consent_audit_events_source_idx').on(table.source),
  createdAtIdx: index('consent_audit_events_created_at_idx').on(table.createdAt),
}));

export const ingestionEvents = sqliteTable('ingestion_events', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  source: text('source').notNull(), // gmail, sms, manual, import
  sourceEventId: text('source_event_id'),
  parseStatus: text('parse_status').notNull().default('parsed'), // parsed, ambiguous, failed
  merchantKey: text('merchant_key'),
  merchantLabel: text('merchant_label'),
  channel: text('channel').notNull().default('any'),
  amount: real('amount'),
  currency: text('currency').notNull().default('INR'),
  eventTimestamp: integer('event_timestamp', { mode: 'timestamp' }),
  rawPayload: text('raw_payload', { mode: 'json' }),
  parsedPayload: text('parsed_payload', { mode: 'json' }),
  parseNotes: text('parse_notes'),
  parseError: text('parse_error'),
  metadata: text('metadata', { mode: 'json' }),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
}, (table) => ({
  userIdIdx: index('ingestion_events_user_id_idx').on(table.userId),
  statusIdx: index('ingestion_events_parse_status_idx').on(table.parseStatus),
  sourceIdx: index('ingestion_events_source_idx').on(table.source),
  receivedAtIdx: index('ingestion_events_created_at_idx').on(table.createdAt),
  sourceEventUniqIdx: uniqueIndex('ingestion_events_source_event_uniq').on(table.userId, table.source, table.sourceEventId),
}));

// Reference tables (pre-loaded)

export const cardDatabase = sqliteTable('card_database', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  issuer: text('issuer').notNull(), // Bank name (e.g., HDFC, ICICI, Axis)
  cardName: text('card_name').notNull(), // Product name (e.g., Regalia Gold, Amazon Pay)
  cardType: text('card_type').notNull(), // credit, debit, prepaid
  network: text('network').notNull(), // Visa, Mastercard, RuPay, Amex
  annualFee: integer('annual_fee').notNull().default(0),
  metadata: text('metadata', { mode: 'json' }), // JSON for additional card info
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
});

export const rewardRules = sqliteTable('reward_rules', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  cardId: integer('card_id').notNull().references(() => cardDatabase.id, { onDelete: 'cascade' }),
  category: text('category').notNull(), // e.g., dining, groceries, fuel
  channels: text('channels', { mode: 'json' }).notNull(), // JSON array: ["online", "offline", "swiggy"]
  rate: real('rate').notNull(), // Reward rate (e.g., 0.05 for 5%)
  pointValue: real('point_value').notNull().default(1), // Value of 1 point in currency
  capType: text('cap_type'), // monthly, quarterly, annual, transaction, null
  capAmount: real('cap_amount'), // Cap value if applicable
  priority: integer('priority').notNull().default(0), // Higher priority rules apply first
  exclusions: text('exclusions', { mode: 'json' }), // JSON for specific merchant/MCC exclusions
}, (table) => ({
  cardIdIdx: index('reward_rules_card_id_idx').on(table.cardId),
}));

export const merchantRewardMatrix = sqliteTable('merchant_reward_matrix', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  source: text('source').notNull(), // kimi_workbook, screenshot_override
  issuer: text('issuer').notNull(),
  cardName: text('card_name').notNull(),
  cardId: integer('card_id').references(() => cardDatabase.id, { onDelete: 'set null' }),
  merchantKey: text('merchant_key').notNull(), // normalized merchant/category key
  merchantLabel: text('merchant_label').notNull(), // raw sheet label
  channel: text('channel').notNull().default('any'), // online, pos, upi, any
  rate: real('rate'), // decimal (e.g., 0.05 for 5%)
  pointValue: real('point_value').notNull().default(1),
  capText: text('cap_text'),
  rawEarnRate: text('raw_earn_rate').notNull(),
  parseStatus: text('parse_status').notNull(), // parsed, no_reward, ambiguous, summary
  isScoreable: integer('is_scoreable', { mode: 'boolean' }).notNull().default(false),
  priority: integer('priority').notNull().default(100),
  metadata: text('metadata', { mode: 'json' }), // raw row and parser notes
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
}, (table) => ({
  cardLookupIdx: index('merchant_reward_matrix_card_id_idx').on(table.cardId),
  merchantLookupIdx: index('merchant_reward_matrix_merchant_key_idx').on(table.merchantKey),
  sourceLookupIdx: index('merchant_reward_matrix_source_idx').on(table.source),
}));

export const userCustomRewardRules = sqliteTable('user_custom_reward_rules', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userCardId: integer('user_card_id').notNull().references(() => userCards.id, { onDelete: 'cascade' }),
  merchantKey: text('merchant_key').notNull(),
  merchantLabel: text('merchant_label'),
  channel: text('channel').notNull().default('any'),
  rate: real('rate').notNull(), // decimal (e.g., 0.03 for 3%)
  pointValue: real('point_value').notNull().default(1),
  capType: text('cap_type'),
  capAmount: real('cap_amount'),
  notes: text('notes'),
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
  updatedAt: integer('updated_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
}, (table) => ({
  userCardIdx: index('user_custom_reward_rules_user_card_id_idx').on(table.userCardId),
  merchantIdx: index('user_custom_reward_rules_merchant_key_idx').on(table.merchantKey),
  uniqPerCardMerchantChannel: uniqueIndex('user_custom_reward_rules_card_merchant_channel_uniq').on(
    table.userCardId,
    table.merchantKey,
    table.channel
  ),
}));

export const milestoneDefinitions = sqliteTable('milestone_definitions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  cardId: integer('card_id').notNull().references(() => cardDatabase.id, { onDelete: 'cascade' }),
  type: text('type').notNull(), // spend_threshold, transaction_count, category_spend
  threshold: real('threshold').notNull(), // Amount or count to achieve
  bonusType: text('bonus_type').notNull(), // cashback, points, voucher
  bonusValue: real('bonus_value').notNull(), // Bonus amount
  period: text('period').notNull(), // monthly, quarterly, annual
  description: text('description').notNull(),
  retired: integer('retired', { mode: 'boolean' }).notNull().default(false),
});

export const merchants = sqliteTable('merchants', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  searchAliases: text('search_aliases', { mode: 'json' }).notNull(), // JSON array for fuzzy search
  primaryCategory: text('primary_category').notNull(),
  secondaryCategories: text('secondary_categories', { mode: 'json' }), // JSON array
  defaultChannel: text('default_channel').notNull(), // online, offline, app
  channelSupport: text('channel_support', { mode: 'json' }).notNull(), // JSON object with channel details
  metadata: text('metadata', { mode: 'json' }), // JSON for additional merchant info
});

export const categories = sqliteTable('categories', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull().unique(),
  parentCategory: text('parent_category'),
  commonMccs: text('common_mccs', { mode: 'json' }), // JSON array of common MCC codes
});

export const metadata = sqliteTable('metadata', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

// Type exports for use in application code

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;

export type UserCard = typeof userCards.$inferSelect;
export type NewUserCard = typeof userCards.$inferInsert;

export type MilestoneState = typeof milestoneState.$inferSelect;
export type NewMilestoneState = typeof milestoneState.$inferInsert;

export type UserPreference = typeof userPreferences.$inferSelect;
export type NewUserPreference = typeof userPreferences.$inferInsert;

export type ConsentAuditEvent = typeof consentAuditEvents.$inferSelect;
export type NewConsentAuditEvent = typeof consentAuditEvents.$inferInsert;

export type IngestionEvent = typeof ingestionEvents.$inferSelect;
export type NewIngestionEvent = typeof ingestionEvents.$inferInsert;

export type CardDatabase = typeof cardDatabase.$inferSelect;
export type NewCardDatabase = typeof cardDatabase.$inferInsert;

export type RewardRule = typeof rewardRules.$inferSelect;
export type NewRewardRule = typeof rewardRules.$inferInsert;

export type MerchantRewardMatrix = typeof merchantRewardMatrix.$inferSelect;
export type NewMerchantRewardMatrix = typeof merchantRewardMatrix.$inferInsert;

export type UserCustomRewardRule = typeof userCustomRewardRules.$inferSelect;
export type NewUserCustomRewardRule = typeof userCustomRewardRules.$inferInsert;

export type MilestoneDefinition = typeof milestoneDefinitions.$inferSelect;
export type NewMilestoneDefinition = typeof milestoneDefinitions.$inferInsert;

export type Merchant = typeof merchants.$inferSelect;
export type NewMerchant = typeof merchants.$inferInsert;

export type Category = typeof categories.$inferSelect;
export type NewCategory = typeof categories.$inferInsert;

export type Metadata = typeof metadata.$inferSelect;
export type NewMetadata = typeof metadata.$inferInsert;
