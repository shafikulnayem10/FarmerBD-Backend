export const DHAKA_TZ = 'Asia/Dhaka';

/** YYYY-MM-DD for "today" in Bangladesh time. */
export function todayInDhaka(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: DHAKA_TZ }).format(now);
}

/** YYYYMMDD in Bangladesh time, used in human-readable numbers. */
export function compactDateInDhaka(now: Date = new Date()): string {
  return todayInDhaka(now).replace(/-/g, '');
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000);
}

export function addHours(date: Date, hours: number): Date {
  return new Date(date.getTime() + hours * 3_600_000);
}
