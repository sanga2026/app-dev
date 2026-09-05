import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Eighteenth batch — bank-admin identity lookup + welcome-email resend
 * (BanksService.getPrimaryAdmin()/resendPrimaryAdminWelcome()). Same
 * idempotent seed pattern as batches 1-17.
 */
const MESSAGES: {
  code: string;
  category: string;
  texts: Record<string, string>;
  description?: string;
}[] = [
  { code: 'BANKS.NO_ADMIN_FOUND', category: 'BANKS',
    description: 'resendPrimaryAdminWelcome(): no BANK_ADMIN-role user exists for this bank at all (should be unreachable in practice — onboardTenant() always creates one — but guarded defensively).',
    texts: { en: 'No Bank Admin account exists for this bank.', kn: 'ಈ ಬ್ಯಾಂಕಿಗೆ ಯಾವುದೇ ಬ್ಯಾಂಕ್ ನಿರ್ವಾಹಕ ಖಾತೆ ಅಸ್ತಿತ್ವದಲ್ಲಿಲ್ಲ.' } },
  { code: 'BANKS.ADMIN_WELCOME_RESENT', category: 'BANKS',
    description: 'resendPrimaryAdminWelcome() success confirmation, names the admin\'s email/username for the platform caller\'s own record.',
    texts: { en: 'Welcome email resent to {identifier}.', kn: '{identifier} ಗೆ ಸ್ವಾಗತ ಇಮೇಲ್ ಮರುಕಳುಹಿಸಲಾಗಿದೆ.' } },
];

export async function seedSystemMessagesBatch18() {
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
    `✅ System messages batch 18 seeded (${created} new, ${MESSAGES.length - created} already present)`,
  );
}
