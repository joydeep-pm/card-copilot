import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/expo-sqlite/driver';
import { getMilestoneDefinitionsForCard } from '@/db/operations/milestoneDefinitions';
import { seedDatabase } from '@/db/seed';
import journal from '@/db/migrations/meta/_journal.json';

jest.mock('@/db/client', () => ({ get db() { return mockDb; } }));

const sqlite = new DatabaseSync(':memory:');
// Run Drizzle's real synchronous Expo transaction against SQLite without a device.
const mockDb = drizzle({
  prepareSync(query: string) {
    const stmt = sqlite.prepare(query);
    return {
      executeSync: (params: SQLInputValue[]) => stmt.run(...params),
      executeForRawResultSync(params: SQLInputValue[]) {
        stmt.setReturnArrays(true);
        return { getAllSync: () => stmt.all(...params) };
      },
    };
  },
} as unknown as Parameters<typeof drizzle>[0]);

beforeAll(() => {
  sqlite.exec('PRAGMA foreign_keys = ON');
  for (const { tag } of journal.entries) {
    sqlite.exec(readFileSync(join(__dirname, '../migrations', tag + '.sql'), 'utf8'));
  }
  sqlite.exec("INSERT INTO users (google_id,email) VALUES ('a','a'),('b','b')");
});
afterAll(() => sqlite.close());

it('keeps 247 cards, IDs and tracked progress across repeats and upgrades', async () => {
  await seedDatabase();
  const snapshot = () => sqlite.prepare('SELECT * FROM reward_rules').all();
  const original = snapshot();
  expect(original.length).toBeGreaterThan(0);
  await seedDatabase();
  expect(snapshot()).toEqual(original);
  sqlite.exec(`
    INSERT INTO user_cards (user_id,card_db_id,display_name,network) VALUES (1,1,'test','test');
    INSERT INTO milestone_state (user_card_id,milestone_def_id,period,period_start,period_end,current_value,threshold_value)
    VALUES (1,1,'monthly',1,2,45,100);
    UPDATE metadata SET value = 'old' WHERE key = 'seed_version';
    UPDATE milestone_definitions SET description = 'stale' WHERE id = 1;
  `);
  await seedDatabase();
  expect(sqlite.prepare('SELECT count(*) AS n FROM card_database').get()).toEqual({ n: 247 });
  expect(sqlite.prepare('SELECT description FROM milestone_definitions WHERE id = 1').get()?.description).not.toBe('stale');
  expect(sqlite.prepare('SELECT milestone_def_id,current_value FROM milestone_state').get())
    .toEqual({ milestone_def_id: 1, current_value: 45 });
  sqlite.exec(`
    UPDATE milestone_definitions SET threshold = -1 WHERE id = 1;
    UPDATE metadata SET value = 'old' WHERE key = 'seed_version';
  `);
  await seedDatabase();
  const available = await getMilestoneDefinitionsForCard(1);
  expect(available.length).toBeGreaterThan(0);
  expect(available.some((row) => row.id === 1)).toBe(false);
  expect(sqlite.prepare('SELECT milestone_def_id,current_value FROM milestone_state').get())
    .toEqual({ milestone_def_id: 1, current_value: 45 });
  expect(sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
});

it('gives both Atlas entries the three published levels and keeps existing progress', async () => {
  await seedDatabase();
  const atlas = (name: string) => sqlite.prepare("SELECT id FROM card_database WHERE issuer='Axis Bank' AND card_name=?").get(name)!.id as number;
  const levels = (name: string) => sqlite.prepare(
    'SELECT threshold, bonus_value AS miles FROM milestone_definitions WHERE card_id=? AND retired=0 ORDER BY threshold'
  ).all(atlas(name)).map((row) => [row.threshold, row.miles]);
  const published = [[300000, 2500], [750000, 2500], [1500000, 5000]];
  expect(levels('Atlas Credit Card')).toEqual(published);
  expect(levels('Atlas')).toEqual(published);

  // An install from before the correction, already tracking the 7.5 lakh level.
  const cardId = atlas('Atlas Credit Card');
  sqlite.exec(`
    DELETE FROM milestone_definitions WHERE card_id = ${cardId} AND threshold <> 750000;
    UPDATE milestone_definitions SET bonus_value = 7500 WHERE card_id = ${cardId};
    INSERT INTO user_cards (id,user_id,card_db_id,display_name,network) VALUES (900,1,${cardId},'Atlas','Visa');
    INSERT INTO milestone_state (user_card_id,milestone_def_id,period,period_start,period_end,current_value,threshold_value)
      SELECT 900, id, '2026', 1, 2, 123456, 750000 FROM milestone_definitions WHERE card_id = ${cardId};
    UPDATE metadata SET value = 'old' WHERE key = 'seed_version';
  `);
  await seedDatabase();
  expect(levels('Atlas Credit Card')).toEqual(published);
  expect(sqlite.prepare(`SELECT s.current_value AS spent, d.bonus_value AS miles, d.retired FROM milestone_state s
    JOIN milestone_definitions d ON d.id = s.milestone_def_id WHERE s.user_card_id = 900`).all())
    .toEqual([{ spent: 123456, miles: 2500, retired: 0 }]);
  sqlite.exec('DELETE FROM user_cards WHERE id = 900');
});

it('stops scoring unsourced screenshot rates on an existing install', async () => {
  await seedDatabase();
  const scored = () => sqlite.prepare("SELECT count(*) AS n FROM merchant_reward_matrix WHERE source='screenshot_override' AND is_scoreable=1").get();
  sqlite.exec(`
    UPDATE merchant_reward_matrix SET is_scoreable = 1 WHERE source = 'screenshot_override';
    UPDATE metadata SET value = 'old' WHERE key = 'seed_version';
  `);
  expect(scored()).toEqual({ n: 50 });
  await seedDatabase();
  expect(scored()).toEqual({ n: 0 });
});

it('rolls back earlier writes when a late insert fails', async () => {
  await seedDatabase();
  sqlite.exec(`
    UPDATE metadata SET value = 'old' WHERE key = 'seed_version';
    CREATE TRIGGER fail_matrix BEFORE INSERT ON merchant_reward_matrix BEGIN SELECT RAISE(ABORT,'stop'); END;
  `);
  const before = sqlite.prepare('SELECT * FROM reward_rules').all();
  await expect(seedDatabase()).rejects.toThrow();
  expect(sqlite.prepare('SELECT * FROM reward_rules').all()).toEqual(before);
  expect(sqlite.prepare("SELECT value FROM metadata WHERE key='seed_version'").get()?.value).toBe('old');
  sqlite.exec('DROP TRIGGER fail_matrix');
});

it('deduplicates ingestion IDs only within each user and source', () => {
  const insert = sqlite.prepare("INSERT INTO ingestion_events (user_id,source,source_event_id) VALUES (?, 'sms', 'same')");
  insert.run(1);
  insert.run(2);
  expect(() => insert.run(1)).toThrow(/UNIQUE/);
});
