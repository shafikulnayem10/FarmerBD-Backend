/** "Rahim Uddin Khan" -> "Rahim K."; "Rahim" -> "Rahim". Used on public reviews. */
export function maskName(fullName: string | null | undefined): string {
  const parts = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return 'FarmerBD buyer';
  }
  if (parts.length === 1) {
    return parts[0];
  }
  const last = parts[parts.length - 1];
  return `${parts[0]} ${last.charAt(0).toUpperCase()}.`;
}
