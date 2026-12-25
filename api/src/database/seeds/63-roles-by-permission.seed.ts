import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

const T = (en: string, kn: string, hi: string) => ({ en, kn, hi });

/** Messages for the 25 Dec 2026 round: everything by permission, nothing by role name. */
const MESSAGES = [
  { code: 'USERS.OUT_OF_REACH_BANK', category: 'USERS', texts: T(
    'You can change only users of your own bank.',
    'ನೀವು ನಿಮ್ಮ ಬ್ಯಾಂಕಿನ ಬಳಕೆದಾರರನ್ನು ಮಾತ್ರ ಬದಲಾಯಿಸಬಹುದು.',
    'आप केवल अपने बैंक के उपयोगकर्ताओं को बदल सकते हैं।') },
  { code: 'USERS.BRANCH_MANAGE_ONLY', category: 'USERS', texts: T(
    "You can change only users of your own branch. Head office and other branches' users can only be viewed.",
    'ನೀವು ನಿಮ್ಮ ಶಾಖೆಯ ಬಳಕೆದಾರರನ್ನು ಮಾತ್ರ ಬದಲಾಯಿಸಬಹುದು. ಮುಖ್ಯ ಕಚೇರಿ ಮತ್ತು ಇತರ ಶಾಖೆಗಳ ಬಳಕೆದಾರರನ್ನು ನೋಡಲು ಮಾತ್ರ ಸಾಧ್ಯ.',
    'आप केवल अपनी शाखा के उपयोगकर्ताओं को बदल सकते हैं। मुख्य कार्यालय और अन्य शाखाओं के उपयोगकर्ता केवल देखे जा सकते हैं।') },
  { code: 'USERS.CANNOT_ASSIGN_PLATFORM_ROLE', category: 'USERS', texts: T(
    'Only the platform can give a platform role.',
    'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಮಾತ್ರ ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಪಾತ್ರವನ್ನು ನೀಡಬಹುದು.',
    'केवल प्लेटफ़ॉर्म ही प्लेटफ़ॉर्म भूमिका दे सकता है।') },
  { code: 'USERS.ROLE_WIDER_THAN_YOURS', category: 'USERS', texts: T(
    "The role '{role}' allows things your role does not ({list}). Ask head office to give it.",
    "'{role}' ಪಾತ್ರ ನಿಮ್ಮ ಪಾತ್ರಕ್ಕೆ ಇಲ್ಲದ ಅನುಮತಿಗಳನ್ನು ನೀಡುತ್ತದೆ ({list}). ಇದನ್ನು ನೀಡಲು ಮುಖ್ಯ ಕಚೇರಿಯನ್ನು ಕೇಳಿ.",
    "'{role}' भूमिका ऐसी अनुमतियाँ देती है जो आपकी भूमिका में नहीं हैं ({list})। इसे देने के लिए मुख्य कार्यालय से कहें।") },
  { code: 'USERS.TARGET_WIDER_THAN_YOURS', category: 'USERS', texts: T(
    "{name}'s role allows things yours does not ({list}). Ask head office.",
    '{name} ಅವರ ಪಾತ್ರ ನಿಮ್ಮದಕ್ಕೆ ಇಲ್ಲದ ಅನುಮತಿಗಳನ್ನು ನೀಡುತ್ತದೆ ({list}). ಮುಖ್ಯ ಕಚೇರಿಯನ್ನು ಕೇಳಿ.',
    '{name} की भूमिका में ऐसी अनुमतियाँ हैं जो आपकी में नहीं ({list})। मुख्य कार्यालय से कहें।') },
  { code: 'USERS.DUTY_NEEDS.LOAN_APPROVER', category: 'USERS', texts: T(
    "The role '{role}' cannot approve loans. Switch on Loans → Approve in the role first, or untick Loan approver.",
    "'{role}' ಪಾತ್ರ ಸಾಲಗಳನ್ನು ಅನುಮೋದಿಸಲು ಆಗುವುದಿಲ್ಲ. ಮೊದಲು ಪಾತ್ರದಲ್ಲಿ ಸಾಲಗಳು → ಅನುಮೋದಿಸು ಆನ್ ಮಾಡಿ, ಅಥವಾ ಸಾಲ ಅನುಮೋದಕ ಗುರುತು ತೆಗೆಯಿರಿ.",
    "'{role}' भूमिका ऋण स्वीकृत नहीं कर सकती। पहले भूमिका में ऋण → स्वीकृत करें चालू करें, या ऋण स्वीकृतकर्ता का निशान हटाएँ।") },
  { code: 'USERS.DUTY_NEEDS.KYC_APPROVER', category: 'USERS', texts: T(
    "The role '{role}' cannot approve KYC. Switch on Customers → Approve in the role first, or untick KYC approver.",
    "'{role}' ಪಾತ್ರ KYC ಅನುಮೋದಿಸಲು ಆಗುವುದಿಲ್ಲ. ಮೊದಲು ಪಾತ್ರದಲ್ಲಿ ಗ್ರಾಹಕರು → ಅನುಮೋದಿಸು ಆನ್ ಮಾಡಿ, ಅಥವಾ KYC ಅನುಮೋದಕ ಗುರುತು ತೆಗೆಯಿರಿ.",
    "'{role}' भूमिका KYC स्वीकृत नहीं कर सकती। पहले भूमिका में ग्राहक → स्वीकृत करें चालू करें, या KYC स्वीकृतकर्ता का निशान हटाएँ।") },
  { code: 'USERS.DUTY_NEEDS.VOUCHER_APPROVER', category: 'USERS', texts: T(
    "The role '{role}' cannot approve vouchers. Switch on Ledger → Approve vouchers in the role first, or untick Voucher approver.",
    "'{role}' ಪಾತ್ರ ವೋಚರ್\u200cಗಳನ್ನು ಅನುಮೋದಿಸಲು ಆಗುವುದಿಲ್ಲ. ಮೊದಲು ಪಾತ್ರದಲ್ಲಿ ಲೆಡ್ಜರ್ → ವೋಚರ್ ಅನುಮೋದನೆ ಆನ್ ಮಾಡಿ, ಅಥವಾ ವೋಚರ್ ಅನುಮೋದಕ ಗುರುತು ತೆಗೆಯಿರಿ.",
    "'{role}' भूमिका वाउचर स्वीकृत नहीं कर सकती। पहले भूमिका में लेजर → वाउचर स्वीकृत करें चालू करें, या वाउचर स्वीकृतकर्ता का निशान हटाएँ।") },
  { code: 'USERS.DUTY_NEEDS.ADJUSTMENT_APPROVER', category: 'USERS', texts: T(
    "The role '{role}' cannot approve ledger adjustments. Switch on Ledger → Approve adjustments in the role first, or untick Adjustment approver.",
    "'{role}' ಪಾತ್ರ ಲೆಡ್ಜರ್ ಹೊಂದಾಣಿಕೆಗಳನ್ನು ಅನುಮೋದಿಸಲು ಆಗುವುದಿಲ್ಲ. ಮೊದಲು ಪಾತ್ರದಲ್ಲಿ ಲೆಡ್ಜರ್ → ಹೊಂದಾಣಿಕೆ ಅನುಮೋದನೆ ಆನ್ ಮಾಡಿ, ಅಥವಾ ಹೊಂದಾಣಿಕೆ ಅನುಮೋದಕ ಗುರುತು ತೆಗೆಯಿರಿ.",
    "'{role}' भूमिका लेजर समायोजन स्वीकृत नहीं कर सकती। पहले भूमिका में लेजर → समायोजन स्वीकृत करें चालू करें, या समायोजन स्वीकृतकर्ता का निशान हटाएँ।") },
  { code: 'USERS.DUTY_NEEDS.PIGMY_COLLECTOR', category: 'USERS', texts: T(
    "The role '{role}' cannot record deposits, so it cannot collect Pigmy. Switch on Accounts & Cash → Create in the role first, or untick Pigmy collector.",
    "'{role}' ಪಾತ್ರ ಠೇವಣಿ ದಾಖಲಿಸಲು ಆಗುವುದಿಲ್ಲ, ಆದ್ದರಿಂದ ಪಿಗ್ಮಿ ಸಂಗ್ರಹಿಸಲು ಆಗುವುದಿಲ್ಲ. ಮೊದಲು ಪಾತ್ರದಲ್ಲಿ ಖಾತೆಗಳು ಮತ್ತು ನಗದು → ರಚಿಸು ಆನ್ ಮಾಡಿ, ಅಥವಾ ಪಿಗ್ಮಿ ಸಂಗ್ರಹಕಾರ ಗುರುತು ತೆಗೆಯಿರಿ.",
    "'{role}' भूमिका जमा दर्ज नहीं कर सकती, इसलिए पिग्मी संग्रह नहीं कर सकती। पहले भूमिका में खाते और नकद → बनाएँ चालू करें, या पिग्मी संग्राहक का निशान हटाएँ।") },
  { code: 'GL_CATALOGUE.PLATFORM_ONLY', category: 'GL_CATALOGUE', texts: T(
    'Only the platform can change the shared chart of accounts.',
    'ಹಂಚಿಕೊಂಡ ಲೆಕ್ಕಪಟ್ಟಿಯನ್ನು ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಮಾತ್ರ ಬದಲಾಯಿಸಬಹುದು.',
    'साझा खाता-सूची को केवल प्लेटफ़ॉर्म ही बदल सकता है।') },
  { code: 'USERS.SENIOR_LEVEL', category: 'USERS', texts: T(
    '{name} is at a more senior level than you, so you cannot change this user.',
    '{name} ನಿಮಗಿಂತ ಹಿರಿಯ ಹಂತದಲ್ಲಿದ್ದಾರೆ, ಆದ್ದರಿಂದ ಈ ಬಳಕೆದಾರರನ್ನು ನೀವು ಬದಲಾಯಿಸಲು ಆಗುವುದಿಲ್ಲ.',
    '{name} आपसे ऊँचे स्तर पर हैं, इसलिए आप इस उपयोगकर्ता को नहीं बदल सकते।') },
  { code: 'USERS.PEER_NOT_COVERED', category: 'USERS', texts: T(
    '{name} is at your level and their role allows things yours does not ({list}). Ask someone more senior.',
    '{name} ನಿಮ್ಮದೇ ಹಂತದಲ್ಲಿದ್ದಾರೆ ಮತ್ತು ಅವರ ಪಾತ್ರಕ್ಕೆ ನಿಮ್ಮ ಪಾತ್ರಕ್ಕೆ ಇಲ್ಲದ ಅನುಮತಿಗಳಿವೆ ({list}). ಹಿರಿಯರನ್ನು ಕೇಳಿ.',
    '{name} आपके ही स्तर पर हैं और उनकी भूमिका में ऐसी अनुमतियाँ हैं जो आपकी भूमिका में नहीं हैं ({list})। किसी वरिष्ठ से कहें।') },
  { code: 'USERS.ROLE_SENIOR_LEVEL', category: 'USERS', texts: T(
    "The role '{role}' would put this user at a more senior level than you, so you cannot give it.",
    "'{role}' ಪಾತ್ರವು ಈ ಬಳಕೆದಾರರನ್ನು ನಿಮಗಿಂತ ಹಿರಿಯ ಹಂತಕ್ಕೆ ಏರಿಸುತ್ತದೆ, ಆದ್ದರಿಂದ ನೀವು ಅದನ್ನು ನೀಡಲು ಆಗುವುದಿಲ್ಲ.",
    "'{role}' भूमिका इस उपयोगकर्ता को आपसे ऊँचे स्तर पर रख देगी, इसलिए आप इसे नहीं दे सकते।") },
  { code: 'USERS.ROLE_NOT_COVERED', category: 'USERS', texts: T(
    "The role '{role}' allows things your role does not ({list}). At your own level you can give only roles within your permissions.",
    "'{role}' ಪಾತ್ರಕ್ಕೆ ನಿಮ್ಮ ಪಾತ್ರಕ್ಕೆ ಇಲ್ಲದ ಅನುಮತಿಗಳಿವೆ ({list}). ನಿಮ್ಮದೇ ಹಂತದಲ್ಲಿ ನಿಮ್ಮ ಅನುಮತಿಗಳೊಳಗಿನ ಪಾತ್ರಗಳನ್ನು ಮಾತ್ರ ನೀಡಬಹುದು.",
    "'{role}' भूमिका में ऐसी अनुमतियाँ हैं जो आपकी भूमिका में नहीं हैं ({list})। अपने ही स्तर पर आप केवल अपनी अनुमतियों के भीतर की भूमिकाएँ दे सकते हैं।") },
  { code: 'USERS.AUDITOR_NEEDS_BRANCH', category: 'USERS', texts: T(
    'Users with this role must belong to a branch. Choose a branch.',
    'ಈ ಪಾತ್ರದ ಬಳಕೆದಾರರು ಒಂದು ಶಾಖೆಗೆ ಸೇರಿರಬೇಕು. ಶಾಖೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ.',
    'इस भूमिका के उपयोगकर्ता किसी शाखा के होने चाहिए। शाखा चुनें।') },
  { code: 'USERS.AUDITOR_NEEDS_BRANCH_ASSIGN_FIRST', category: 'USERS', texts: T(
    'Users with this role must belong to a branch. Give this user a branch first, then change the role.',
    'ಈ ಪಾತ್ರದ ಬಳಕೆದಾರರು ಒಂದು ಶಾಖೆಗೆ ಸೇರಿರಬೇಕು. ಮೊದಲು ಈ ಬಳಕೆದಾರರಿಗೆ ಶಾಖೆ ನೀಡಿ, ನಂತರ ಪಾತ್ರ ಬದಲಾಯಿಸಿ.',
    'इस भूमिका के उपयोगकर्ता किसी शाखा के होने चाहिए। पहले इस उपयोगकर्ता को शाखा दें, फिर भूमिका बदलें।') },
  { code: 'ROLES.IN_USE', category: 'ROLES', texts: T(
    "'{role}' is given to {count} user(s). Give them another role first, then delete it.",
    "'{role}' ಪಾತ್ರವನ್ನು {count} ಬಳಕೆದಾರರಿಗೆ ನೀಡಲಾಗಿದೆ. ಮೊದಲು ಅವರಿಗೆ ಬೇರೆ ಪಾತ್ರ ನೀಡಿ, ನಂತರ ಅಳಿಸಿ.",
    "'{role}' भूमिका {count} उपयोगकर्ताओं को दी गई है। पहले उन्हें दूसरी भूमिका दें, फिर इसे हटाएँ।") },
  { code: 'ROLES.COPIED', category: 'ROLES', texts: T(
    "Copied as '{role}'. Change its name and permissions, then give it to users.",
    "'{role}' ಎಂದು ನಕಲಿಸಲಾಗಿದೆ. ಅದರ ಹೆಸರು ಮತ್ತು ಅನುಮತಿಗಳನ್ನು ಬದಲಾಯಿಸಿ, ನಂತರ ಬಳಕೆದಾರರಿಗೆ ನೀಡಿ.",
    "'{role}' नाम से कॉपी किया गया। इसका नाम और अनुमतियाँ बदलें, फिर उपयोगकर्ताओं को दें।") },
];

/**
 * Roles by permission (2026-12-25). New permission switches were added —
 * billing (see / pay / change plan), dashboard (money figures, follow-ups),
 * chat (platform help desk / platform contact) and the Branch profile menu
 * item. The standard roles get them from 05-system-roles; this fills them
 * in on every OTHER role (banks' own roles, copies) so nobody gains or
 * loses anything they could do yesterday. Only keys a role does not have
 * yet are filled, so it is safe to run again and never undoes an admin's
 * own choice.
 */
export async function seedRolesByPermission() {
  const roles: { id: string; permissions: any; headOffice: boolean }[] = await AppDataSource.query(`
    SELECT r.id, r.permissions,
           EXISTS (SELECT 1 FROM users u WHERE u."roleId" = r.id AND u."bankId" IS NOT NULL
                     AND u."branchId" IS NULL AND u.deleted_at IS NULL) AS "headOffice"
      FROM roles r
     WHERE r.deleted_at IS NULL AND NOT (r."isSystemRole" = true AND r."bankId" IS NULL)`);
  let changed = 0;
  for (const r of roles) {
    const p = r.permissions ?? {};
    const on = (res: string, act: string) => p?.[res]?.[act] === true;
    const approver = on('loans', 'approve') || on('customers', 'approve');
    const manager = p?.hierarchy?.managerTier === true;
    let dirty = false;
    const fill = (res: string, act: string, value: boolean) => {
      p[res] = p[res] ?? {};
      if (!(act in p[res])) { p[res][act] = value; dirty = true; }
    };
    // Dashboard: head office always saw the figures; at a branch only approvers did.
    if (on('dashboard', 'read')) {
      fill('dashboard', 'finance', approver || r.headOffice);
      fill('dashboard', 'followUps', approver);
    }
    // Billing: head office and branch managers could see, pay and change it.
    const billing = r.headOffice || manager;
    fill('billing', 'read', billing);
    fill('billing', 'pay', billing);
    fill('billing', 'changePlan', billing);
    // Chat: platform staff could start chats with head office and branch managers.
    fill('chat', 'platformContact', r.headOffice || manager);
    fill('chat', 'helpDesk', false);
    // Branch profile got its own menu switch (it shared "branches" before).
    if (p.navigation && typeof p.navigation === 'object' && !('branch-profile' in p.navigation)) {
      p.navigation['branch-profile'] = on('branches', 'read');
      dirty = true;
    }
    if (dirty) {
      await AppDataSource.query(`UPDATE roles SET permissions = $2 WHERE id = $1`, [r.id, p]);
      changed++;
    }
  }
  console.log(`   Roles: ${changed} of ${roles.length} bank/custom roles got the new permission switches.`);

  const repo = AppDataSource.getRepository(SystemMessageEntity);
  for (const m of MESSAGES) {
    const old = await repo.findOne({ where: { code: m.code } });
    if (old) { await repo.update(old.id, { texts: m.texts } as any); continue; }
    const row = await repo.createQueryBuilder('m').select('MAX(m.messageNumber)', 'max')
      .where('m.category = :category', { category: m.category }).getRawOne<{ max: number | null }>();
    await repo.save(repo.create({ ...m, messageNumber: (row?.max ?? 0) + 1, isSystem: false }));
  }
}
