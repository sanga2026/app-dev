import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Fourteenth batch — the self-service "set your password" invite-link
 * flow (UsersService.createUser()'s passwordless branch,
 * AuthService.doLogin()'s pending-account check, and
 * AuthService.setInitialPassword()). Same idempotent seed pattern as
 * batches 1-13.
 */
const MESSAGES: {
  code: string;
  category: string;
  texts: Record<string, string>;
  description?: string;
}[] = [
  { code: 'AUTH.INITIAL_PASSWORD_NOT_SET', category: 'AUTH',
    description: 'Login attempt against a pending-invite account whose real password is still an unknown random value — rejected before the lockout/bcrypt path (see doLogin()).',
    texts: { en: 'This account is still pending setup — check your email/SMS for the link to set your password.', kn: 'ಈ ಖಾತೆ ಇನ್ನೂ ಸೆಟಪ್ ಬಾಕಿ ಇದೆ — ನಿಮ್ಮ ಪಾಸ್‌ವರ್ಡ್ ಹೊಂದಿಸಲು ಲಿಂಕ್‌ಗಾಗಿ ನಿಮ್ಮ ಇಮೇಲ್/SMS ಪರಿಶೀಲಿಸಿ.' } },
  { code: 'AUTH.SETUP_LINK_INVALID', category: 'AUTH',
    description: 'POST /auth/set-initial-password with a token that does not match any stored hash, or one past its 72h expiry.',
    texts: { en: 'This link is invalid or has expired — ask your administrator to reset your password to get a new one.', kn: 'ಈ ಲಿಂಕ್ ಅಮಾನ್ಯವಾಗಿದೆ ಅಥವಾ ಅವಧಿ ಮುಗಿದಿದೆ — ಹೊಸದನ್ನು ಪಡೆಯಲು ನಿಮ್ಮ ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸಲು ನಿಮ್ಮ ನಿರ್ವಾಹಕರನ್ನು ಕೇಳಿ.' } },
  { code: 'USERS.NO_DELIVERY_CHANNEL', category: 'USERS',
    description: 'createUser() called with no password AND no email/phoneNumber — there would be no way to deliver a set-your-password link, so the account would be permanently unreachable.',
    texts: { en: 'Cannot create an account with no password and no email or phone number — there would be no way to deliver a set-your-password link.', kn: 'ಪಾಸ್‌ವರ್ಡ್ ಇಲ್ಲದೆ ಮತ್ತು ಇಮೇಲ್ ಅಥವಾ ಫೋನ್ ಸಂಖ್ಯೆ ಇಲ್ಲದೆ ಖಾತೆಯನ್ನು ರಚಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ — ಪಾಸ್‌ವರ್ಡ್ ಹೊಂದಿಸುವ ಲಿಂಕ್ ಅನ್ನು ತಲುಪಿಸಲು ಯಾವುದೇ ಮಾರ್ಗವಿರುವುದಿಲ್ಲ.' } },
];

export async function seedSystemMessagesBatch14() {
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
    `✅ System messages batch 14 seeded (${created} new, ${MESSAGES.length - created} already present)`,
  );
}
