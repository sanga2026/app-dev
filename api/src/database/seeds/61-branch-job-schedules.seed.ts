import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Scheduled jobs run per branch (2026-12-23). Every branch gets its own
 * interest-crediting and deposit-renewal schedule: the bank's old schedule if
 * it had one (same time, frequency, switches and paused state), otherwise
 * the defaults (interest daily 01:00, renewal daily 02:00). Safe to run
 * again: a branch that already has a schedule is left alone.
 */
const MESSAGES = [
  { code: 'SYSTEM_JOBS.BRANCH_ONLY', category: 'SYSTEM_JOBS',
    texts: {
      en: "Only this branch's own staff can change or run its jobs. Head office can view them.",
      kn: 'ಈ ಶಾಖೆಯ ಸಿಬ್ಬಂದಿ ಮಾತ್ರ ಅದರ ಕೆಲಸಗಳನ್ನು ಬದಲಾಯಿಸಬಹುದು ಅಥವಾ ನಡೆಸಬಹುದು. ಮುಖ್ಯ ಕಚೇರಿ ಅವುಗಳನ್ನು ನೋಡಬಹುದು.',
      hi: 'इस शाखा के अपने कर्मचारी ही इसके काम बदल या चला सकते हैं। मुख्य कार्यालय उन्हें देख सकता है।',
    } },
];

export async function seedBranchJobSchedules() {
  const interest = await AppDataSource.query(`
    INSERT INTO branch_interest_schedules ("branchId", "bankId", hour, minute, "isPaused", frequency, "includeDeposits", "includeLoans", "notifyOnCredit")
    SELECT b.id, b."bankId", COALESCE(s.hour, 1), COALESCE(s.minute, 0), COALESCE(s."isPaused", false),
           COALESCE(s.frequency, 'DAILY'), COALESCE(s."includeDeposits", true), COALESCE(s."includeLoans", true), COALESCE(s."notifyOnCredit", false)
      FROM branches b
      LEFT JOIN bank_interest_schedules s ON s."bankId" = b."bankId"
     WHERE b.deleted_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM branch_interest_schedules x WHERE x."branchId" = b.id)
    RETURNING "branchId"`);
  const renewal = await AppDataSource.query(`
    INSERT INTO branch_deposit_renewal_schedules ("branchId", "bankId", hour, minute, "isPaused", frequency, "notifyOnRenewal")
    SELECT b.id, b."bankId", COALESCE(s.hour, 2), COALESCE(s.minute, 0), COALESCE(s."isPaused", false),
           COALESCE(s.frequency, 'DAILY'), COALESCE(s."notifyOnRenewal", true)
      FROM branches b
      LEFT JOIN bank_deposit_renewal_schedules s ON s."bankId" = b."bankId"
     WHERE b.deleted_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM branch_deposit_renewal_schedules x WHERE x."branchId" = b.id)
    RETURNING "branchId"`);

  const repo = AppDataSource.getRepository(SystemMessageEntity);
  let created = 0;
  for (const m of MESSAGES) {
    if (await repo.findOne({ where: { code: m.code } })) continue;
    const row = await repo.createQueryBuilder('m').select('MAX(m.messageNumber)', 'max')
      .where('m.category = :category', { category: m.category }).getRawOne<{ max: number | null }>();
    await repo.save(repo.create({ ...m, messageNumber: (row?.max ?? 0) + 1, isSystem: false }));
    created++;
  }
  console.log(`✅ Branch job schedules: ${interest.length} interest + ${renewal.length} renewal set up, ${created} new message(s)`);
}
