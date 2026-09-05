import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Nineteenth batch — Bank Admin / Branch Manager "contact & onboarding
 * links" feature: reset-password companion to batch18's resend-welcome
 * (BanksService.resetPrimaryAdminPassword()), plus the full branch-manager
 * equivalent set (BranchesService.getPrimaryManager()/
 * resendPrimaryManagerWelcome()/resetPrimaryManagerPassword()). Same
 * idempotent seed pattern as batches 1-18.
 */
const MESSAGES: {
  code: string;
  category: string;
  texts: Record<string, string>;
  description?: string;
}[] = [
  { code: 'BANKS.ADMIN_PASSWORD_RESET_EMAILED', category: 'BANKS',
    description: 'resetPrimaryAdminPassword() success — a new temporary password was emailed to the admin.',
    texts: { en: 'A new temporary password was emailed to {sentTo}.', kn: '{sentTo} ಗೆ ಹೊಸ ತಾತ್ಕಾಲಿಕ ಪಾಸ್‌ವರ್ಡ್ ಇಮೇಲ್ ಮಾಡಲಾಗಿದೆ.' } },
  { code: 'BANKS.ADMIN_PASSWORD_RESET_UNCONFIRMED', category: 'BANKS',
    description: 'resetPrimaryAdminPassword() succeeded but mail delivery could not be confirmed.',
    texts: { en: 'Password reset, but email delivery could not be confirmed — see System Logs.', kn: 'ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸಲಾಗಿದೆ, ಆದರೆ ಇಮೇಲ್ ವಿತರಣೆಯನ್ನು ದೃಢೀಕರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ — ಸಿಸ್ಟಮ್ ಲಾಗ್‌ಗಳನ್ನು ನೋಡಿ.' } },
  { code: 'BRANCHES.NO_MANAGER_FOUND', category: 'BRANCHES',
    description: 'getPrimaryManager()/resendPrimaryManagerWelcome()/resetPrimaryManagerPassword(): no BRANCH_MANAGER-role user exists for this branch.',
    texts: { en: 'No Branch Manager account exists for this branch.', kn: 'ಈ ಶಾಖೆಗೆ ಯಾವುದೇ ಶಾಖಾ ವ್ಯವಸ್ಥಾಪಕ ಖಾತೆ ಅಸ್ತಿತ್ವದಲ್ಲಿಲ್ಲ.' } },
  { code: 'BRANCHES.MANAGER_WELCOME_RESENT', category: 'BRANCHES',
    description: 'resendPrimaryManagerWelcome() success confirmation, names the manager\'s email/username.',
    texts: { en: 'Welcome email resent to {identifier}.', kn: '{identifier} ಗೆ ಸ್ವಾಗತ ಇಮೇಲ್ ಮರುಕಳುಹಿಸಲಾಗಿದೆ.' } },
  { code: 'BRANCHES.MANAGER_PASSWORD_RESET_EMAILED', category: 'BRANCHES',
    description: 'resetPrimaryManagerPassword() success — a new temporary password was emailed to the manager.',
    texts: { en: 'A new temporary password was emailed to {sentTo}.', kn: '{sentTo} ಗೆ ಹೊಸ ತಾತ್ಕಾಲಿಕ ಪಾಸ್‌ವರ್ಡ್ ಇಮೇಲ್ ಮಾಡಲಾಗಿದೆ.' } },
  { code: 'BRANCHES.MANAGER_PASSWORD_RESET_UNCONFIRMED', category: 'BRANCHES',
    description: 'resetPrimaryManagerPassword() succeeded but mail delivery could not be confirmed.',
    texts: { en: 'Password reset, but email delivery could not be confirmed — see System Logs.', kn: 'ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸಲಾಗಿದೆ, ಆದರೆ ಇಮೇಲ್ ವಿತರಣೆಯನ್ನು ದೃಢೀಕರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ — ಸಿಸ್ಟಮ್ ಲಾಗ್‌ಗಳನ್ನು ನೋಡಿ.' } },
];

export async function seedSystemMessagesBatch19() {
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
    `✅ System messages batch 19 seeded (${created} new, ${MESSAGES.length - created} already present)`,
  );
}
