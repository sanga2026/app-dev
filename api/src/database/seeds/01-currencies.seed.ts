import { AppDataSource } from '../../config/data-source';
import { CurrencyEntity } from '../../modules/currencies/entities/currency.entity';

export async function seedCurrencies() {
  const repo = AppDataSource.getRepository(CurrencyEntity);

  const currencies: Partial<CurrencyEntity>[] = [
    {
      code: 'INR',
      labels: { en: 'Indian Rupee' },
      symbol: '₹',
      decimalPlaces: 2,
      isActive: true,
    },
    {
      code: 'USD',
      labels: { en: 'US Dollar' },
      symbol: '$',
      decimalPlaces: 2,
      isActive: true,
    },
    {
      code: 'EUR',
      labels: { en: 'Euro' },
      symbol: '€',
      decimalPlaces: 2,
      isActive: true,
    },
    {
      code: 'GBP',
      labels: { en: 'British Pound' },
      symbol: '£',
      decimalPlaces: 2,
      isActive: true,
    },
    {
      code: 'JPY',
      labels: { en: 'Japanese Yen' },
      symbol: '¥',
      decimalPlaces: 0,
      isActive: true,
    },
    {
      code: 'CNY',
      labels: { en: 'Chinese Yuan' },
      symbol: '¥',
      decimalPlaces: 2,
      isActive: true,
    },
    {
      code: 'CHF',
      labels: { en: 'Swiss Franc' },
      symbol: 'Fr',
      decimalPlaces: 2,
      isActive: true,
    },
    {
      code: 'AUD',
      labels: { en: 'Australian Dollar' },
      symbol: 'A$',
      decimalPlaces: 2,
      isActive: true,
    },
    {
      code: 'CAD',
      labels: { en: 'Canadian Dollar' },
      symbol: 'C$',
      decimalPlaces: 2,
      isActive: true,
    },
    {
      code: 'SGD',
      labels: { en: 'Singapore Dollar' },
      symbol: 'S$',
      decimalPlaces: 2,
      isActive: true,
    },
    {
      code: 'AED',
      labels: { en: 'UAE Dirham' },
      symbol: 'د.إ',
      decimalPlaces: 2,
      isActive: true,
    },
    {
      code: 'SAR',
      labels: { en: 'Saudi Riyal' },
      symbol: '﷼',
      decimalPlaces: 2,
      isActive: true,
    },
    {
      code: 'BDT',
      labels: { en: 'Bangladeshi Taka' },
      symbol: '৳',
      decimalPlaces: 2,
      isActive: true,
    },
    {
      code: 'NPR',
      labels: { en: 'Nepalese Rupee' },
      symbol: '₨',
      decimalPlaces: 2,
      isActive: true,
    },
    {
      code: 'LKR',
      labels: { en: 'Sri Lankan Rupee' },
      symbol: '₨',
      decimalPlaces: 2,
      isActive: true,
    },
    {
      code: 'PKR',
      labels: { en: 'Pakistani Rupee' },
      symbol: '₨',
      decimalPlaces: 2,
      isActive: true,
    },
    {
      code: 'MYR',
      labels: { en: 'Malaysian Ringgit' },
      symbol: 'RM',
      decimalPlaces: 2,
      isActive: true,
    },
    {
      code: 'THB',
      labels: { en: 'Thai Baht' },
      symbol: '฿',
      decimalPlaces: 2,
      isActive: true,
    },
    {
      code: 'IDR',
      labels: { en: 'Indonesian Rupiah' },
      symbol: 'Rp',
      decimalPlaces: 0,
      isActive: true,
    },
    {
      code: 'ZAR',
      labels: { en: 'South African Rand' },
      symbol: 'R',
      decimalPlaces: 2,
      isActive: true,
    },
    {
      code: 'NZD',
      labels: { en: 'New Zealand Dollar' },
      symbol: 'NZ$',
      decimalPlaces: 2,
      isActive: true,
    },
    {
      code: 'HKD',
      labels: { en: 'Hong Kong Dollar' },
      symbol: 'HK$',
      decimalPlaces: 2,
      isActive: true,
    },
    {
      code: 'KRW',
      labels: { en: 'South Korean Won' },
      symbol: '₩',
      decimalPlaces: 0,
      isActive: true,
    },
    {
      code: 'BRL',
      labels: { en: 'Brazilian Real' },
      symbol: 'R$',
      decimalPlaces: 2,
      isActive: true,
    },
    {
      code: 'MXN',
      labels: { en: 'Mexican Peso' },
      symbol: '$',
      decimalPlaces: 2,
      isActive: true,
    },
    {
      code: 'NOK',
      labels: { en: 'Norwegian Krone' },
      symbol: 'kr',
      decimalPlaces: 2,
      isActive: true,
    },
    {
      code: 'SEK',
      labels: { en: 'Swedish Krona' },
      symbol: 'kr',
      decimalPlaces: 2,
      isActive: true,
    },
    {
      code: 'DKK',
      labels: { en: 'Danish Krone' },
      symbol: 'kr',
      decimalPlaces: 2,
      isActive: true,
    },
    {
      code: 'RUB',
      labels: { en: 'Russian Ruble' },
      symbol: '₽',
      decimalPlaces: 2,
      isActive: true,
    },
    {
      code: 'TRY',
      labels: { en: 'Turkish Lira' },
      symbol: '₺',
      decimalPlaces: 2,
      isActive: true,
    },
  ];

  for (const currency of currencies) {
    const exists = await repo.findOne({ where: { code: currency.code! } });
    if (!exists) {
      await repo.save(repo.create(currency));
    }
  }

  console.log(`✅ Currencies seeded (${currencies.length} entries)`);
}
