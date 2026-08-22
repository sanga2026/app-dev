import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Twelfth batch — the auth/permission hot path: permissions.guard.ts,
 * jwt.strategy.ts, jwt-auth.guard.ts, jwt-refresh.strategy.ts,
 * session.service.ts, tenant-scope.util.ts. Same idempotent seed pattern as
 * batches 1-11. AUTH.ACCOUNT_DEACTIVATED, AUTH.SESSION_EXPIRED_POLICY, and
 * AUTH.SESSION_EXPIRED already exist from earlier batches (reused here with
 * slightly different call sites/fallback text) and are not repeated.
 */
const MESSAGES: {
  code: string;
  category: string;
  texts: Record<string, string>;
  description?: string;
}[] = [
  { code: 'AUTH.REQUIRED_FOR_PERMISSIONS', category: 'AUTH',
    texts: { en: 'Authentication required to verify permissions.', kn: 'ಅನುಮತಿಗಳನ್ನು ಪರಿಶೀಲಿಸಲು ದೃಢೀಕರಣ ಅಗತ್ಯವಿದೆ.' } },
  { code: 'AUTH.MALFORMED_TOKEN', category: 'AUTH',
    texts: { en: 'Malformed authentication token.', kn: 'ತಪ್ಪಾಗಿ ರೂಪುಗೊಂಡ ದೃಢೀಕರಣ ಟೋಕನ್.' } },
  { code: 'AUTH.SESSION_ENDED', category: 'AUTH',
    texts: { en: 'Your session has ended. Please log in again.', kn: 'ನಿಮ್ಮ ಸೆಶನ್ ಕೊನೆಗೊಂಡಿದೆ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಲಾಗಿನ್ ಮಾಡಿ.' } },
  { code: 'AUTH.SESSION_INVALID_USER_NOT_FOUND', category: 'AUTH',
    texts: { en: 'Your session is invalid. User account not found.', kn: 'ನಿಮ್ಮ ಸೆಶನ್ ಅಮಾನ್ಯವಾಗಿದೆ. ಬಳಕೆದಾರ ಖಾತೆ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'AUTH.INSTITUTION_SUSPENDED', category: 'AUTH',
    texts: { en: 'Your institution has been suspended. Please contact the platform administrator.', kn: 'ನಿಮ್ಮ ಸಂಸ್ಥೆಯನ್ನು ಅಮಾನತುಗೊಳಿಸಲಾಗಿದೆ. ದಯವಿಟ್ಟು ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ನಿರ್ವಾಹಕರನ್ನು ಸಂಪರ್ಕಿಸಿ.' } },
  { code: 'AUTH.PROFILE_INCOMPLETE_NO_ROLE', category: 'AUTH',
    texts: { en: 'Your account profile is incomplete (missing role).', kn: 'ನಿಮ್ಮ ಖಾತೆ ಪ್ರೊಫೈಲ್ ಅಪೂರ್ಣವಾಗಿದೆ (ಪಾತ್ರ ಕಾಣೆಯಾಗಿದೆ).' } },
  { code: 'AUTH.INVALID_SESSION', category: 'AUTH',
    texts: { en: 'Invalid session. Please log in again.', kn: 'ಅಮಾನ್ಯ ಸೆಶನ್. ದಯವಿಟ್ಟು ಮತ್ತೆ ಲಾಗಿನ್ ಮಾಡಿ.' } },
  { code: 'AUTH.NOT_AUTHORIZED_FOR_RESOURCE', category: 'AUTH',
    texts: { en: 'You are not authorized to access this resource.', kn: 'ಈ ಸಂಪನ್ಮೂಲವನ್ನು ಪ್ರವೇಶಿಸಲು ನಿಮಗೆ ಅಧಿಕಾರವಿಲ್ಲ.' } },
  { code: 'AUTH.PASSWORD_CHANGE_REQUIRED', category: 'AUTH',
    texts: { en: 'You must set a new password before continuing.', kn: 'ಮುಂದುವರಿಯುವ ಮೊದಲು ನೀವು ಹೊಸ ಪಾಸ್‌ವರ್ಡ್ ಹೊಂದಿಸಬೇಕು.' } },
  { code: 'AUTH.SESSION_NOT_FOUND', category: 'AUTH',
    texts: { en: 'Session not found.', kn: 'ಸೆಶನ್ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'AUTH.UNAUTHORIZED_SESSION_REVOKE', category: 'AUTH',
    texts: { en: 'You are not authorized to revoke this session.', kn: 'ಈ ಸೆಶನ್ ಅನ್ನು ರದ್ದುಗೊಳಿಸಲು ನಿಮಗೆ ಅಧಿಕಾರವಿಲ್ಲ.' } },
  { code: 'AUTH.REFRESH_TOKEN_MISSING', category: 'AUTH',
    texts: { en: 'Refresh token missing.', kn: 'ರಿಫ್ರೆಶ್ ಟೋಕನ್ ಕಾಣೆಯಾಗಿದೆ.' } },

  { code: 'PERMISSIONS.MISSING_PERMISSIONS_OBJECT', category: 'AUTH',
    texts: { en: 'Access Denied: Your account profile is missing assigned permissions.', kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: ನಿಮ್ಮ ಖಾತೆ ಪ್ರೊಫೈಲ್‌ಗೆ ನಿಯೋಜಿತ ಅನುಮತಿಗಳಿಲ್ಲ.' } },
  { code: 'PERMISSIONS.FEATURE_DISABLED', category: 'AUTH',
    texts: { en: 'This feature has been disabled for your institution by the platform.', kn: 'ಈ ವೈಶಿಷ್ಟ್ಯವನ್ನು ಪ್ಲಾಟ್‌ಫಾರ್ಮ್‌ನಿಂದ ನಿಮ್ಮ ಸಂಸ್ಥೆಗೆ ನಿಷ್ಕ್ರಿಯಗೊಳಿಸಲಾಗಿದೆ.' } },
  { code: 'PERMISSIONS.REQUIRES_SUPPORT_ACCESS_GRANT', category: 'AUTH',
    texts: { en: 'Access Denied: Tenant operational data requires an approved support-access grant.', kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: ಟೆನೆಂಟ್ ಕಾರ್ಯಾಚರಣೆಯ ಡೇಟಾಗೆ ಅನುಮೋದಿತ ಬೆಂಬಲ-ಪ್ರವೇಶ ಅನುದಾನದ ಅಗತ್ಯವಿದೆ.' } },
  { code: 'PERMISSIONS.SUPPORT_GRANT_READ_ONLY', category: 'AUTH',
    texts: { en: 'Access Denied: Your support-access grant for this bank is read-only.', kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: ಈ ಬ್ಯಾಂಕ್‌ಗೆ ನಿಮ್ಮ ಬೆಂಬಲ-ಪ್ರವೇಶ ಅನುದಾನ ಓದಲು-ಮಾತ್ರ ಆಗಿದೆ.' } },
  { code: 'PERMISSIONS.NO_MODULE_ACCESS', category: 'AUTH',
    texts: { en: "Access Violation: Your role does not grant access to the '{resource}' module.", kn: "ಪ್ರವೇಶ ಉಲ್ಲಂಘನೆ: ನಿಮ್ಮ ಪಾತ್ರ '{resource}' ಮಾಡ್ಯೂಲ್‌ಗೆ ಪ್ರವೇಶವನ್ನು ನೀಡುವುದಿಲ್ಲ." } },
  { code: 'PERMISSIONS.ACTION_NOT_PERMITTED', category: 'AUTH',
    texts: { en: "Operation Blocked: Your role cannot perform '{action}' on {resource}.", kn: "ಕಾರ್ಯಾಚರಣೆ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ: ನಿಮ್ಮ ಪಾತ್ರ {resource} ಮೇಲೆ '{action}' ಮಾಡಲಾಗುವುದಿಲ್ಲ." } },
  { code: 'PERMISSIONS.VIEW_DENIED', category: 'AUTH',
    texts: { en: 'Access Violation: You do not have permission to view {resource}.', kn: 'ಪ್ರವೇಶ ಉಲ್ಲಂಘನೆ: {resource} ಅನ್ನು ವೀಕ್ಷಿಸಲು ನಿಮಗೆ ಅನುಮತಿ ಇಲ್ಲ.' } },
  { code: 'PERMISSIONS.CREATE_DENIED', category: 'AUTH',
    texts: { en: 'Operation Blocked: Your role cannot create new {resource}.', kn: 'ಕಾರ್ಯಾಚರಣೆ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ: ನಿಮ್ಮ ಪಾತ್ರ ಹೊಸ {resource} ರಚಿಸಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'PERMISSIONS.UPDATE_DENIED', category: 'AUTH',
    texts: { en: 'Update Denied: Insufficient privileges to modify {resource}.', kn: 'ನವೀಕರಣ ನಿರಾಕರಿಸಲಾಗಿದೆ: {resource} ಮಾರ್ಪಡಿಸಲು ಸಾಕಷ್ಟು ಸವಲತ್ತುಗಳಿಲ್ಲ.' } },
  { code: 'PERMISSIONS.DELETE_DENIED', category: 'AUTH',
    texts: { en: 'Critical Violation: Your role is not authorized to delete {resource}.', kn: 'ನಿರ್ಣಾಯಕ ಉಲ್ಲಂಘನೆ: {resource} ಅಳಿಸಲು ನಿಮ್ಮ ಪಾತ್ರಕ್ಕೆ ಅಧಿಕಾರವಿಲ್ಲ.' } },
  { code: 'PERMISSIONS.APPROVE_DENIED', category: 'AUTH',
    texts: { en: 'Approval Blocked: Your role cannot approve {resource}.', kn: 'ಅನುಮೋದನೆ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ: ನಿಮ್ಮ ಪಾತ್ರ {resource} ಅನುಮೋದಿಸಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'PERMISSIONS.DISBURSE_DENIED', category: 'AUTH',
    texts: { en: 'Disbursement Blocked: Your role cannot disburse {resource}.', kn: 'ವಿತರಣೆ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ: ನಿಮ್ಮ ಪಾತ್ರ {resource} ವಿತರಿಸಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'PERMISSIONS.REJECT_DENIED', category: 'AUTH',
    texts: { en: 'Rejection Blocked: Your role cannot reject {resource}.', kn: 'ನಿರಾಕರಣೆ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ: ನಿಮ್ಮ ಪಾತ್ರ {resource} ನಿರಾಕರಿಸಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'PERMISSIONS.CHANGE_PASSWORD_DENIED', category: 'AUTH',
    texts: { en: 'Password Reset Blocked: Your role cannot change passwords for {resource}.', kn: 'ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಕೆ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ: ನಿಮ್ಮ ಪಾತ್ರ {resource} ಗಾಗಿ ಪಾಸ್‌ವರ್ಡ್‌ಗಳನ್ನು ಬದಲಾಯಿಸಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'PERMISSIONS.EXPORT_DENIED', category: 'AUTH',
    texts: { en: 'Export Blocked: Your role cannot export {resource}.', kn: 'ರಫ್ತು ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ: ನಿಮ್ಮ ಪಾತ್ರ {resource} ರಫ್ತು ಮಾಡಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'PERMISSIONS.GENERIC_DENIED', category: 'AUTH',
    texts: { en: "Permission denied for '{action}' on {resource}.", kn: "{resource} ಮೇಲೆ '{action}' ಗೆ ಅನುಮತಿ ನಿರಾಕರಿಸಲಾಗಿದೆ." } },
  { code: 'PERMISSIONS.CROSS_TENANT_ACCESS_DENIED', category: 'AUTH',
    texts: { en: 'Access Denied: You do not have permission to access {context}.', kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: {context} ಅನ್ನು ಪ್ರವೇಶಿಸಲು ನಿಮಗೆ ಅನುಮತಿ ಇಲ್ಲ.' } },
  { code: 'PERMISSIONS.BANK_OR_PLATFORM_STAFF_ONLY', category: 'AUTH',
    texts: { en: 'Access Denied: {context} is only available to bank-wide and platform-level staff.', kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: {context} ಬ್ಯಾಂಕ್-ವ್ಯಾಪಿ ಮತ್ತು ಪ್ಲಾಟ್‌ಫಾರ್ಮ್-ಮಟ್ಟದ ಸಿಬ್ಬಂದಿಗೆ ಮಾತ್ರ ಲಭ್ಯವಿದೆ.' } },
  { code: 'PERMISSIONS.BANK_SELECTION_REQUIRED_UNDER_GRANT', category: 'AUTH',
    texts: { en: 'Access Denied: A specific bank must be selected when operating under a support-access grant.', kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: ಬೆಂಬಲ-ಪ್ರವೇಶ ಅನುದಾನದ ಅಡಿಯಲ್ಲಿ ಕಾರ್ಯನಿರ್ವಹಿಸುವಾಗ ನಿರ್ದಿಷ್ಟ ಬ್ಯಾಂಕ್ ಅನ್ನು ಆಯ್ಕೆ ಮಾಡಬೇಕು.' } },
  { code: 'PERMISSIONS.GRANT_DOES_NOT_COVER_BANK', category: 'AUTH',
    texts: { en: 'Access Denied: No active support-access grant covers this bank.', kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: ಈ ಬ್ಯಾಂಕ್ ಅನ್ನು ಒಳಗೊಂಡ ಯಾವುದೇ ಸಕ್ರಿಯ ಬೆಂಬಲ-ಪ್ರವೇಶ ಅನುದಾನವಿಲ್ಲ.' } },
  { code: 'PERMISSIONS.BANK_RESOURCE_REQUIRES_GRANT', category: 'AUTH',
    texts: { en: "Access Denied: This bank's {resource} data requires an approved support-access grant.", kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: ಈ ಬ್ಯಾಂಕ್‌ನ {resource} ಡೇಟಾಗೆ ಅನುಮೋದಿತ ಬೆಂಬಲ-ಪ್ರವೇಶ ಅನುದಾನದ ಅಗತ್ಯವಿದೆ.' } },
];

export async function seedSystemMessagesBatch12() {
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
    `✅ System messages batch 12 seeded (${created} new, ${MESSAGES.length - created} already present)`,
  );
}
