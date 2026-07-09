/* Country code helpers — ISO 3166-1 alpha-2 to flag emoji + display name. */

let displayNames: Intl.DisplayNames | null = null;
try {
  displayNames = new Intl.DisplayNames(['en'], { type: 'region' });
} catch {
  displayNames = null;
}

export function countryFlag(code: string): string {
  if (!code || code.length !== 2) return '🌐';
  const cc = code.toUpperCase();
  if (!/^[A-Z]{2}$/.test(cc)) return '🌐';
  const A = 0x1f1e6;
  return String.fromCodePoint(A + (cc.charCodeAt(0) - 65), A + (cc.charCodeAt(1) - 65));
}

export function countryName(code: string): string {
  if (!code) return 'Unknown';
  if (displayNames) {
    try {
      return displayNames.of(code.toUpperCase()) ?? code;
    } catch {
      return code;
    }
  }
  return code;
}
