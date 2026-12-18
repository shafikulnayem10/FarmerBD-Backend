import { BadRequestException } from '@nestjs/common';
import { todayInDhaka } from './dhaka-time.js';

export type GroupBy = 'day' | 'week' | 'month';

export interface Period {
  from: string; // YYYY-MM-DD (Asia/Dhaka, inclusive)
  to: string; // YYYY-MM-DD (inclusive)
  start: Date; // `from` 00:00 Dhaka
  end: Date; // the day after `to`, 00:00 Dhaka (exclusive)
  days: number;
}

const DAY_MS = 86_400_000;

export function dhakaMidnight(date: string): Date {
  return new Date(`${date}T00:00:00+06:00`);
}

/** Adds days to a YYYY-MM-DD calendar date. */
export function shiftDate(date: string, days: number): string {
  const base = new Date(`${date}T00:00:00Z`);
  return new Date(base.getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

/**
 * Resolves a reporting period in Bangladesh time. Defaults to the last
 * `defaultDays` days ending today. Longer than `maxMonths` is rejected.
 */
export function resolvePeriod(
  from: string | undefined,
  to: string | undefined,
  defaultDays: number,
  maxMonths = 24,
): Period {
  const end = to ?? todayInDhaka();
  const start = from ?? shiftDate(end, -(defaultDays - 1));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) {
    throw new BadRequestException('from and to must be dates in YYYY-MM-DD format');
  }
  const startDate = dhakaMidnight(start);
  const endDate = dhakaMidnight(shiftDate(end, 1));
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    throw new BadRequestException('Invalid date');
  }
  if (startDate >= endDate) {
    throw new BadRequestException('from cannot be later than to');
  }
  const days = Math.round((endDate.getTime() - startDate.getTime()) / DAY_MS);
  if (days > Math.round(maxMonths * 30.5)) {
    throw new BadRequestException(`The period can be at most ${maxMonths} months`);
  }
  return { from: start, to: end, start: startDate, end: endDate, days };
}

/** The equally long period right before `period` (for % change). */
export function previousPeriod(period: Period): Period {
  const to = shiftDate(period.from, -1);
  const from = shiftDate(period.from, -period.days);
  return resolvePeriod(from, to, period.days, 1000);
}
