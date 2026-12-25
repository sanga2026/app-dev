import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Voucher / ledger adjustment approver flags on users (like isLoanApprover).
 *
 * 1. Fills a user's flag only while it is still NULL (never decided), from
 *    their role: a role that allows approving vouchers / adjustments makes the
 *    user eligible, so the lists people can pick from stay as they were. Once
 *    an admin sets the flag on the user page it is never touched again.
 * 2. Messages for the new refusal, and the adjustment one reworded.
 */
const T = (en: string, kn: string, hi: string) => ({ en, kn, hi });
const MESSAGES = [
  { code: 'VOUCHER_APPROVERS.NOT_FLAGGED', category: 'LEDGER', texts: T(
    'Turn on "Voucher approver" on {firstName} {lastName}\'s user page first.',
    'ಮೊದಲು {firstName} {lastName} ಅವರ ಬಳಕೆದಾರ ಪುಟದಲ್ಲಿ "ವೋಚರ್ ಅನುಮೋದಕರು" ಆನ್ ಮಾಡಿ.',
    'पहले {firstName} {lastName} के उपयोगकर्ता पेज पर "वाउचर अनुमोदक" चालू करें।') },
];
const REWORDED = [
  { code: 'LEDGER.ADJUSTMENT_APPROVER_NOT_ELIGIBLE', texts: T(
    'That person cannot be named: they must be active, at this branch or the bank, have "Ledger adjustment approver" turned on, and their role must allow approving adjustments.',
    'ಆ ವ್ಯಕ್ತಿಯನ್ನು ಹೆಸರಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ: ಅವರು ಸಕ್ರಿಯರಾಗಿರಬೇಕು, ಈ ಶಾಖೆ ಅಥವಾ ಬ್ಯಾಂಕಿನಲ್ಲಿರಬೇಕು, "ಲೆಡ್ಜರ್ ಹೊಂದಾಣಿಕೆ ಅನುಮೋದಕರು" ಆನ್ ಆಗಿರಬೇಕು ಮತ್ತು ಅವರ ಪಾತ್ರ ಹೊಂದಾಣಿಕೆ ಅನುಮೋದನೆಗೆ ಅನುಮತಿಸಬೇಕು.',
    'उस व्यक्ति को नामित नहीं किया जा सकता: वह सक्रिय हो, इस शाखा या बैंक में हो, "लेजर समायोजन अनुमोदक" चालू हो, और उसकी भूमिका समायोजन अनुमोदन की अनुमति दे।') },
];

export async function seedApproverFlags() {
  const q = (sql: string) => AppDataSource.query(sql);
  const fill = async (column: string, action: string) => {
    const rows = await q(`
      UPDATE users u SET "${column}" = COALESCE((r.permissions->'general-ledger'->>'${action}')::boolean, false)
      FROM roles r
      WHERE r.id = u."roleId" AND u."${column}" IS NULL
      RETURNING u.id, u."${column}" AS on`);
    const list = Array.isArray(rows?.[0]) ? rows[0] : rows;
    const on = (list ?? []).filter((x: any) => x.on).length;
    await q(`UPDATE users SET "${column}" = false WHERE "${column}" IS NULL`);
    return { filled: (list ?? []).length, on };
  };
  const v = await fill('isVoucherApprover', 'approveVoucher');
  const a = await fill('isAdjustmentApprover', 'approveAdjustment');
  // Pigmy collector: on for staff already named as an agent on a pigmy
  // account, off for everyone else. Only fills users never decided (NULL).
  const pc = await q(`
    UPDATE users u SET "isPigmyCollector" = EXISTS (
      SELECT 1 FROM accounts a WHERE a."agentUserId" = u.id AND a.deleted_at IS NULL)
    WHERE u."isPigmyCollector" IS NULL
    RETURNING u."isPigmyCollector" AS on`);
  const pcList = Array.isArray(pc?.[0]) ? pc[0] : pc;
  console.log(`   Pigmy collector flag: ${(pcList ?? []).length} filled (${(pcList ?? []).filter((x: any) => x.on).length} on).`);
  console.log(`   Approver flags: voucher ${v.filled} filled (${v.on} on), adjustment ${a.filled} filled (${a.on} on).`);

  const repo = AppDataSource.getRepository(SystemMessageEntity);
  let created = 0;
  for (const m of MESSAGES) {
    if (await repo.findOne({ where: { code: m.code } })) continue;
    const row = await repo.createQueryBuilder('m').select('MAX(m.messageNumber)', 'max')
      .where('m.category = :category', { category: m.category }).getRawOne<{ max: number | null }>();
    await repo.save(repo.create({ ...m, messageNumber: (row?.max ?? 0) + 1, isSystem: false }));
    created++;
  }
  for (const m of REWORDED) {
    const row = await repo.findOne({ where: { code: m.code } });
    if (row && JSON.stringify(row.texts) !== JSON.stringify(m.texts)) { row.texts = m.texts as any; await repo.save(row); }
  }
  console.log(`✅ Approver flag messages (${created} new)`);
}
