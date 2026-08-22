import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Eleventh batch — controller-layer messages: banks.controller.ts,
 * tickets.controller.ts, feature-access.controller.ts, branches.controller.ts,
 * subscription-plan.controller.ts, promotion.controller.ts,
 * bank-product.controller.ts, audit.controller.ts, plus shared utils
 * (cron-frequency, bank-deployment, uploads, role-hierarchy). Same
 * idempotent seed pattern as batches 1-10.
 */
const MESSAGES: {
  code: string;
  category: string;
  texts: Record<string, string>;
  description?: string;
}[] = [
  { code: 'BANKS.PLATFORM_ONLY_SCHEDULE', category: 'BANKS',
    texts: { en: 'Only platform staff can manage the billing-reminder job schedule.', kn: 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಸಿಬ್ಬಂದಿ ಮಾತ್ರ ಬಿಲ್ಲಿಂಗ್-ಜ್ಞಾಪನೆ ಕೆಲಸದ ವೇಳಾಪಟ್ಟಿಯನ್ನು ನಿರ್ವಹಿಸಬಹುದು.' } },
  { code: 'BANKS.PLATFORM_ONLY_BILLING_OVERVIEW', category: 'BANKS',
    texts: { en: 'Only platform staff can view the platform-wide billing overview.', kn: 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಸಿಬ್ಬಂದಿ ಮಾತ್ರ ಪ್ಲಾಟ್‌ಫಾರ್ಮ್-ವ್ಯಾಪಿ ಬಿಲ್ಲಿಂಗ್ ಅವಲೋಕನವನ್ನು ವೀಕ್ಷಿಸಬಹುದು.' } },
  { code: 'BANKS.PLATFORM_ONLY_REVENUE_TREND', category: 'BANKS',
    texts: { en: 'Only platform staff can view the platform revenue trend.', kn: 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಸಿಬ್ಬಂದಿ ಮಾತ್ರ ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಆದಾಯ ಪ್ರವೃತ್ತಿಯನ್ನು ವೀಕ್ಷಿಸಬಹುದು.' } },
  { code: 'BANKS.BILLING_RUN_NOT_FOUND', category: 'BANKS',
    texts: { en: 'Run not found.', kn: 'ರನ್ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'BANKS.NO_INSTITUTIONAL_LINK', category: 'BANKS',
    texts: { en: 'Access Denied: No institutional link found.', kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: ಯಾವುದೇ ಸಾಂಸ್ಥಿಕ ಲಿಂಕ್ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'BANKS.IDENTIFICATION_FAILED', category: 'BANKS',
    texts: { en: 'Bank identification failed.', kn: 'ಬ್ಯಾಂಕ್ ಗುರುತಿಸುವಿಕೆ ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'BANKS.PLATFORM_ONLY_CHANGE_PLAN', category: 'BANKS',
    texts: { en: 'Only platform staff can change a subscription plan.', kn: 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಸಿಬ್ಬಂದಿ ಮಾತ್ರ ಚಂದಾದಾರಿಕೆ ಯೋಜನೆಯನ್ನು ಬದಲಾಯಿಸಬಹುದು.' } },
  { code: 'BANKS.PLATFORM_ONLY_RECORD_PAYMENT', category: 'BANKS',
    texts: { en: 'Only platform staff can record a payment.', kn: 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಸಿಬ್ಬಂದಿ ಮಾತ್ರ ಪಾವತಿಯನ್ನು ದಾಖಲಿಸಬಹುದು.' } },
  { code: 'BANKS.BRANCH_USER_CANNOT_VIEW_BANKWIDE_BREAKDOWN', category: 'BANKS',
    texts: { en: "Branch-level users cannot view the bank-wide branch breakdown — see your own branch's usage via usage-breakdown instead.", kn: 'ಶಾಖೆ-ಮಟ್ಟದ ಬಳಕೆದಾರರು ಬ್ಯಾಂಕ್-ವ್ಯಾಪಿ ಶಾಖೆ ವಿಭಜನೆಯನ್ನು ವೀಕ್ಷಿಸಲಾಗುವುದಿಲ್ಲ — ಬದಲಿಗೆ usage-breakdown ಮೂಲಕ ನಿಮ್ಮ ಸ್ವಂತ ಶಾಖೆಯ ಬಳಕೆಯನ್ನು ನೋಡಿ.' } },
  { code: 'BANKS.NOT_YET_DEPLOYED', category: 'BANKS',
    texts: { en: "'{name}' has not been deployed yet. An administrator must complete the bank's deploy checklist (branches, staff, products, number ranges) before banking activities can begin.", kn: "'{name}' ಇನ್ನೂ ನಿಯೋಜಿಸಲ್ಪಟ್ಟಿಲ್ಲ. ಬ್ಯಾಂಕಿಂಗ್ ಚಟುವಟಿಕೆಗಳು ಪ್ರಾರಂಭವಾಗುವ ಮೊದಲು ನಿರ್ವಾಹಕರು ಬ್ಯಾಂಕ್‌ನ ನಿಯೋಜನೆ ಪರಿಶೀಲನಾಪಟ್ಟಿಯನ್ನು (ಶಾಖೆಗಳು, ಸಿಬ್ಬಂದಿ, ಉತ್ಪನ್ನಗಳು, ಸಂಖ್ಯೆ ಶ್ರೇಣಿಗಳು) ಪೂರ್ಣಗೊಳಿಸಬೇಕು." } },
  { code: 'BANKS.SUSPENDED', category: 'BANKS',
    texts: { en: "'{name}' is currently suspended. Banking activity is blocked until it is reactivated.", kn: "'{name}' ಪ್ರಸ್ತುತ ಅಮಾನತುಗೊಂಡಿದೆ. ಇದನ್ನು ಮರುಸಕ್ರಿಯಗೊಳಿಸುವವರೆಗೆ ಬ್ಯಾಂಕಿಂಗ್ ಚಟುವಟಿಕೆಯನ್ನು ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ." } },
  { code: 'BRANCHES.NOT_YET_DEPLOYED', category: 'BRANCHES',
    texts: { en: "'{name}' has not been deployed yet. Complete its deploy checklist (staffing, plus a subscription deposit if this bank bills per-branch) before banking activities can begin there.", kn: "'{name}' ಇನ್ನೂ ನಿಯೋಜಿಸಲ್ಪಟ್ಟಿಲ್ಲ. ಅಲ್ಲಿ ಬ್ಯಾಂಕಿಂಗ್ ಚಟುವಟಿಕೆಗಳು ಪ್ರಾರಂಭವಾಗುವ ಮೊದಲು ಇದರ ನಿಯೋಜನಾ ಪರಿಶೀಲನಾಪಟ್ಟಿಯನ್ನು (ಸಿಬ್ಬಂದಿ, ಮತ್ತು ಈ ಬ್ಯಾಂಕ್ ಪ್ರತಿ-ಶಾಖೆ ಬಿಲ್ ಮಾಡಿದರೆ ಚಂದಾದಾರಿಕೆ ಠೇವಣಿ) ಪೂರ್ಣಗೊಳಿಸಿ." } },
  { code: 'BRANCHES.OPERATIONS_SUSPENDED', category: 'BRANCHES',
    texts: { en: "'{name}' is currently suspended. Banking activity is blocked until it is resumed.", kn: "'{name}' ಪ್ರಸ್ತುತ ಅಮಾನತುಗೊಂಡಿದೆ. ಇದನ್ನು ಪುನರಾರಂಭಿಸುವವರೆಗೆ ಬ್ಯಾಂಕಿಂಗ್ ಚಟುವಟಿಕೆಯನ್ನು ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ." } },

  { code: 'TICKETS.NO_FILE_UPLOADED', category: 'TICKETS',
    texts: { en: 'No file was uploaded.', kn: 'ಯಾವುದೇ ಫೈಲ್ ಅಪ್‌ಲೋಡ್ ಮಾಡಲಾಗಿಲ್ಲ.' } },

  { code: 'FEATURE_ACCESS.PLATFORM_ONLY_MANAGE', category: 'FEATURE_ACCESS',
    texts: { en: 'Only platform staff can manage feature access.', kn: 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಸಿಬ್ಬಂದಿ ಮಾತ್ರ ವೈಶಿಷ್ಟ್ಯ ಪ್ರವೇಶವನ್ನು ನಿರ್ವಹಿಸಬಹುದು.' } },

  { code: 'BRANCHES.SUBSCRIPTION_MANAGE_DENIED', category: 'BRANCHES',
    texts: { en: "Only this bank's own admins (or platform staff) can manage a branch subscription/payment.", kn: 'ಈ ಬ್ಯಾಂಕ್‌ನ ಸ್ವಂತ ನಿರ್ವಾಹಕರು (ಅಥವಾ ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಸಿಬ್ಬಂದಿ) ಮಾತ್ರ ಶಾಖೆ ಚಂದಾದಾರಿಕೆ/ಪಾವತಿಯನ್ನು ನಿರ್ವಹಿಸಬಹುದು.' } },

  { code: 'BRANCHES.DEPLOY_MANAGE_DENIED', category: 'BRANCHES',
    texts: { en: "Only this bank's own admins (or platform staff) can deploy a branch.", kn: 'ಈ ಬ್ಯಾಂಕ್‌ನ ಸ್ವಂತ ನಿರ್ವಾಹಕರು (ಅಥವಾ ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಸಿಬ್ಬಂದಿ) ಮಾತ್ರ ಶಾಖೆಯನ್ನು ನಿಯೋಜಿಸಬಹುದು.' } },
  { code: 'BRANCHES.STATUS_MANAGE_DENIED', category: 'BRANCHES',
    texts: { en: "Only this bank's own admins (or platform staff) can suspend or resume a branch.", kn: 'ಈ ಬ್ಯಾಂಕ್‌ನ ಸ್ವಂತ ನಿರ್ವಾಹಕರು (ಅಥವಾ ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಸಿಬ್ಬಂದಿ) ಮಾತ್ರ ಶಾಖೆಯನ್ನು ಅಮಾನತುಗೊಳಿಸಬಹುದು ಅಥವಾ ಪುನರಾರಂಭಿಸಬಹುದು.' } },

  { code: 'SUBSCRIPTION_PLANS.PLATFORM_ONLY_ACCESS', category: 'SUBSCRIPTION_PLANS',
    texts: { en: 'Only platform staff can access the subscription plan catalog.', kn: 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಸಿಬ್ಬಂದಿ ಮಾತ್ರ ಚಂದಾದಾರಿಕೆ ಯೋಜನೆ ಕ್ಯಾಟಲಾಗ್ ಅನ್ನು ಪ್ರವೇಶಿಸಬಹುದು.' } },

  { code: 'PROMOTIONS.PLATFORM_ONLY_ACCESS', category: 'PROMOTIONS',
    texts: { en: 'Only platform staff can access the promotions catalog.', kn: 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಸಿಬ್ಬಂದಿ ಮಾತ್ರ ಪ್ರಚಾರ ಕ್ಯಾಟಲಾಗ್ ಅನ್ನು ಪ್ರವೇಶಿಸಬಹುದು.' } },

  { code: 'BANK_PRODUCTS.REQUEST_BODY_EMPTY', category: 'BANK_PRODUCTS',
    texts: { en: 'Request body empty.', kn: 'ವಿನಂತಿ ಬಾಡಿ ಖಾಲಿಯಾಗಿದೆ.' } },

  { code: 'AUDIT.UNAUTHORIZED_LOG_VIEW', category: 'AUDIT',
    texts: { en: 'Security Violation: You are not authorized to view these access logs.', kn: 'ಭದ್ರತಾ ಉಲ್ಲಂಘನೆ: ಈ ಪ್ರವೇಶ ಲಾಗ್‌ಗಳನ್ನು ವೀಕ್ಷಿಸಲು ನಿಮಗೆ ಅಧಿಕಾರವಿಲ್ಲ.' } },

  { code: 'SYSTEM_JOBS.FREQUENCY_INVALID', category: 'SYSTEM_JOBS',
    texts: { en: 'frequency must be one of: {options}.', kn: 'frequency ಈ ಕೆಳಗಿನವುಗಳಲ್ಲಿ ಒಂದಾಗಿರಬೇಕು: {options}.' } },

  { code: 'UPLOADS.MIME_TYPE_NOT_ALLOWED', category: 'UPLOADS',
    texts: { en: 'Only PNG, JPEG, WEBP, GIF images or PDF files are allowed.', kn: 'PNG, JPEG, WEBP, GIF ಚಿತ್ರಗಳು ಅಥವಾ PDF ಫೈಲ್‌ಗಳನ್ನು ಮಾತ್ರ ಅನುಮತಿಸಲಾಗಿದೆ.' } },
  { code: 'UPLOADS.UNKNOWN_CONTEXT', category: 'UPLOADS',
    texts: { en: "Unknown upload context '{context}'.", kn: "ಅಪರಿಚಿತ ಅಪ್‌ಲೋಡ್ ಸಂದರ್ಭ '{context}'." } },
  { code: 'UPLOADS.FILE_TOO_LARGE', category: 'UPLOADS',
    texts: { en: 'File exceeds the maximum allowed size of {maxMb}MB.', kn: 'ಫೈಲ್ ಗರಿಷ್ಠ ಅನುಮತಿಸಲಾದ ಗಾತ್ರ {maxMb}MB ಅನ್ನು ಮೀರಿದೆ.' } },
  { code: 'UPLOADS.NO_FILE_UPLOADED', category: 'UPLOADS',
    texts: { en: 'No file was uploaded.', kn: 'ಯಾವುದೇ ಫೈಲ್ ಅಪ್‌ಲೋಡ್ ಮಾಡಲಾಗಿಲ್ಲ.' } },

  { code: 'ROLES.HIERARCHY_EQUAL_OR_OUTRANKS', category: 'ROLES',
    texts: { en: 'Access Denied: You do not have the authority to {action} — their role is equal to or outranks yours.', kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: {action} ಮಾಡಲು ನಿಮಗೆ ಅಧಿಕಾರವಿಲ್ಲ — ಅವರ ಪಾತ್ರ ನಿಮ್ಮದಕ್ಕೆ ಸಮಾನವಾಗಿದೆ ಅಥವಾ ಮೀರಿದೆ.' } },
  { code: 'ROLES.HIERARCHY_OUTRANKS', category: 'ROLES',
    texts: { en: 'Access Denied: You do not have the authority to {action} — it outranks yours.', kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: {action} ಮಾಡಲು ನಿಮಗೆ ಅಧಿಕಾರವಿಲ್ಲ — ಇದು ನಿಮ್ಮದನ್ನು ಮೀರಿದೆ.' } },
  { code: 'ROLES.HIERARCHY_LEVEL_OUTRANKS', category: 'ROLES',
    texts: { en: 'Access Denied: You do not have the authority to {action} — it outranks your own position in the hierarchy.', kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: {action} ಮಾಡಲು ನಿಮಗೆ ಅಧಿಕಾರವಿಲ್ಲ — ಇದು ಶ್ರೇಣಿಯಲ್ಲಿ ನಿಮ್ಮ ಸ್ವಂತ ಸ್ಥಾನವನ್ನು ಮೀರಿದೆ.' } },
];

export async function seedSystemMessagesBatch11() {
  const repo = AppDataSource.getRepository(SystemMessageEntity);
  let created = 0;

  for (const m of MESSAGES) {
    const exists = await repo.findOne({ where: { code: m.code } });
    if (!exists) {
      const row = await repo
        .createQueryBuilder('m')
        .select('MAX(m.messageNumber)', 'max')
        .where('m.category = :category', { category: m.category })
        .getRawOne<{ max: number | null }>();
      await repo.save(repo.create({ ...m, messageNumber: (row?.max ?? 0) + 1, isSystem: false }));
      created++;
    }
  }

  console.log(
    `✅ System messages batch 11 seeded (${created} new, ${MESSAGES.length - created} already present)`,
  );
}
