import { derivePostTransactionContext } from '@/hooks/postTransactionFeedbackUtils';
import type { IngestionEvent } from '@/db/schema';

function makeEvent(overrides: Partial<IngestionEvent>): IngestionEvent {
  const now = new Date('2026-02-21T10:00:00.000Z');
  return {
    id: 1,
    userId: 101,
    source: 'gmail',
    sourceEventId: 'evt-1',
    parseStatus: 'parsed',
    merchantKey: 'swiggy',
    merchantLabel: 'Swiggy',
    channel: 'online',
    amount: 1000,
    currency: 'INR',
    eventTimestamp: now,
    rawPayload: null,
    parsedPayload: null,
    parseNotes: null,
    parseError: null,
    metadata: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('derivePostTransactionContext', () => {
  it('uses latest valid parsed transaction context', () => {
    const first = makeEvent({ id: 1, merchantLabel: null, amount: null });
    const second = makeEvent({
      id: 2,
      merchantLabel: 'Amazon',
      amount: 2500,
      channel: 'any',
      parsedPayload: { merchantCategory: 'online_shopping', merchantId: 88 },
    });

    const context = derivePostTransactionContext([first, second]);
    expect(context).not.toBeNull();
    expect(context?.eventId).toBe(2);
    expect(context?.merchantName).toBe('Amazon');
    expect(context?.merchantCategory).toBe('online_shopping');
    expect(context?.merchantId).toBe(88);
    expect(context?.channel).toBe('online');
    expect(context?.amount).toBe(2500);
  });

  it('falls back to payload fields when row fields are missing', () => {
    const event = makeEvent({
      merchantLabel: null,
      amount: null,
      channel: 'any',
      parsedPayload: {
        merchantName: 'Zepto',
        merchantCategory: 'grocery',
        channel: 'app',
        amount: '1999',
      },
    });

    const context = derivePostTransactionContext([event]);
    expect(context?.merchantName).toBe('Zepto');
    expect(context?.merchantCategory).toBe('grocery');
    expect(context?.channel).toBe('app');
    expect(context?.amount).toBe(1999);
  });
});
