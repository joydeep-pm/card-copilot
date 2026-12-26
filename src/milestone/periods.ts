/**
 * Period calculation utilities for milestone tracking
 * Uses date-fns for accurate date calculations
 */

import {
  startOfQuarter,
  endOfQuarter,
  startOfMonth,
  endOfMonth,
  startOfYear,
  endOfYear,
  format,
  differenceInDays,
  isAfter,
} from 'date-fns';
import type { PeriodType, Period } from './types';

/**
 * Get the current period boundaries for a given period type
 * @param periodType - Type of period (monthly, quarterly, annual)
 * @param date - Reference date (defaults to current date)
 * @returns Period object with period string, start, and end dates
 */
export function getCurrentPeriod(periodType: PeriodType, date: Date = new Date()): Period {
  switch (periodType) {
    case 'monthly': {
      const periodStart = startOfMonth(date);
      const periodEnd = endOfMonth(date);
      const period = format(date, 'yyyy-MM'); // e.g., "2026-02"
      return { period, periodStart, periodEnd };
    }

    case 'quarterly': {
      const periodStart = startOfQuarter(date);
      const periodEnd = endOfQuarter(date);
      const quarter = Math.floor(date.getMonth() / 3) + 1;
      const period = `${format(date, 'yyyy')}-Q${quarter}`; // e.g., "2026-Q1"
      return { period, periodStart, periodEnd };
    }

    case 'annual': {
      const periodStart = startOfYear(date);
      const periodEnd = endOfYear(date);
      const period = format(date, 'yyyy'); // e.g., "2026"
      return { period, periodStart, periodEnd };
    }

    default:
      throw new Error(`Unknown period type: ${periodType}`);
  }
}

/**
 * Check if a period has expired
 * @param periodEnd - End date of the period
 * @returns true if current date is past period end
 */
export function isPeriodExpired(periodEnd: Date): boolean {
  return isAfter(new Date(), periodEnd);
}

/**
 * Get number of days remaining until period expires
 * @param periodEnd - End date of the period
 * @returns Number of days remaining (negative if expired)
 */
export function getDaysRemaining(periodEnd: Date): number {
  return differenceInDays(periodEnd, new Date());
}
