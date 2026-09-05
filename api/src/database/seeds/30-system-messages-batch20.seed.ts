import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Twentieth batch — Settle Loan's "allow rounding the settlement amount,
 * with a mandatory audited reason" feature (MakerCheckerService.settleLoan()).
 * Same idempotent seed pattern as batches 1-19.
 */
const MESSAGES: {
  code: string;
  category: string;
  texts: Record<string, string>;
  description?: string;
}[] = [
  { code: 'LOANS.SETTLEMENT_REASON_REQUIRED', category: 'LOANS',
    description: 'settleLoan(): the entered amount is more than the calculated figure for this mode and no reason was supplied. Never triggered for a lower amount — that is an ordinary partial payment.',
    texts: { en: 'Enter a reason for settling at more than the calculated figure — this is recorded so the difference can be explained later.', kn: 'ಲೆಕ್ಕಾಚಾರ ಮಾಡಿದ ಮೊತ್ತಕ್ಕಿಂತ ಹೆಚ್ಚಿನ ಮೊತ್ತದಲ್ಲಿ ಇತ್ಯರ್ಥಗೊಳಿಸಲು ಕಾರಣವನ್ನು ನಮೂದಿಸಿ — ವ್ಯತ್ಯಾಸವನ್ನು ನಂತರ ವಿವರಿಸಲು ಸಾಧ್ಯವಾಗುವಂತೆ ಇದನ್ನು ದಾಖಲಿಸಲಾಗುತ್ತದೆ.' } },
  { code: 'LOANS.SETTLEMENT_AMOUNT_BELOW_PAYOFF', category: 'LOANS',
    description: 'settleLoan() FULL mode: an explicitly entered amount was less than the actual payoff figure.',
    texts: { en: 'A full settlement must be at least the payoff figure of ₹{payoff}. To pay less than that, use a partial repayment, or Interest Only / Principal Only instead.', kn: 'ಸಂಪೂರ್ಣ ಇತ್ಯರ್ಥವು ಕನಿಷ್ಠ ₹{payoff} ಪಾವತಿ ಮೊತ್ತವಾಗಿರಬೇಕು. ಅದಕ್ಕಿಂತ ಕಡಿಮೆ ಪಾವತಿಸಲು, ಭಾಗಶಃ ಮರುಪಾವತಿ ಅಥವಾ ಬಡ್ಡಿ ಮಾತ್ರ / ಅಸಲು ಮಾತ್ರ ಬಳಸಿ.' } },
];

export async function seedSystemMessagesBatch20() {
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
    `✅ System messages batch 20 seeded (${created} new, ${MESSAGES.length - created} already present)`,
  );
}
