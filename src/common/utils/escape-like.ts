/**
 * Escapes the LIKE/ILIKE wildcards % and _ and the escape character itself,
 * so user search text is matched literally. PostgreSQL uses \ as the default
 * LIKE escape character.
 */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export function containsPattern(value: string): string {
  return `%${escapeLike(value)}%`;
}
