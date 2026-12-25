import { AppDataSource } from '../../config/data-source';
import { seedCurrencies } from './01-currencies.seed';
import { seedCountries } from './02-countries.seed';
import { seedIndiaStates } from './03-india-states.seed';
import { seedDocumentTypes } from './04-document-types.seed';
import { seedSystemRoles } from './05-system-roles.seed';
import { seedPlatformOwnerUser } from './06-super-admin.seed';
import { seedSubscriptionPlans } from './07-subscription-plans.seed';
import { seedPromotions } from './08-promotions.seed';
import { seedReferenceLists } from './09-reference-lists.seed';
import { seedPlatformLanguages } from './10-platform-languages.seed';
import { seedSystemMessages } from './11-system-messages.seed';
import { seedSystemMessagesBatch2 } from './12-system-messages-batch2.seed';
import { seedSystemMessagesBatch3 } from './13-system-messages-batch3.seed';
import { seedSystemMessagesBatch4 } from './14-system-messages-batch4.seed';
import { seedSystemMessagesBatch5 } from './15-system-messages-batch5.seed';
import { seedSystemMessagesBatch6 } from './16-system-messages-batch6.seed';
import { seedSystemMessagesBatch7 } from './17-system-messages-batch7.seed';
import { seedSystemMessagesBatch8 } from './18-system-messages-batch8.seed';
import { seedSystemMessagesBatch9 } from './19-system-messages-batch9.seed';
import { seedSystemMessagesBatch10 } from './20-system-messages-batch10.seed';
import { seedSystemMessagesBatch11 } from './21-system-messages-batch11.seed';
import { seedSystemMessagesBatch12 } from './22-system-messages-batch12.seed';
import { seedSystemMessagesBatch13 } from './23-system-messages-batch13.seed';
import { seedSystemMessagesBatch14 } from './24-system-messages-batch14.seed';
import { seedSystemMessagesBatch15 } from './25-system-messages-batch15.seed';
import { seedSystemMessagesBatch16 } from './26-system-messages-batch16.seed';
import { seedSystemMessagesBatch17 } from './27-system-messages-batch17.seed';
import { seedSystemMessagesBatch18 } from './28-system-messages-batch18.seed';
import { seedSystemMessagesBatch19 } from './29-system-messages-batch19.seed';
import { seedSystemMessagesBatch20 } from './30-system-messages-batch20.seed';
import { seedSystemMessagesBatch21 } from './31-system-messages-batch21.seed';
import { seedSystemMessagesBatch22 } from './32-system-messages-batch22.seed';
import { seedSystemMessagesBatch23 } from './33-system-messages-batch23.seed';
import { seedSystemMessagesBatch24 } from './35-system-messages-batch24.seed';
import { seedSystemMessagesBatch25 } from './36-system-messages-batch25.seed';
import { seedSystemMessagesBatch26 } from './37-system-messages-batch26.seed';
import { seedSystemMessagesBatch27 } from './38-system-messages-batch27.seed';
import { seedSystemMessagesBatch28 } from './39-system-messages-batch28.seed';
import { seedSystemMessagesBatch29 } from './40-system-messages-batch29.seed';
import { seedGeographyMudalgi } from './41-geography-mudalgi.seed';
import { seedStandardDocumentTemplates } from './42-standard-document-templates.seed';
import { seedSystemMessagesBatch30 } from './43-system-messages-batch30.seed';
import { seedSystemMessagesHindi } from './44-system-messages-hindi.seed';
import { seedStandardMessages } from './45-standard-messages.seed';
import { seedSystemMessagesBatch31 } from './46-system-messages-batch31.seed';
import { seedSystemMessagesBatch32 } from './47-system-messages-batch32.seed';
import { seedApproverFlags } from './48-approver-flags.seed';
import { seedInAppAlerts } from './49-inapp-alerts.seed';
import { seedSupportAlertLinks } from './50-support-alert-links.seed';
import { seedHelpArticles } from './51-help-articles.seed';
import { seedSystemMessagesBatch33 } from './52-system-messages-batch33.seed';
import { seedSystemMessagesBatch34 } from './53-system-messages-batch34.seed';
import { seedSystemMessagesBatch35 } from './57-system-messages-batch35.seed';
import { seedSystemMessagesBatch36 } from './59-system-messages-batch36.seed';
import { seedRolesByPermission } from './63-roles-by-permission.seed';
import { seedBranchNumberRanges } from './64-branch-number-ranges.seed';
import { seedBankOnboardingChecks } from './65-bank-onboarding-checks.seed';
import { seedBranchOnboardingChecks } from './66-branch-onboarding-checks.seed';
import { seedCustomerOnboardingChecks } from './67-customer-onboarding-checks.seed';
import { seedAccountOpeningChecks } from './68-account-opening-checks.seed';
import { seedBranchDepositDue } from './69-branch-deposit-due.seed';
import { seedChatConversations } from './58-chat-conversations.seed';
import { seedOfferUses } from './60-offer-uses.seed';
import { seedBranchJobSchedules } from './61-branch-job-schedules.seed';
import { seedSystemLogBranches } from './62-system-log-branches.seed';
import { seedSystemLogsWorkflow } from './54-system-logs-workflow.seed';
import { seedTicketWorkflow } from './55-ticket-workflow.seed';
import { seedPlanFeatures } from './56-plan-features.seed';
import { seedGlCatalogue } from './34-gl-catalogue.seed';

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

    console.log('▶  Running: Platform Owner User');
    await seedPlatformOwnerUser();

    console.log('▶  Running: Subscription Plans');
    await seedSubscriptionPlans();

    console.log('▶  Running: Promotions');
    await seedPromotions();

    console.log('▶  Running: Reference Lists');
    await seedReferenceLists();

    console.log('▶  Running: Platform Languages');
    await seedPlatformLanguages();

    console.log('▶  Running: System Messages');
    await seedSystemMessages();

    console.log('▶  Running: System Messages (batch 2)');
    await seedSystemMessagesBatch2();

    console.log('▶  Running: System Messages (batch 3)');
    await seedSystemMessagesBatch3();

    console.log('▶  Running: System Messages (batch 4)');
    await seedSystemMessagesBatch4();

    console.log('▶  Running: System Messages (batch 5)');
    await seedSystemMessagesBatch5();

    console.log('▶  Running: System Messages (batch 6)');
    await seedSystemMessagesBatch6();

    console.log('▶  Running: System Messages (batch 7)');
    await seedSystemMessagesBatch7();

    console.log('▶  Running: System Messages (batch 8)');
    await seedSystemMessagesBatch8();

    console.log('▶  Running: System Messages (batch 9)');
    await seedSystemMessagesBatch9();

    console.log('▶  Running: System Messages (batch 10)');
    await seedSystemMessagesBatch10();

    console.log('▶  Running: System Messages (batch 11)');
    await seedSystemMessagesBatch11();

    console.log('▶  Running: System Messages (batch 12)');
    await seedSystemMessagesBatch12();

    console.log('▶  Running: System Messages (batch 13)');
    await seedSystemMessagesBatch13();

    console.log('▶  Running: System Messages (batch 14)');
    await seedSystemMessagesBatch14();

    console.log('▶  Running: System Messages (batch 15)');
    await seedSystemMessagesBatch15();

    console.log('▶  Running: System Messages (batch 16)');
    await seedSystemMessagesBatch16();

    console.log('▶  Running: System Messages (batch 17)');
    await seedSystemMessagesBatch17();

    console.log('▶  Running: System Messages (batch 18)');
    await seedSystemMessagesBatch18();

    console.log('▶  Running: System Messages (batch 19)');
    await seedSystemMessagesBatch19();

    console.log('▶  Running: System Messages (batch 20)');
    await seedSystemMessagesBatch20();
    await seedSystemMessagesBatch21();
    await seedSystemMessagesBatch22();
    await seedSystemMessagesBatch23();

    console.log('▶  Running: System Messages (batch 24)');
    await seedSystemMessagesBatch24();

    console.log('▶  Running: System Messages (batch 25)');
    await seedSystemMessagesBatch25();
    await seedSystemMessagesBatch26();
    await seedSystemMessagesBatch27();
    await seedSystemMessagesBatch28();
    await seedSystemMessagesBatch29();
    await seedGeographyMudalgi();
    await seedStandardDocumentTemplates();
    await seedStandardMessages();
    await seedSystemMessagesBatch30();
    await seedSystemMessagesBatch31();
    await seedSystemMessagesBatch32();
    await seedApproverFlags();
    await seedInAppAlerts();
    await seedSupportAlertLinks();
    await seedHelpArticles();
    await seedSystemMessagesBatch33();
    await seedSystemMessagesBatch34();
    await seedSystemMessagesBatch35();
    await seedSystemMessagesBatch36();
    await seedChatConversations();
    await seedOfferUses();
    await seedBranchJobSchedules();
    await seedSystemLogBranches();
    await seedSystemLogsWorkflow();
    await seedTicketWorkflow();
    await seedPlanFeatures();
    await seedRolesByPermission();
    await seedBranchNumberRanges();
    await seedBankOnboardingChecks();
    await seedBranchOnboardingChecks();
    await seedCustomerOnboardingChecks();
    await seedAccountOpeningChecks();
    await seedBranchDepositDue();
    // After every message batch, so it can fill Hindi on all of them.
    await seedSystemMessagesHindi();

    // Last, because it links the banks' existing chart rows back to the
    // catalogue and wants every other reference table already in place.
    console.log('▶  Running: GL Catalogue');
    await seedGlCatalogue();

    console.log('\n🎉 All seeds completed successfully!');
  } catch (error) {
    console.error('❌ Seed failed:', error);
    process.exit(1);
  } finally {
    await AppDataSource.destroy();
  }
}

runSeeds();
