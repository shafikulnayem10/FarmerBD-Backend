import { IsIn, IsOptional, IsUUID, Matches } from 'class-validator';
import { todayInDhaka } from '../../common/utils/dhaka-time.js';
import { type GroupBy, type Period, resolvePeriod, shiftDate } from '../../common/utils/period.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const REPORT_PRESETS = ['THIS_WEEK', 'LAST_WEEK', 'THIS_MONTH', 'LAST_MONTH'] as const;
export type ReportPreset = (typeof REPORT_PRESETS)[number];

/** Shared by every report (Stage 2 section 11.2). */
export class ReportPeriodDto {
  @IsOptional()
  @Matches(DATE, { message: 'from must be YYYY-MM-DD' })
  from?: string;

  @IsOptional()
  @Matches(DATE, { message: 'to must be YYYY-MM-DD' })
  to?: string;

  @IsOptional()
  @IsIn(['day', 'week', 'month'])
  groupBy?: GroupBy;

  @IsOptional()
  @IsIn(REPORT_PRESETS)
  preset?: ReportPreset;

  @IsOptional()
  @IsIn(['json', 'csv'])
  format?: 'json' | 'csv';
}

export class AdminReportQueryDto extends ReportPeriodDto {
  @IsOptional()
  @IsUUID()
  farmerId?: string;

  @IsOptional()
  @IsUUID()
  buyerId?: string;

  @IsOptional()
  @IsUUID()
  transporterId?: string;
}

/** ISO weeks (Monday start) to match PostgreSQL date_trunc('week'). */
export function presetRange(preset: ReportPreset, today = todayInDhaka()): { from: string; to: string } {
  const d = new Date(`${today}T00:00:00Z`);
  const weekday = (d.getUTCDay() + 6) % 7; // Monday = 0
  const monday = shiftDate(today, -weekday);
  const monthStart = `${today.slice(0, 7)}-01`;
  switch (preset) {
    case 'THIS_WEEK':
      return { from: monday, to: today };
    case 'LAST_WEEK':
      return { from: shiftDate(monday, -7), to: shiftDate(monday, -1) };
    case 'THIS_MONTH':
      return { from: monthStart, to: today };
    case 'LAST_MONTH': {
      const lastDay = shiftDate(monthStart, -1);
      return { from: `${lastDay.slice(0, 7)}-01`, to: lastDay };
    }
  }
}

export function reportPeriod(dto: ReportPeriodDto): Period & { groupBy: GroupBy } {
  const range = dto.preset ? presetRange(dto.preset) : { from: dto.from, to: dto.to };
  const period = resolvePeriod(range.from, range.to, 30, 24);
  return { ...period, groupBy: dto.groupBy ?? (period.days > 92 ? 'month' : 'day') };
}
