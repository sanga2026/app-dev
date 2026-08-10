import { AppDataSource } from '../../config/data-source';
import { seedCurrencies } from './01-currencies.seed';
import { seedCountries } from './02-countries.seed';
import { seedIndiaStates } from './03-india-states.seed';
import { seedDocumentTypes } from './04-document-types.seed';
import { seedSystemRoles } from './05-system-roles.seed';
import { seedSuperAdminUser } from './06-super-admin.seed';
import { seedSubscriptionPlans } from './07-subscription-plans.seed';
import { seedPromotions } from './08-promotions.seed';
import { seedReferenceLists } from './09-reference-lists.seed';
import { seedPlatformLanguages } from './10-platform-languages.seed';

async function runSeeds() {
  console.log('🌱 Initializing database connection...');

  try {
    await AppDataSource.initialize();
    console.log('✅ Database connected.\n');

    console.log('▶  Running: Currencies');
    await seedCurrencies();

    console.log('▶  Running: Countries');
    await seedCountries();

    console.log('▶  Running: India States');
    await seedIndiaStates();

    console.log('▶  Running: Document Types');
    await seedDocumentTypes();

    console.log('▶  Running: System Roles');
    await seedSystemRoles();

    console.log('▶  Running: Super Admin User');
    await seedSuperAdminUser();

    console.log('▶  Running: Subscription Plans');
    await seedSubscriptionPlans();

    console.log('▶  Running: Promotions');
    await seedPromotions();

    console.log('▶  Running: Reference Lists');
    await seedReferenceLists();

    console.log('▶  Running: Platform Languages');
    await seedPlatformLanguages();

    console.log('\n🎉 All seeds completed successfully!');
  } catch (error) {
    console.error('❌ Seed failed:', error);
    process.exit(1);
  } finally {
    await AppDataSource.destroy();
  }
}

runSeeds();
