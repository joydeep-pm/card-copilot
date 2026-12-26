import { format, startOfDay } from 'date-fns';
import { PERSONAL_GOAL } from '@/catalogue/milestoneSpend';
import { getCurrentPeriod } from './periods';
import type { Period, PeriodType } from './types';

/** Month and day a card was issued, as MM-DD. */
export type CardAnniversary = string;

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function isValid(month: number, day: number): boolean {
  return month >= 1 && month <= 12 && day >= 1 && day <= DAYS_IN_MONTH[month - 1];
}

/** Reads a day and month such as 15/03. Returns null when it is not a real date. */
export function parseAnniversary(input: string): CardAnniversary | null {
  const match = /^\s*(\d{1,2})\s*[/-]\s*(\d{1,2})\s*$/.exec(input);
  if (!match || !isValid(Number(match[2]), Number(match[1]))) return null;
  return `${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
}

export function isAnniversary(value: string): value is CardAnniversary {
  const match = /^(\d{2})-(\d{2})$/.exec(value);
  return !!match && isValid(Number(match[1]), Number(match[2]));
}

/** 29 February falls back to the 28th in other years. */
function anniversaryIn(year: number, anniversary: CardAnniversary): Date {
  const [month, day] = anniversary.split('-').map(Number);
  const lastDay = new Date(year, month, 0).getDate();
  return startOfDay(new Date(year, month - 1, Math.min(day, lastDay)));
}

/** The card year that contains `date`: from one anniversary to the day before the next. */
export function getCardYear(anniversary: CardAnniversary, date: Date = new Date()): Period {
  const thisYear = anniversaryIn(date.getFullYear(), anniversary);
  const startYear = date >= thisYear ? date.getFullYear() : date.getFullYear() - 1;
  const periodStart = anniversaryIn(startYear, anniversary);
  const periodEnd = new Date(anniversaryIn(startYear + 1, anniversary).getTime() - 1);
  return { period: format(periodStart, 'yyyy-MM-dd'), periodStart, periodEnd };
}

export function formatCardYear(anniversary: CardAnniversary, date: Date = new Date()): string {
  const { periodStart, periodEnd } = getCardYear(anniversary, date);
  return `${format(periodStart, 'd MMM yyyy')} to ${format(periodEnd, 'd MMM yyyy')}`;
}

/** undefined: the card does not use a card year. null: it does, but the user has not given the date. */
export type CardYearSetting = CardAnniversary | null | undefined;

/** The bank's annual milestones follow the card year. Personal goals and shorter periods do not. */
export function followsCardYear(periodType: string, bonusType: string, setting: CardYearSetting): boolean {
  return setting !== undefined && periodType === 'annual' && bonusType !== PERSONAL_GOAL;
}

/** The current period for a milestone, or null when it depends on a date the user has not given. */
export function getMilestonePeriod(
  periodType: PeriodType,
  bonusType: string,
  setting: CardYearSetting,
  now: Date = new Date()
): Period | null {
  if (!followsCardYear(periodType, bonusType, setting)) return getCurrentPeriod(periodType, now);
  return setting ? getCardYear(setting, now) : null;
}

interface TrackedMilestone {
  userCardId: number;
  milestoneDefId: number;
  period: string;
  periodStart: Date;
  periodType: string;
  bonusType: string;
}

/**
 * Keeps the milestones that are running now. While a card's date is missing its latest milestone
 * stays, marked periodUnknown, so progress is not dropped at a year end that may be the wrong one.
 */
export function selectLiveMilestones<T extends TrackedMilestone>(
  rows: T[],
  settings: Map<number, CardYearSetting>,
  now: Date = new Date()
): (T & { periodUnknown: boolean })[] {
  return rows.flatMap((row): (T & { periodUnknown: boolean })[] => {
    const current = getMilestonePeriod(row.periodType as PeriodType, row.bonusType, settings.get(row.userCardId), now);
    if (current) return row.period === current.period ? [{ ...row, periodUnknown: false }] : [];
    const superseded = rows.some(
      (other) =>
        other.userCardId === row.userCardId &&
        other.milestoneDefId === row.milestoneDefId &&
        other.periodStart > row.periodStart
    );
    return superseded ? [] : [{ ...row, periodUnknown: true }];
  });
}
