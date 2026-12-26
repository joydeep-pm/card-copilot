import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/expo-sqlite/driver';
import { getCardYearSettings, setCardAnniversary } from '@/db/operations/cardAnniversary';
import { activateMilestone, getMilestonesForUserCards } from '@/db/operations/milestones';
import { logTransaction } from '@/db/operations/transactions';
import journal from '@/db/migrations/meta/_journal.json';

jest.mock('@/db/client', () => ({ get db() { return mockDb; } }));
jest.mock('@/remote/sync', () => ({ queueSupabaseUserSync: jest.fn() }));

const sqlite = new DatabaseSync(':memory:');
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
});
afterAll(() => sqlite.close());

beforeEach(() => {
  jest.useFakeTimers({ now: new Date(2026, 11, 25, 12) });
  sqlite.exec(`
    DELETE FROM users; DELETE FROM milestone_definitions; DELETE FROM card_database;
    INSERT INTO users (id,google_id,email) VALUES (1,'a','a');
    INSERT INTO card_database (id,issuer,card_name,card_type,network)
      VALUES (1,'Axis Bank','Atlas Credit Card','credit','Visa'),(2,'X','A','credit','Visa');
    INSERT INTO user_cards (id,user_id,card_db_id,display_name,network)
      VALUES (1,1,1,'Atlas','Visa'),(2,1,2,'Other','Visa');
    INSERT INTO milestone_definitions (id,card_id,type,threshold,bonus_type,bonus_value,period,description,retired) VALUES
      (1,1,'spend_threshold',300000,'points',2500,'annual','3L',0),
      (2,1,'spend_threshold',750000,'points',2500,'annual','7.5L',0),
      (3,1,'spend_threshold',50000,'tracking_goal',0,'annual','goal',0),
      (4,2,'spend_threshold',100000,'points',100,'annual','other',0);
  `);
});
afterEach(() => jest.useRealTimers());

const spend = (usedUserCardId: number, amount: number) => logTransaction({
  userId: 1, merchantName: 'Swiggy', merchantCategory: 'dining', channel: 'online', amount,
  recommendedUserCardId: 1, recommendedCardName: 'Atlas', usedUserCardId, usedCardName: 'x',
  expectedRewardValue: 0, expectedRewardRate: 0,
});
const live = async (cardId = 1) =>
  (await getMilestonesForUserCards([cardId])).map((m) => [m.milestoneDefId, m.period, m.currentValue, m.periodUnknown]);

describe('Atlas card year', () => {
  it('asks only for cards whose bank counts from the card date', async () => {
    const settings = await getCardYearSettings([1, 2]);
    expect(settings.get(1)).toBeNull();
    expect(settings.has(2)).toBe(false);
  });

  it('moves running milestones and their progress to the card year', async () => {
    await activateMilestone(1, 1);
    await activateMilestone(1, 3);
    await spend(1, 11000);
    await setCardAnniversary(1, '03-15');
    expect(await live()).toEqual([[1, '2026-03-15', 11000, false], [3, '2026', 11000, false]]);
    const [atlas] = await getMilestonesForUserCards([1]);
    expect(atlas.periodEnd.getFullYear()).toBe(2027);
    await spend(1, 1000);
    expect((await live())[0]).toEqual([1, '2026-03-15', 12000, false]);
  });

  it('keeps counting past 31 December and stops at the anniversary', async () => {
    await activateMilestone(1, 1);
    await setCardAnniversary(1, '03-15');
    jest.setSystemTime(new Date(2027, 0, 5));
    await spend(1, 500);
    expect(await live()).toEqual([[1, '2026-03-15', 500, false]]);
    jest.setSystemTime(new Date(2027, 2, 15));
    await spend(1, 700);
    expect(await live()).toEqual([]);
    expect(await activateMilestone(1, 1)).toMatchObject({ period: '2027-03-15', currentValue: 0 });
  });

  it('does not lose or restart progress on 1 January while the date is missing', async () => {
    const first = await activateMilestone(1, 1);
    await spend(1, 11000);
    jest.setSystemTime(new Date(2027, 0, 5));
    await spend(1, 1000);
    expect((await activateMilestone(1, 1)).id).toBe(first.id);
    expect(await live()).toEqual([[1, '2026', 12000, true]]);
    await setCardAnniversary(1, '03-15');
    expect(await live()).toEqual([[1, '2026-03-15', 12000, false]]);
  });

  it('lets a wrong date be corrected without losing progress', async () => {
    await activateMilestone(1, 1);
    await spend(1, 2000);
    await setCardAnniversary(1, '03-15');
    await setCardAnniversary(1, '10-01');
    expect(await live()).toEqual([[1, '2026-10-01', 2000, false]]);
    expect((await getCardYearSettings([1])).get(1)).toBe('10-01');
  });

  it('rejects a bad date or a calendar-year card without changing anything', async () => {
    await activateMilestone(2, 4);
    await expect(setCardAnniversary(1, '02-31')).rejects.toThrow('Not a valid');
    await expect(setCardAnniversary(2, '03-15')).rejects.toThrow('does not use a card year');
    expect(await live(2)).toEqual([[4, '2026', 0, false]]);
  });
});
