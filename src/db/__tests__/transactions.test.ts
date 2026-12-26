import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/expo-sqlite/driver';
import { activateMilestone } from '@/db/operations/milestones';
import { getTransactionHistory, logTransaction, type LogTransactionInput } from '@/db/operations/transactions';
import { getCurrentPeriod } from '@/milestone/periods';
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

const DAY = 24 * 60 * 60 * 1000;
const progress = (cardId: number) =>
  sqlite.prepare('SELECT current_value AS v FROM milestone_state WHERE user_card_id = ?').get(cardId)?.v;
const input = (over: Partial<LogTransactionInput> = {}): LogTransactionInput => ({
  userId: 1, merchantName: 'Swiggy', merchantCategory: 'dining', channel: 'online', amount: 1000,
  recommendedUserCardId: 1, recommendedCardName: 'Card A', usedUserCardId: 1, usedCardName: 'Card A',
  expectedRewardValue: 10, expectedRewardRate: 0.01, ...over,
});

beforeAll(() => {
  sqlite.exec('PRAGMA foreign_keys = ON');
  for (const { tag } of journal.entries) {
    sqlite.exec(readFileSync(join(__dirname, '../migrations', tag + '.sql'), 'utf8'));
  }
});
afterAll(() => sqlite.close());

beforeEach(() => {
  sqlite.exec(`
    DELETE FROM users; DELETE FROM milestone_definitions; DELETE FROM card_database;
    INSERT INTO users (id,google_id,email) VALUES (1,'a','a'),(2,'b','b');
    INSERT INTO card_database (id,issuer,card_name,card_type,network) VALUES (1,'X','A','credit','Visa');
    INSERT INTO user_cards (id,user_id,card_db_id,display_name,network)
      VALUES (1,1,1,'Card A','Visa'),(2,1,1,'Card B','Visa'),(3,2,1,'Other user','Visa');
    INSERT INTO milestone_definitions (id,card_id,type,threshold,bonus_type,bonus_value,period,description,retired) VALUES
      (1,1,'spend_threshold',1500,'points',100,'annual','old terms',1),
      (2,1,'spend_threshold',2000,'points',100,'annual','new terms',0),
      (3,1,'spend_threshold',500,'points',10,'monthly','monthly terms',0);
  `);
});

async function track(userCardId: number) {
  await activateMilestone(userCardId, 2);
}

describe('logTransaction', () => {
  it('credits the card actually used, not the recommended one', async () => {
    await track(1);
    await track(2);
    await logTransaction(input({ usedUserCardId: 2, usedCardName: 'Card B' }));
    expect(progress(1)).toBe(0);
    expect(progress(2)).toBe(1000);
    expect((await getTransactionHistory(1))[0]).toMatchObject({ recommendedUserCardId: 1, usedUserCardId: 2 });
  });

  it('credits no card when the card used is outside the wallet', async () => {
    await track(1);
    await logTransaction(input({ usedUserCardId: null, usedCardName: null }));
    expect(progress(1)).toBe(0);
  });

  it('records a repeated event once', async () => {
    await track(1);
    await logTransaction(input({ eventId: 'evt-1' }));
    await logTransaction(input({ eventId: 'evt-1' }));
    expect(await getTransactionHistory(1)).toHaveLength(1);
    expect(progress(1)).toBe(1000);
  });

  it('keeps two genuine purchases that look identical', async () => {
    await logTransaction(input({ eventId: 'evt-1' }));
    await logTransaction(input({ eventId: 'evt-2' }));
    expect(await getTransactionHistory(1)).toHaveLength(2);
  });

  it('loses nothing under concurrent writes', async () => {
    await track(1);
    await Promise.all(Array.from({ length: 10 }, () => logTransaction(input({ amount: 100 }))));
    expect(await getTransactionHistory(1)).toHaveLength(10);
    expect(progress(1)).toBe(1000);
  });

  it('rolls back the history entry when the milestone update fails', async () => {
    await track(1);
    sqlite.exec("CREATE TRIGGER fail_ms BEFORE UPDATE ON milestone_state BEGIN SELECT RAISE(ABORT,'stop'); END;");
    try {
      await expect(logTransaction(input())).rejects.toThrow();
    } finally {
      sqlite.exec('DROP TRIGGER fail_ms');
    }
    expect(await getTransactionHistory(1)).toHaveLength(0);
    expect(progress(1)).toBe(0);
  });

  it("rejects another user's card", async () => {
    await expect(logTransaction(input({ usedUserCardId: 3 }))).rejects.toThrow();
    expect(await getTransactionHistory(1)).toHaveLength(0);
  });

  it('keeps more than 200 recent entries but drops old ones beyond that', async () => {
    const entry = (id: string, loggedAt: number) => ({
      ...input(), id, merchantId: null, loggedAt,
    });
    const now = Date.now();
    const seeded = [
      ...Array.from({ length: 250 }, (_, i) => entry(`recent-${i}`, now - i * 60_000)),
      entry('ancient', now - 500 * DAY),
    ];
    sqlite.prepare('INSERT INTO user_preferences (user_id,key,value) VALUES (1,?,?)')
      .run('transaction_history_v1', JSON.stringify(seeded));
    await logTransaction(input({ eventId: 'new' }));
    const all = await getTransactionHistory(1, Infinity);
    expect(all).toHaveLength(251);
    expect(all.some((tx) => tx.id === 'ancient')).toBe(false);
  });
});

describe('bank milestone exclusions', () => {
  const setCard = (issuer: string, name: string) =>
    sqlite.prepare('UPDATE card_database SET issuer = ?, card_name = ? WHERE id = 1').run(issuer, name);

  it.each([
    ['Swiggy', 1000, undefined],
    ['Indian Oil', 0, 'excluded'],
    ['Airtel', 0, 'excluded'],
    ['Tanishq', 0, 'excluded'],
    ['Paytm', 0, 'unclear'],
    ['Netflix', 0, 'unclear'],
  ])('Atlas at %s adds %d', async (merchantName, added, skipped) => {
    setCard('Axis Bank', 'Atlas Credit Card');
    await track(1);
    const logged = await logTransaction(input({ merchantName }));
    expect(progress(1)).toBe(added);
    expect(logged.milestoneSkipped).toBe(skipped);
    expect(await getTransactionHistory(1)).toHaveLength(1);
  });

  it('still counts excluded spend towards a personal goal', async () => {
    setCard('Axis Bank', 'Atlas');
    sqlite.exec("UPDATE milestone_definitions SET bonus_type = 'tracking_goal' WHERE id = 2");
    await track(1);
    const logged = await logTransaction(input({ merchantName: 'Indian Oil' }));
    expect(progress(1)).toBe(1000);
    expect(logged.milestoneSkipped).toBeUndefined();
  });

  it('counts all spend on a card whose milestone terms are not in hand', async () => {
    setCard('SBI', 'Elite');
    await track(1);
    await logTransaction(input({ merchantName: 'Indian Oil' }));
    expect(progress(1)).toBe(1000);
  });
});

describe('activateMilestone', () => {
  const count = () => sqlite.prepare('SELECT count(*) AS n FROM milestone_state').get()?.n;

  it('is idempotent within a period and keeps progress', async () => {
    const first = await activateMilestone(1, 2);
    await logTransaction(input());
    const second = await activateMilestone(1, 2);
    expect(second.id).toBe(first.id);
    expect(second.currentValue).toBe(1000);
    expect(count()).toBe(1);
  });

  const trackRetired = (progressSoFar: number) => {
    const { period, periodStart, periodEnd } = getCurrentPeriod('annual');
    sqlite.prepare(`INSERT INTO milestone_state
      (user_card_id,milestone_def_id,period,period_start,period_end,current_value,threshold_value) VALUES (1,1,?,?,?,?,1500)`)
      .run(period, Math.floor(periodStart.getTime() / 1000), Math.floor(periodEnd.getTime() / 1000), progressSoFar);
  };

  it('moves progress from a retired version to its replacement', async () => {
    trackRetired(1400);
    const moved = await activateMilestone(1, 2);
    expect(moved).toMatchObject({ milestoneDefId: 2, currentValue: 1400, thresholdValue: 2000, isAchieved: false });
    expect(count()).toBe(1);
    // A different milestone period, or another card, is unaffected.
    await activateMilestone(1, 3);
    await activateMilestone(2, 2);
    expect(count()).toBe(3);
  });

  it('keeps an achievement earned under the old terms', async () => {
    trackRetired(1600);
    sqlite.exec('UPDATE milestone_state SET is_achieved = 1');
    expect(await activateMilestone(1, 2)).toMatchObject({ currentValue: 1600, isAchieved: false });
    expect(sqlite.prepare('SELECT is_achieved AS a FROM milestone_state WHERE milestone_def_id = 1').get()?.a).toBe(1);
  });

  it('leaves a retired tier alone when several live tiers could replace it', async () => {
    sqlite.exec(`INSERT INTO milestone_definitions (id,card_id,type,threshold,bonus_type,bonus_value,period,description,retired)
      VALUES (4,1,'spend_threshold',9000,'points',900,'annual','higher tier',0)`);
    trackRetired(45);
    await activateMilestone(1, 4);
    expect(count()).toBe(2);
  });
});
