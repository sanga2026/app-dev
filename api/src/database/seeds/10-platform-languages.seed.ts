import { AppDataSource } from '../../config/data-source';
import { PlatformLanguageEntity } from '../../modules/platform-languages/entities/platform-language.entity';

// Snapshot of the 3 languages this app already shipped translation files for
// (public/assets/i18n/{en,kn,hi}.json) and app.component.ts previously
// hardcoded via translate.addLangs([...]) — lifted here unchanged so this is
// a pure "day one" migration, not a behavior change. Going forward, adding a
// language is a Platform Owner action (Platform Settings > Languages) plus
// shipping its i18n JSON file — no code change.
const LANGUAGES: {
  code: string;
  name: string;
  nativeName: string;
  displayOrder: number;
  isDefault?: boolean;
}[] = [
  { code: 'en', name: 'English', nativeName: 'English', displayOrder: 1, isDefault: true },
  { code: 'kn', name: 'Kannada', nativeName: 'ಕನ್ನಡ', displayOrder: 2 },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', displayOrder: 3 },
];

export async function seedPlatformLanguages() {
  const repo = AppDataSource.getRepository(PlatformLanguageEntity);
  let created = 0;

  for (const lang of LANGUAGES) {
    const exists = await repo.findOne({ where: { code: lang.code } });
    if (!exists) {
      await repo.save(repo.create(lang));
      created++;
    }
  }

  console.log(
    `✅ Platform languages seeded (${created} new, ${LANGUAGES.length - created} already present)`,
  );
}
