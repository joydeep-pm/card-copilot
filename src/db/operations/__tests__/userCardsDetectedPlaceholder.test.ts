import { upsertDetectedCardPlaceholder } from '@/db/operations/userCards';
import { db } from '@/db/client';
import { queueSupabaseUserSync } from '@/remote/sync';

jest.mock('@/db/client', () => ({
  db: {
    select: jest.fn(),
    insert: jest.fn(),
  },
}));

jest.mock('@/remote/sync', () => ({
  queueSupabaseUserSync: jest.fn(),
}));

const mockedDb = db as unknown as {
  select: jest.Mock;
  insert: jest.Mock;
};

const mockedQueueSync = queueSupabaseUserSync as jest.MockedFunction<typeof queueSupabaseUserSync>;

function mockSelectRows(rows: any[]) {
  const chain = {
    from: jest.fn().mockReturnThis(),
    leftJoin: jest.fn().mockReturnThis(),
    where: jest.fn().mockResolvedValue(rows),
  };
  mockedDb.select.mockReturnValue(chain);
}

function makeJoinedSelectChain(rows: any[]) {
  return {
    from: jest.fn().mockReturnThis(),
    leftJoin: jest.fn().mockReturnThis(),
    where: jest.fn().mockResolvedValue(rows),
  };
}

function makeCatalogSelectChain(rows: any[]) {
  return {
    from: jest.fn().mockResolvedValue(rows),
  };
}

function mockInsertRow(id: number) {
  const chain = {
    values: jest.fn().mockReturnThis(),
    returning: jest.fn().mockResolvedValue([{ id }]),
  };
  mockedDb.insert.mockReturnValue(chain);
  return chain;
}

describe('db/operations/userCards upsertDetectedCardPlaceholder', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('creates detected placeholder card when no duplicate exists', async () => {
    mockSelectRows([]);
    const insertChain = mockInsertRow(321);

    const result = await upsertDetectedCardPlaceholder(7, {
      issuerHint: 'HDFC',
      last4Digits: '4444',
      confidence: 0.82,
      sourceEventId: 'msg-1',
      reasonCodes: ['issuer_from_content', 'last4_masked_xx'],
      networkHint: 'Visa',
    });

    expect(result).toMatchObject({
      status: 'created',
      userCardId: 321,
      normalizedIssuer: 'hdfc',
      last4Digits: '4444',
    });
    expect(mockedDb.insert).toHaveBeenCalledTimes(1);
    expect(insertChain.values).toHaveBeenCalledWith(expect.objectContaining({
      userId: 7,
      cardDbId: null,
      displayName: 'HDFC Credit Card',
      last4Digits: '4444',
      network: 'Visa',
    }));
    expect(mockedQueueSync).toHaveBeenCalledWith(7);
  });

  it('skips duplicate when issuer + last4 already exists in wallet', async () => {
    mockSelectRows([
      {
        id: 11,
        userId: 7,
        cardDbId: 999,
        displayName: 'My HDFC Card',
        last4Digits: '4444',
        network: 'Visa',
        isActive: true,
        customRewards: null,
        createdAt: null,
        updatedAt: null,
        issuer: 'HDFC Bank',
        cardName: 'Regalia',
        annualFee: 0,
      },
    ]);
    mockInsertRow(9999);

    const result = await upsertDetectedCardPlaceholder(7, {
      issuerHint: 'HDFC',
      last4Digits: '4444',
      confidence: 0.8,
      sourceEventId: 'msg-2',
      reasonCodes: ['issuer_from_content'],
    });

    expect(result.status).toBe('duplicate_skipped');
    expect(result.userCardId).toBe(11);
    expect(mockedDb.insert).not.toHaveBeenCalled();
    expect(mockedQueueSync).not.toHaveBeenCalled();
  });

  it('returns invalid when issuer or last4 is missing', async () => {
    mockSelectRows([]);
    mockInsertRow(1);

    const result = await upsertDetectedCardPlaceholder(7, {
      issuerHint: 'ICICI',
      last4Digits: null,
      confidence: 0.2,
      sourceEventId: 'msg-3',
      reasonCodes: ['last4_missing'],
    });

    expect(result.status).toBe('invalid');
    expect(mockedDb.insert).not.toHaveBeenCalled();
    expect(mockedQueueSync).not.toHaveBeenCalled();
  });

  it('is idempotent across repeated sync runs', async () => {
    mockSelectRows([]);
    mockInsertRow(88);

    const first = await upsertDetectedCardPlaceholder(9, {
      issuerHint: 'Axis',
      last4Digits: '1122',
      confidence: 0.76,
      sourceEventId: 'msg-4',
      reasonCodes: ['issuer_from_content', 'last4_ending'],
    });
    expect(first.status).toBe('created');

    mockSelectRows([
      {
        id: 88,
        userId: 9,
        cardDbId: null,
        displayName: 'Axis Credit Card',
        last4Digits: '1122',
        network: 'Unknown',
        isActive: true,
        customRewards: null,
        createdAt: null,
        updatedAt: null,
        issuer: null,
        cardName: null,
        annualFee: null,
      },
    ]);

    const second = await upsertDetectedCardPlaceholder(9, {
      issuerHint: 'Axis',
      last4Digits: '1122',
      confidence: 0.76,
      sourceEventId: 'msg-4-repeat',
      reasonCodes: ['issuer_from_content', 'last4_ending'],
    });

    expect(second.status).toBe('duplicate_skipped');
    expect(mockedDb.insert).toHaveBeenCalledTimes(1);
  });

  it('resolves known card variant and creates mapped wallet card without last4', async () => {
    const catalogChain = makeCatalogSelectChain([
      { id: 901, issuer: 'Axis Bank', cardName: 'Atlas', network: 'Visa' },
      { id: 902, issuer: 'Axis Bank', cardName: 'My Zone', network: 'Visa' },
      { id: 903, issuer: 'HDFC Bank', cardName: 'Tata Neu Infinity', network: 'RuPay' },
    ]);
    const walletChain = makeJoinedSelectChain([]);
    mockedDb.select
      .mockReturnValueOnce(catalogChain as any)
      .mockReturnValueOnce(walletChain as any);
    const insertChain = mockInsertRow(777);

    const result = await upsertDetectedCardPlaceholder(42, {
      issuerHint: 'Axis',
      productHint: 'Atlas',
      last4Digits: null,
      confidence: 0.77,
      sourceEventId: 'msg-variant-only',
      reasonCodes: ['product_hint_present', 'last4_missing'],
    });

    expect(result).toMatchObject({
      status: 'created',
      userCardId: 777,
      resolvedCardDbId: 901,
      normalizedIssuer: 'axis',
      last4Digits: null,
    });
    expect(insertChain.values).toHaveBeenCalledWith(expect.objectContaining({
      userId: 42,
      cardDbId: 901,
      displayName: 'Atlas',
      last4Digits: null,
      network: 'Visa',
    }));
    expect(mockedQueueSync).toHaveBeenCalledWith(42);
  });
});
