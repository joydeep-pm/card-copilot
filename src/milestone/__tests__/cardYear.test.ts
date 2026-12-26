import { buildMilestoneForecasts } from '../forecast';
import { formatCardYear, getCardYear, getMilestonePeriod, parseAnniversary, selectLiveMilestones } from '../cardYear';
import type { MilestoneWithProgress } from '../types';

describe('parseAnniversary', () => {
  it.each([['15/03', '03-15'], ['5-3', '03-05'], [' 29/02 ', '02-29']])('reads %s', (input, expected) => {
    expect(parseAnniversary(input)).toBe(expected);
  });
  it.each(['', '15', '31/04', '30/02', '00/05', '12/13', '15/03/2024'])('rejects %p', (input) => {
    expect(parseAnniversary(input)).toBeNull();
  });
});

describe('getCardYear', () => {
  const year = (anniversary: string, date: Date) => formatCardYear(anniversary, date);

  it('runs from one anniversary to the day before the next', () => {
    expect(year('03-15', new Date(2026, 11, 25))).toBe('15 Mar 2026 to 14 Mar 2027');
  });
  it('starts a new year on the anniversary itself', () => {
    expect(year('03-15', new Date(2027, 2, 14, 23, 59))).toBe('15 Mar 2026 to 14 Mar 2027');
    expect(year('03-15', new Date(2027, 2, 15))).toBe('15 Mar 2027 to 14 Mar 2028');
  });
  it('matches the calendar year for a 1 January card, as in the Axis example', () => {
    expect(year('01-01', new Date(2026, 5, 1))).toBe('1 Jan 2026 to 31 Dec 2026');
  });
  it('handles a card issued on 29 February', () => {
    expect(year('02-29', new Date(2027, 5, 1))).toBe('28 Feb 2027 to 28 Feb 2028');
    expect(year('02-29', new Date(2028, 5, 1))).toBe('29 Feb 2028 to 27 Feb 2029');
  });
});

describe('live milestones', () => {
  const now = new Date(2027, 0, 2);
  const row = (over = {}) => ({
    userCardId: 1, milestoneDefId: 7, period: '2026', periodStart: new Date(2026, 0, 1),
    periodType: 'annual', bonusType: 'points', ...over,
  });

  it('drops last calendar year for other cards', () => {
    expect(selectLiveMilestones([row()], new Map(), now)).toEqual([]);
  });
  it('keeps progress past 31 December while the card date is missing', () => {
    expect(selectLiveMilestones([row()], new Map([[1, null]]), now)).toMatchObject([{ periodUnknown: true }]);
  });
  it('leaves personal goals and monthly milestones on the calendar', () => {
    expect(getMilestonePeriod('annual', 'tracking_goal', '03-15', now)?.period).toBe('2027');
    expect(getMilestonePeriod('monthly', 'points', '03-15', now)?.period).toBe('2027-01');
    expect(getMilestonePeriod('annual', 'points', '03-15', now)?.period).toBe(getCardYear('03-15', now).period);
  });
  it('gives no daily target while the end date is unknown', () => {
    const milestone = {
      id: 1, userCardId: 1, currentValue: 11000, thresholdValue: 300000, isAchieved: false, description: 'x',
      periodStart: new Date(2026, 0, 1), periodEnd: new Date(2026, 11, 31),
    } as MilestoneWithProgress;
    expect(buildMilestoneForecasts([milestone], now)).toHaveLength(1);
    expect(buildMilestoneForecasts([{ ...milestone, periodUnknown: true }], now)).toEqual([]);
  });
});
