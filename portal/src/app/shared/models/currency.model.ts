export interface Currency {
  code: string;
  /** Map of platform-language code -> display name, e.g. { en: 'Indian
   * Rupee', kn: 'ಭಾರತೀಯ ರೂಪಾಯಿ' } — see PlatformLanguageService for the set
   * of codes a name slot can exist for — always carries at least the
   * platform's default language's key. */
  labels: Record<string, string>;
  symbol: string;
  decimalPlaces: number;
  isActive: boolean;
  /** UI-only, set locally while a status-toggle request is in flight. */
  isUpdating?: boolean;
}
