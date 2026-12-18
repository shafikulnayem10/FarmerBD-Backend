export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface Paginated<T> {
  data: T[];
  meta: PageMeta;
}

export function pageMeta(page: number, limit: number, total: number): PageMeta {
  return { page, limit, total, totalPages: Math.ceil(total / limit) };
}

export function paginate<T>(
  data: T[],
  total: number,
  page: number,
  limit: number,
): Paginated<T> {
  return { data, meta: pageMeta(page, limit, total) };
}

export function skipTake(page: number, limit: number) {
  return { skip: (page - 1) * limit, take: limit };
}

export function isPaginated(value: unknown): value is Paginated<unknown> {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  const keys = Object.keys(candidate);
  const meta = candidate.meta as Record<string, unknown> | undefined;
  return (
    keys.length === 2 &&
    Array.isArray(candidate.data) &&
    !!meta &&
    typeof meta === 'object' &&
    typeof meta.total === 'number' &&
    typeof meta.page === 'number'
  );
}
