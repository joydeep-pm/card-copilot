import React from 'react';
import { Alert, Share } from 'react-native';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { ThemeProvider } from '@/ui/design-system/ThemeProvider';
import type { IngestionEvent } from '@/db/schema';
import ParserReviewScreen from '../parser-review';

const mockPush = jest.fn();
const mockUser = { id: 'google-1', dbId: 42, email: 'jane@example.com', displayName: 'Jane Doe' };

const mockUseIngestionEvents = jest.fn();
const mockUseParserAdaptationPlan = jest.fn();
const mockUseIngestionQualityMetrics = jest.fn();
const mockUseUpdateIngestionEvent = jest.fn();
const mockUpdateMutateAsync = jest.fn();
const mockTrackAnalyticsEvent = jest.fn();
const mockApplyParserAdaptationPlanExecution = jest.fn();

let mockCurrentUser: typeof mockUser | null = mockUser;

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({}),
  useFocusEffect: jest.fn(),
  Redirect: ({ href }: { href: string }) => {
    const { Text } = require('react-native');
    return <Text>{`Redirect:${href}`}</Text>;
  },
}));

jest.mock('@react-navigation/bottom-tabs', () => ({
  useBottomTabBarHeight: () => 0,
}));

jest.mock('@/auth/store', () => ({
  useAuthStore: (selector?: (state: { user: typeof mockUser | null }) => unknown) =>
    selector ? selector({ user: mockCurrentUser }) : { user: mockCurrentUser },
}));

// ingestionStatusesForFilter is a trivial pure function; reimplemented here to
// avoid pulling the real hook module's DB-query dependencies into this test.
jest.mock('@/hooks/useIngestionEvents', () => ({
  ingestionStatusesForFilter: (filter: string) => (filter === 'all' ? undefined : [filter]),
  useIngestionEvents: (...args: unknown[]) => mockUseIngestionEvents(...args),
  useParserAdaptationPlan: (...args: unknown[]) => mockUseParserAdaptationPlan(...args),
  useIngestionQualityMetrics: (...args: unknown[]) => mockUseIngestionQualityMetrics(...args),
  useUpdateIngestionEvent: (...args: unknown[]) => mockUseUpdateIngestionEvent(...args),
}));

jest.mock('@/analytics/events', () => ({
  trackAnalyticsEvent: (...args: unknown[]) => mockTrackAnalyticsEvent(...args),
}));

// Apply-loop execution hits the DB layer directly; not exercised by these
// accept/edit/reject/filter tests, so stub it out.
jest.mock('@/db/operations/parserApplyLoopExecution', () => ({
  applyParserAdaptationPlanExecution: (...args: unknown[]) => mockApplyParserAdaptationPlanExecution(...args),
}));

function makeEvent(overrides: Partial<IngestionEvent> = {}): IngestionEvent {
  return {
    id: 1,
    userId: 42,
    source: 'sms',
    sourceEventId: 'evt-1',
    parseStatus: 'ambiguous',
    merchantKey: 'amazon',
    merchantLabel: 'Amazon',
    channel: 'online',
    amount: 1500,
    currency: 'INR',
    eventTimestamp: new Date('2026-07-01T10:00:00Z'),
    rawPayload: null,
    parsedPayload: { confidence: 0.6, reasons: ['fuzzy match'], eventKind: 'transaction' },
    parseNotes: null,
    parseError: null,
    metadata: null,
    createdAt: new Date('2026-07-01T10:00:00Z'),
    updatedAt: new Date('2026-07-01T10:00:00Z'),
    ...overrides,
  } as IngestionEvent;
}

function renderScreen() {
  return render(
    <ThemeProvider>
      <ParserReviewScreen />
    </ThemeProvider>
  );
}

describe('ParserReviewScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCurrentUser = mockUser;

    mockUseIngestionEvents.mockImplementation((_userId: number, filters?: { statuses?: string[] }) => {
      const all = (mockUseIngestionEvents as { __events?: IngestionEvent[] }).__events ?? [];
      const filtered = filters?.statuses
        ? all.filter((event) => filters.statuses!.includes(event.parseStatus))
        : all;
      return { events: filtered, isLoading: false, error: null, refetch: jest.fn() };
    });

    mockUseParserAdaptationPlan.mockReturnValue({ plan: [], isLoading: false, error: null, refetch: jest.fn() });
    mockUseIngestionQualityMetrics.mockReturnValue({ metrics: null, isLoading: false, error: null, refetch: jest.fn() });
    mockUseUpdateIngestionEvent.mockReturnValue({
      mutateAsync: mockUpdateMutateAsync,
      mutate: jest.fn(),
      isPending: false,
    });
    mockUpdateMutateAsync.mockResolvedValue(undefined);

    jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' } as never);
  });

  function setEvents(events: IngestionEvent[]) {
    (mockUseIngestionEvents as { __events?: IngestionEvent[] }).__events = events;
  }

  describe('unauthenticated', () => {
    it('redirects to sign-in and does not render the inbox', () => {
      mockCurrentUser = null;
      setEvents([makeEvent()]);

      renderScreen();

      expect(screen.getByText('Redirect:/(auth)/sign-in')).toBeTruthy();
      expect(screen.queryByText('Parser Review Inbox')).toBeNull();
    });
  });

  describe('empty state', () => {
    it('shows an empty inbox message when there are zero events', () => {
      setEvents([]);

      renderScreen();

      expect(screen.getByText('Inbox is empty')).toBeTruthy();
      expect(
        screen.getByText('No ingestion events yet. Enable Gmail sync or SMS parsing in Settings to start.')
      ).toBeTruthy();
    });

    it('routes to Data Access settings from the empty state', () => {
      setEvents([]);

      renderScreen();
      fireEvent.press(screen.getByText('Open Settings'));

      expect(mockPush).toHaveBeenCalledWith('/(tabs)/settings?section=data_access&source=parser_review_empty_state');
    });
  });

  describe('rendering a mixed list', () => {
    it('renders parsed, ambiguous, and failed events with their status labels', () => {
      setEvents([
        makeEvent({ id: 1, merchantLabel: 'Amazon', parseStatus: 'ambiguous' }),
        makeEvent({ id: 2, merchantLabel: 'Swiggy', parseStatus: 'parsed' }),
        makeEvent({ id: 3, merchantLabel: 'Unknown Merchant', parseStatus: 'failed', parseError: 'No pattern matched' }),
      ]);

      renderScreen();

      expect(screen.getByText('Amazon')).toBeTruthy();
      expect(screen.getByText('Swiggy')).toBeTruthy();
      expect(screen.getByText('Unknown Merchant')).toBeTruthy();
      // "Pending"/"Verified"/"Rejected" also appear as queue-summary labels,
      // so assert on the per-card status badges via getAllByText.
      expect(screen.getAllByText('Pending').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Verified').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Rejected').length).toBeGreaterThan(0);
      expect(screen.getByText('No pattern matched')).toBeTruthy();
    });
  });

  describe('filter tabs', () => {
    beforeEach(() => {
      setEvents([
        makeEvent({ id: 1, merchantLabel: 'Amazon', parseStatus: 'ambiguous' }),
        makeEvent({ id: 2, merchantLabel: 'Swiggy', parseStatus: 'parsed' }),
        makeEvent({ id: 3, merchantLabel: 'Zomato', parseStatus: 'failed' }),
      ]);
    });

    it('shows all events under the "All" tab', () => {
      renderScreen();

      expect(screen.getByText('Amazon')).toBeTruthy();
      expect(screen.getByText('Swiggy')).toBeTruthy();
      expect(screen.getByText('Zomato')).toBeTruthy();
    });

    it('filters to only ambiguous events', () => {
      renderScreen();

      fireEvent.press(screen.getByText('Ambiguous'));

      expect(screen.getByText('Amazon')).toBeTruthy();
      expect(screen.queryByText('Swiggy')).toBeNull();
      expect(screen.queryByText('Zomato')).toBeNull();
    });

    it('filters to only parsed events', () => {
      renderScreen();

      fireEvent.press(screen.getByText('Parsed'));

      expect(screen.getByText('Swiggy')).toBeTruthy();
      expect(screen.queryByText('Amazon')).toBeNull();
      expect(screen.queryByText('Zomato')).toBeNull();
    });

    it('filters to only failed events', () => {
      renderScreen();

      fireEvent.press(screen.getByText('Failed'));

      expect(screen.getByText('Zomato')).toBeTruthy();
      expect(screen.queryByText('Amazon')).toBeNull();
      expect(screen.queryByText('Swiggy')).toBeNull();
    });
  });

  describe('accept action', () => {
    it('calls the update mutation marking the event parsed', async () => {
      const event = makeEvent({ id: 5, merchantLabel: 'Amazon', parseStatus: 'ambiguous', amount: 1500 });
      setEvents([event]);

      renderScreen();
      fireEvent.press(screen.getByText('Accept'));

      await waitFor(() => expect(mockUpdateMutateAsync).toHaveBeenCalledTimes(1));
      const call = mockUpdateMutateAsync.mock.calls[0][0];
      expect(call.eventId).toBe(5);
      expect(call.patch.parseStatus).toBe('parsed');
      expect(call.patch.eventKind).toBe('transaction');
      expect(call.patch.parseError).toBeNull();

      expect(await screen.findByText('Verified — will be scored in next recommendation.')).toBeTruthy();
    });

    it('marks the event kind unknown when there is no positive amount', async () => {
      const event = makeEvent({ id: 6, merchantLabel: 'Amazon', parseStatus: 'ambiguous', amount: 0 });
      setEvents([event]);

      renderScreen();
      fireEvent.press(screen.getByText('Accept'));

      await waitFor(() => expect(mockUpdateMutateAsync).toHaveBeenCalledTimes(1));
      expect(mockUpdateMutateAsync.mock.calls[0][0].patch.eventKind).toBe('unknown');
    });
  });

  describe('reject action', () => {
    it('calls the update mutation marking the event failed and tracks analytics', async () => {
      const event = makeEvent({ id: 7, merchantLabel: 'Amazon', parseStatus: 'ambiguous' });
      setEvents([event]);

      renderScreen();
      fireEvent.press(screen.getByText('Reject'));

      await waitFor(() => expect(mockUpdateMutateAsync).toHaveBeenCalledTimes(1));
      const call = mockUpdateMutateAsync.mock.calls[0][0];
      expect(call.eventId).toBe(7);
      expect(call.patch.parseStatus).toBe('failed');
      expect(call.patch.parseError).toBe('Rejected in parser review inbox');

      expect(mockTrackAnalyticsEvent).toHaveBeenCalledWith(
        'ingestion_parse_failed',
        expect.objectContaining({ userId: 42, eventId: 7, source: 'parser_inbox_reject' })
      );
      expect(await screen.findByText('Rejected — excluded from scoring.')).toBeTruthy();
    });
  });

  describe('edit modal', () => {
    it('pre-fills merchant, amount, and channel from the selected event', () => {
      const event = makeEvent({
        id: 8,
        merchantLabel: 'Amazon',
        amount: 2500,
        channel: 'upi',
        parsedPayload: { eventKind: 'statement' },
      });
      setEvents([event]);

      renderScreen();
      fireEvent.press(screen.getByText('Edit'));

      expect(screen.getByDisplayValue('Amazon')).toBeTruthy();
      expect(screen.getByDisplayValue('2500')).toBeTruthy();
      expect(screen.getByDisplayValue('upi')).toBeTruthy();
    });

    it('saves edited values through the update mutation', async () => {
      const event = makeEvent({ id: 9, merchantLabel: 'Amazon', amount: 1500, channel: 'online' });
      setEvents([event]);

      renderScreen();
      fireEvent.press(screen.getByText('Edit'));

      fireEvent.changeText(screen.getByDisplayValue('Amazon'), 'Amazon Fresh');
      fireEvent.changeText(screen.getByDisplayValue('1500'), '3200');
      fireEvent.changeText(screen.getByDisplayValue('online'), 'pos');
      fireEvent.press(screen.getByText('Save'));

      await waitFor(() => expect(mockUpdateMutateAsync).toHaveBeenCalledTimes(1));
      const call = mockUpdateMutateAsync.mock.calls[0][0];
      expect(call.eventId).toBe(9);
      expect(call.patch.merchantLabel).toBe('Amazon Fresh');
      expect(call.patch.amount).toBe(3200);
      expect(call.patch.channel).toBe('pos');
      expect(call.patch.parseStatus).toBe('parsed');

      expect(await screen.findByText('Edited and verified — will improve scoring accuracy.')).toBeTruthy();
    });

    it('blocks saving with an empty merchant label', async () => {
      const event = makeEvent({ id: 10, merchantLabel: 'Amazon', amount: 1500 });
      setEvents([event]);

      renderScreen();
      fireEvent.press(screen.getByText('Edit'));
      fireEvent.changeText(screen.getByDisplayValue('Amazon'), '   ');
      fireEvent.press(screen.getByText('Save'));

      expect(Alert.alert).toHaveBeenCalledWith('Merchant required', 'Enter merchant label before saving.');
      expect(mockUpdateMutateAsync).not.toHaveBeenCalled();
    });

    it('blocks saving with an invalid amount', async () => {
      const event = makeEvent({ id: 11, merchantLabel: 'Amazon', amount: 1500 });
      setEvents([event]);

      renderScreen();
      fireEvent.press(screen.getByText('Edit'));
      fireEvent.changeText(screen.getByDisplayValue('1500'), '');
      fireEvent.press(screen.getByText('Save'));

      expect(Alert.alert).toHaveBeenCalledWith('Amount required', 'Enter a valid positive amount.');
      expect(mockUpdateMutateAsync).not.toHaveBeenCalled();
    });

    it('cancel dismisses the modal without saving', () => {
      const event = makeEvent({ id: 12, merchantLabel: 'Amazon', amount: 1500 });
      setEvents([event]);

      renderScreen();
      fireEvent.press(screen.getByText('Edit'));
      expect(screen.getByText('Edit parser result')).toBeTruthy();

      fireEvent.press(screen.getByText('Cancel'));

      expect(mockUpdateMutateAsync).not.toHaveBeenCalled();
    });
  });
});
