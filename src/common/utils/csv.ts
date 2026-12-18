export interface CsvColumn<T> {
  header: string;
  value: (row: T) => unknown;
}

function escapeCell(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  let text =
    value instanceof Date ? value.toISOString() : typeof value === 'object' ? JSON.stringify(value) : String(value as string | number | boolean);
  // Neutralise spreadsheet formula injection (=, +, -, @, tab, CR at start).
  if (/^[=+\-@\t\r]/.test(text) && Number.isNaN(Number(text))) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/** Small RFC 4180 serializer; CRLF line endings and a UTF-8 BOM for Excel. */
export function toCsv<T>(rows: T[], columns: CsvColumn<T>[]): string {
  const lines = [columns.map((column) => escapeCell(column.header)).join(',')];
  for (const row of rows) {
    lines.push(columns.map((column) => escapeCell(column.value(row))).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/** Builds columns straight from the keys of the first row. */
export function autoColumns<T extends Record<string, unknown>>(rows: T[]): CsvColumn<T>[] {
  const first = rows[0];
  if (!first) {
    return [];
  }
  return Object.keys(first).map((key) => ({ header: key, value: (row: T) => row[key] }));
}
