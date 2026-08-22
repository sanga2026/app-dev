import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Ninth batch — global-settings, notifications, chat, dashboard, tickets,
 * bank-products, promotions, subscription-plans, billing (bank + branch
 * subscription services), account-products. Same idempotent seed pattern as
 * batches 1-8. Codes already seeded earlier (TICKETS.ONLY_PLATFORM_CAN_DELETE,
 * TICKETS.DELETED, ACCOUNT_PRODUCTS.DELETED) are deliberately not repeated.
 */
const MESSAGES: {
  code: string;
  category: string;
  texts: Record<string, string>;
  description?: string;
}[] = [
  { code: 'GLOBAL_SETTINGS.KEY_ALREADY_EXISTS', category: 'GLOBAL_SETTINGS',
    texts: { en: "Setting with key '{key}' already exists.", kn: "ಕೀ '{key}' ಹೊಂದಿರುವ ಸೆಟ್ಟಿಂಗ್ ಈಗಾಗಲೇ ಅಸ್ತಿತ್ವದಲ್ಲಿದೆ." } },
  { code: 'GLOBAL_SETTINGS.KEY_NOT_FOUND', category: 'GLOBAL_SETTINGS',
    texts: { en: "Setting with key '{key}' not found.", kn: "ಕೀ '{key}' ಹೊಂದಿರುವ ಸೆಟ್ಟಿಂಗ್ ಕಂಡುಬಂದಿಲ್ಲ." } },
  { code: 'GLOBAL_SETTINGS.BOOLEAN_VALUE_INVALID', category: 'GLOBAL_SETTINGS',
    texts: { en: 'Boolean type values must be exactly "true" or "false".', kn: 'ಬೂಲಿಯನ್ ಪ್ರಕಾರದ ಮೌಲ್ಯಗಳು ನಿಖರವಾಗಿ "true" ಅಥವಾ "false" ಆಗಿರಬೇಕು.' } },
  { code: 'GLOBAL_SETTINGS.NUMBER_VALUE_INVALID', category: 'GLOBAL_SETTINGS',
    texts: { en: 'Number type values must be numeric.', kn: 'ಸಂಖ್ಯೆ ಪ್ರಕಾರದ ಮೌಲ್ಯಗಳು ಸಂಖ್ಯಾತ್ಮಕವಾಗಿರಬೇಕು.' } },
  { code: 'GLOBAL_SETTINGS.JSON_VALUE_INVALID', category: 'GLOBAL_SETTINGS',
    texts: { en: 'Invalid JSON format provided: {error}', kn: 'ಅಮಾನ್ಯ JSON ಸ್ವರೂಪ ಒದಗಿಸಲಾಗಿದೆ: {error}' } },

  { code: 'NOTIFICATIONS.NOT_FOUND', category: 'NOTIFICATIONS',
    texts: { en: 'Notification not found.', kn: 'ಅಧಿಸೂಚನೆ ಕಂಡುಬಂದಿಲ್ಲ.' } },

  { code: 'CHAT.STAFF_ONLY', category: 'CHAT',
    texts: { en: 'Chat is only available to bank and branch staff accounts.', kn: 'ಚಾಟ್ ಬ್ಯಾಂಕ್ ಮತ್ತು ಶಾಖೆ ಸಿಬ್ಬಂದಿ ಖಾತೆಗಳಿಗೆ ಮಾತ್ರ ಲಭ್ಯವಿದೆ.' } },
  { code: 'CHAT.COLLEAGUE_NOT_FOUND', category: 'CHAT',
    texts: { en: 'That colleague could not be found.', kn: 'ಆ ಸಹೋದ್ಯೋಗಿ ಕಂಡುಬರಲಿಲ್ಲ.' } },
  { code: 'CHAT.CROSS_BANK_DENIED', category: 'CHAT',
    texts: { en: 'Access Denied: You can only chat with colleagues at your own bank.', kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: ನಿಮ್ಮ ಸ್ವಂತ ಬ್ಯಾಂಕ್‌ನ ಸಹೋದ್ಯೋಗಿಗಳೊಂದಿಗೆ ಮಾತ್ರ ನೀವು ಚಾಟ್ ಮಾಡಬಹುದು.' } },
  { code: 'CHAT.CANNOT_MESSAGE_SELF', category: 'CHAT',
    texts: { en: 'You cannot send a message to yourself.', kn: 'ನಿಮಗೆ ನೀವೇ ಸಂದೇಶ ಕಳುಹಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ.' } },
  { code: 'CHAT.MESSAGE_OR_ATTACHMENT_REQUIRED', category: 'CHAT',
    texts: { en: 'A message or at least one attachment is required.', kn: 'ಸಂದೇಶ ಅಥವಾ ಕನಿಷ್ಠ ಒಂದು ಲಗತ್ತು ಅಗತ್ಯವಿದೆ.' } },
  { code: 'CHAT.MESSAGE_NOT_FOUND', category: 'CHAT',
    texts: { en: 'Message not found.', kn: 'ಸಂದೇಶ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'CHAT.NOT_OWN_MESSAGE', category: 'CHAT',
    texts: { en: 'You can only edit or delete your own messages.', kn: 'ನಿಮ್ಮ ಸ್ವಂತ ಸಂದೇಶಗಳನ್ನು ಮಾತ್ರ ನೀವು ಸಂಪಾದಿಸಬಹುದು ಅಥವಾ ಅಳಿಸಬಹುದು.' } },
  { code: 'CHAT.CANNOT_EDIT_DELETED', category: 'CHAT',
    texts: { en: 'This message was deleted and can no longer be edited.', kn: 'ಈ ಸಂದೇಶವನ್ನು ಅಳಿಸಲಾಗಿದೆ ಮತ್ತು ಇನ್ನು ಸಂಪಾದಿಸಲಾಗುವುದಿಲ್ಲ.' } },

  { code: 'DASHBOARD.PLATFORM_PULSE_ONLY', category: 'DASHBOARD',
    texts: { en: 'Platform Pulse is only available to platform-tier roles.', kn: 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಪಲ್ಸ್ ಪ್ಲಾಟ್‌ಫಾರ್ಮ್-ಶ್ರೇಣಿಯ ಪಾತ್ರಗಳಿಗೆ ಮಾತ್ರ ಲಭ್ಯವಿದೆ.' } },
  { code: 'DASHBOARD.BANK_ID_REQUIRED_WITH_BRANCH', category: 'DASHBOARD',
    texts: { en: 'bankId is required alongside branchId.', kn: 'branchId ಜೊತೆಗೆ bankId ಅಗತ್ಯವಿದೆ.' } },
  { code: 'DASHBOARD.BRANCH_BANK_MISMATCH', category: 'DASHBOARD',
    texts: { en: 'That branch does not belong to the specified bank.', kn: 'ಆ ಶಾಖೆ ನಿರ್ದಿಷ್ಟಪಡಿಸಿದ ಬ್ಯಾಂಕ್‌ಗೆ ಸೇರಿಲ್ಲ.' } },

  { code: 'TICKETS.NOT_YOUR_BRANCH', category: 'TICKETS',
    texts: { en: 'Access Denied: This ticket was not raised by your branch.', kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: ಈ ಟಿಕೆಟ್ ಅನ್ನು ನಿಮ್ಮ ಶಾಖೆ ಎತ್ತಿಲ್ಲ.' } },
  { code: 'TICKETS.PLATFORM_CANNOT_RAISE', category: 'TICKETS',
    texts: { en: 'The platform team responds to tickets — raise one from a bank or branch account instead.', kn: 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ತಂಡ ಟಿಕೆಟ್‌ಗಳಿಗೆ ಪ್ರತಿಕ್ರಿಯಿಸುತ್ತದೆ — ಬದಲಿಗೆ ಬ್ಯಾಂಕ್ ಅಥವಾ ಶಾಖೆ ಖಾತೆಯಿಂದ ಒಂದನ್ನು ಎತ್ತಿ.' } },
  { code: 'TICKETS.NOT_LINKED_TO_INSTITUTION', category: 'TICKETS',
    texts: { en: 'Your account is not linked to an institution.', kn: 'ನಿಮ್ಮ ಖಾತೆ ಯಾವುದೇ ಸಂಸ್ಥೆಗೆ ಜೋಡಿಸಲ್ಪಟ್ಟಿಲ್ಲ.' } },
  { code: 'TICKETS.NOT_FOUND', category: 'TICKETS',
    texts: { en: "Ticket '{id}' not found.", kn: "ಟಿಕೆಟ್ '{id}' ಕಂಡುಬಂದಿಲ್ಲ." } },
  { code: 'TICKETS.NOT_TICKET_OWNER', category: 'TICKETS',
    texts: { en: 'Only the person who raised this ticket can edit it.', kn: 'ಈ ಟಿಕೆಟ್ ಎತ್ತಿದ ವ್ಯಕ್ತಿ ಮಾತ್ರ ಇದನ್ನು ಸಂಪಾದಿಸಬಹುದು.' } },
  { code: 'TICKETS.NOT_EDITABLE', category: 'TICKETS',
    texts: { en: 'This ticket is already {status} — add a comment instead of editing it.', kn: 'ಈ ಟಿಕೆಟ್ ಈಗಾಗಲೇ {status} ಆಗಿದೆ — ಸಂಪಾದಿಸುವ ಬದಲು ಕಾಮೆಂಟ್ ಸೇರಿಸಿ.' } },
  { code: 'TICKETS.IMMUTABLE_FIELDS', category: 'TICKETS',
    texts: { en: 'Security Policy: {fields} cannot be changed after the ticket is filed.', kn: 'ಭದ್ರತಾ ನೀತಿ: ಟಿಕೆಟ್ ಸಲ್ಲಿಸಿದ ನಂತರ {fields} ಬದಲಾಯಿಸಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'TICKETS.STATUS_CHANGE_PLATFORM_ONLY', category: 'TICKETS',
    texts: { en: "Only the platform support team can change a ticket's status or assignment.", kn: 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಬೆಂಬಲ ತಂಡ ಮಾತ್ರ ಟಿಕೆಟ್‌ನ ಸ್ಥಿತಿ ಅಥವಾ ನಿಯೋಜನೆಯನ್ನು ಬದಲಾಯಿಸಬಹುದು.' } },
  { code: 'TICKETS.ASSIGN_PLATFORM_ONLY', category: 'TICKETS',
    texts: { en: 'Only the platform support team can assign or reassign a ticket.', kn: 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಬೆಂಬಲ ತಂಡ ಮಾತ್ರ ಟಿಕೆಟ್ ಅನ್ನು ನಿಯೋಜಿಸಬಹುದು ಅಥವಾ ಮರುನಿಯೋಜಿಸಬಹುದು.' } },
  { code: 'TICKETS.NOT_ACTIVE_SUPPORT_AGENT', category: 'TICKETS',
    texts: { en: 'That user is not an active Support agent.', kn: 'ಆ ಬಳಕೆದಾರರು ಸಕ್ರಿಯ ಬೆಂಬಲ ಏಜೆಂಟ್ ಅಲ್ಲ.' } },
  { code: 'TICKETS.WORKLOAD_PLATFORM_ONLY', category: 'TICKETS',
    texts: { en: 'Only the platform support team can view agent workload.', kn: 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಬೆಂಬಲ ತಂಡ ಮಾತ್ರ ಏಜೆಂಟ್ ಕೆಲಸಭಾರವನ್ನು ವೀಕ್ಷಿಸಬಹುದು.' } },

  { code: 'BANK_PRODUCTS.NOT_FOUND', category: 'BANK_PRODUCTS',
    texts: { en: "Product '{identifier}' not found or access denied.", kn: "ಉತ್ಪನ್ನ '{identifier}' ಕಂಡುಬಂದಿಲ್ಲ ಅಥವಾ ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ." } },
  { code: 'BANK_PRODUCTS.MAX_LESS_THAN_MIN', category: 'BANK_PRODUCTS',
    texts: { en: 'Maximum loan amount cannot be less than the minimum loan amount.', kn: 'ಗರಿಷ್ಠ ಸಾಲ ಮೊತ್ತ ಕನಿಷ್ಠ ಸಾಲ ಮೊತ್ತಕ್ಕಿಂತ ಕಡಿಮೆಯಾಗುವಂತಿಲ್ಲ.' } },
  { code: 'BANK_PRODUCTS.MIN_TENURE_GREATER_THAN_MAX', category: 'BANK_PRODUCTS',
    texts: { en: 'Minimum tenure cannot be greater than the maximum tenure.', kn: 'ಕನಿಷ್ಠ ಅವಧಿ ಗರಿಷ್ಠ ಅವಧಿಗಿಂತ ಹೆಚ್ಚಿರುವಂತಿಲ್ಲ.' } },
  { code: 'BANK_PRODUCTS.BANK_DISABLED', category: 'BANK_PRODUCTS',
    texts: { en: 'Cannot create a product for a disabled bank.', kn: 'ನಿಷ್ಕ್ರಿಯಗೊಂಡ ಬ್ಯಾಂಕ್‌ಗೆ ಉತ್ಪನ್ನವನ್ನು ರಚಿಸಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'BANK_PRODUCTS.CODE_ALREADY_EXISTS', category: 'BANK_PRODUCTS',
    texts: { en: "A product with code '{productCode}' already exists for this bank.", kn: "ಕೋಡ್ '{productCode}' ಹೊಂದಿರುವ ಉತ್ಪನ್ನ ಈ ಬ್ಯಾಂಕ್‌ಗೆ ಈಗಾಗಲೇ ಅಸ್ತಿತ್ವದಲ್ಲಿದೆ." } },
  { code: 'BANK_PRODUCTS.CREATED', category: 'BANK_PRODUCTS',
    texts: { en: 'Product successfully provisioned.', kn: 'ಉತ್ಪನ್ನವನ್ನು ಯಶಸ್ವಿಯಾಗಿ ಒದಗಿಸಲಾಗಿದೆ.' } },
  { code: 'BANK_PRODUCTS.CREATE_FAILED', category: 'BANK_PRODUCTS',
    texts: { en: 'Failed to create the financial product.', kn: 'ಹಣಕಾಸು ಉತ್ಪನ್ನವನ್ನು ರಚಿಸಲು ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'BANK_PRODUCTS.IMMUTABLE_FIELDS', category: 'BANK_PRODUCTS',
    texts: { en: 'Security Policy: Permanent operational keys ({fields}) cannot be altered.', kn: 'ಭದ್ರತಾ ನೀತಿ: ಶಾಶ್ವತ ಕಾರ್ಯಾಚರಣೆ ಕೀಗಳನ್ನು ({fields}) ಬದಲಾಯಿಸಲಾಗುವುದಿಲ್ಲ.' } },
  { code: 'BANK_PRODUCTS.UPDATED', category: 'BANK_PRODUCTS',
    texts: { en: 'Product configurations updated.', kn: 'ಉತ್ಪನ್ನ ಸಂರಚನೆಗಳನ್ನು ನವೀಕರಿಸಲಾಗಿದೆ.' } },
  { code: 'BANK_PRODUCTS.UPDATE_FAILED', category: 'BANK_PRODUCTS',
    texts: { en: 'Failed to update product details.', kn: 'ಉತ್ಪನ್ನ ವಿವರಗಳನ್ನು ನವೀಕರಿಸಲು ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'BANK_PRODUCTS.STATUS_OPERATIONAL', category: 'BANK_PRODUCTS',
    texts: { en: 'Product is now Operational.', kn: 'ಉತ್ಪನ್ನ ಈಗ ಕಾರ್ಯಾಚರಣೆಯಲ್ಲಿದೆ.' } },
  { code: 'BANK_PRODUCTS.STATUS_DISABLED', category: 'BANK_PRODUCTS',
    texts: { en: 'Product is now Disabled.', kn: 'ಉತ್ಪನ್ನ ಈಗ ನಿಷ್ಕ್ರಿಯಗೊಂಡಿದೆ.' } },
  { code: 'BANK_PRODUCTS.STATUS_TOGGLE_FAILED', category: 'BANK_PRODUCTS',
    texts: { en: 'Failed to toggle product status.', kn: 'ಉತ್ಪನ್ನ ಸ್ಥಿತಿಯನ್ನು ಬದಲಾಯಿಸಲು ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'BANK_PRODUCTS.DIRECTORY_FETCH_FAILED', category: 'BANK_PRODUCTS',
    texts: { en: 'Failed to retrieve product directory.', kn: 'ಉತ್ಪನ್ನ ಡೈರೆಕ್ಟರಿಯನ್ನು ಪಡೆಯಲು ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'BANK_PRODUCTS.FETCH_FAILED', category: 'BANK_PRODUCTS',
    texts: { en: 'Failed to fetch product details.', kn: 'ಉತ್ಪನ್ನ ವಿವರಗಳನ್ನು ಪಡೆಯಲು ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'BANK_PRODUCTS.IN_USE', category: 'BANK_PRODUCTS',
    texts: { en: "Cannot delete this product — {count} loan(s) were created against it. Deactivate it instead if it shouldn't be offered anymore.", kn: "ಈ ಉತ್ಪನ್ನವನ್ನು ಅಳಿಸಲಾಗುವುದಿಲ್ಲ — {count} ಸಾಲ(ಗಳು) ಇದರ ವಿರುದ್ಧ ರಚಿಸಲಾಗಿದೆ. ಇನ್ನು ಒದಗಿಸಬಾರದಿದ್ದರೆ ಬದಲಿಗೆ ಅದನ್ನು ನಿಷ್ಕ್ರಿಯಗೊಳಿಸಿ." } },
  { code: 'BANK_PRODUCTS.DELETED', category: 'BANK_PRODUCTS',
    texts: { en: 'Financial product permanently deleted.', kn: 'ಹಣಕಾಸು ಉತ್ಪನ್ನವನ್ನು ಶಾಶ್ವತವಾಗಿ ಅಳಿಸಲಾಗಿದೆ.' } },
  { code: 'BANK_PRODUCTS.DELETE_FAILED', category: 'BANK_PRODUCTS',
    texts: { en: 'Failed to delete the product.', kn: 'ಉತ್ಪನ್ನವನ್ನು ಅಳಿಸಲು ವಿಫಲವಾಗಿದೆ.' } },

  { code: 'PROMOTIONS.PERCENTAGE_EXCEEDS_100', category: 'PROMOTIONS',
    texts: { en: 'A percentage discount cannot exceed 100%.', kn: 'ಶೇಕಡಾವಾರು ರಿಯಾಯಿತಿ 100% ಮೀರುವಂತಿಲ್ಲ.' } },
  { code: 'PROMOTIONS.VALID_UNTIL_BEFORE_FROM', category: 'PROMOTIONS',
    texts: { en: 'validUntil must be after validFrom.', kn: 'validUntil validFrom ನಂತರ ಇರಬೇಕು.' } },
  { code: 'PROMOTIONS.NOT_FOUND', category: 'PROMOTIONS',
    texts: { en: 'Promotion not found.', kn: 'ಪ್ರಚಾರ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'PROMOTIONS.CODE_ALREADY_EXISTS', category: 'PROMOTIONS',
    texts: { en: "A promotion with code '{code}' already exists.", kn: "ಕೋಡ್ '{code}' ಹೊಂದಿರುವ ಪ್ರಚಾರ ಈಗಾಗಲೇ ಅಸ್ತಿತ್ವದಲ್ಲಿದೆ." } },
  { code: 'PROMOTIONS.CREATE_FAILED', category: 'PROMOTIONS',
    texts: { en: 'Failed to create promotion.', kn: 'ಪ್ರಚಾರವನ್ನು ರಚಿಸಲು ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'PROMOTIONS.CODE_IMMUTABLE', category: 'PROMOTIONS',
    texts: { en: "Security Policy: A promotion's code ('{code}') cannot be changed after creation.", kn: "ಭದ್ರತಾ ನೀತಿ: ಪ್ರಚಾರದ ಕೋಡ್ ('{code}') ರಚಿಸಿದ ನಂತರ ಬದಲಾಯಿಸಲಾಗುವುದಿಲ್ಲ." } },
  { code: 'PROMOTIONS.UPDATE_FAILED', category: 'PROMOTIONS',
    texts: { en: 'Failed to update promotion.', kn: 'ಪ್ರಚಾರವನ್ನು ನವೀಕರಿಸಲು ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'PROMOTIONS.ACTIVATED', category: 'PROMOTIONS',
    texts: { en: "Promotion '{name}' is now active.", kn: "ಪ್ರಚಾರ '{name}' ಈಗ ಸಕ್ರಿಯವಾಗಿದೆ." } },
  { code: 'PROMOTIONS.DISABLED', category: 'PROMOTIONS',
    texts: { en: "Promotion '{name}' is now disabled.", kn: "ಪ್ರಚಾರ '{name}' ಈಗ ನಿಷ್ಕ್ರಿಯಗೊಂಡಿದೆ." } },
  { code: 'PROMOTIONS.CODE_NOT_VALID', category: 'PROMOTIONS',
    texts: { en: "Promotion code '{code}' is not valid for this billing cycle right now.", kn: "ಪ್ರಚಾರ ಕೋಡ್ '{code}' ಪ್ರಸ್ತುತ ಈ ಬಿಲ್ಲಿಂಗ್ ಚಕ್ರಕ್ಕೆ ಮಾನ್ಯವಾಗಿಲ್ಲ." } },

  { code: 'SUBSCRIPTION_PLANS.NOT_FOUND', category: 'SUBSCRIPTION_PLANS',
    texts: { en: 'Subscription plan not found.', kn: 'ಚಂದಾದಾರಿಕೆ ಯೋಜನೆ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'SUBSCRIPTION_PLANS.CODE_ALREADY_EXISTS', category: 'SUBSCRIPTION_PLANS',
    texts: { en: "A plan with code '{code}' already exists.", kn: "ಕೋಡ್ '{code}' ಹೊಂದಿರುವ ಯೋಜನೆ ಈಗಾಗಲೇ ಅಸ್ತಿತ್ವದಲ್ಲಿದೆ." } },
  { code: 'SUBSCRIPTION_PLANS.CREATE_FAILED', category: 'SUBSCRIPTION_PLANS',
    texts: { en: 'Failed to create subscription plan.', kn: 'ಚಂದಾದಾರಿಕೆ ಯೋಜನೆಯನ್ನು ರಚಿಸಲು ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'SUBSCRIPTION_PLANS.CODE_IMMUTABLE', category: 'SUBSCRIPTION_PLANS',
    texts: { en: "Security Policy: A plan's code ('{code}') cannot be changed after creation.", kn: "ಭದ್ರತಾ ನೀತಿ: ಯೋಜನೆಯ ಕೋಡ್ ('{code}') ರಚಿಸಿದ ನಂತರ ಬದಲಾಯಿಸಲಾಗುವುದಿಲ್ಲ." } },
  { code: 'SUBSCRIPTION_PLANS.UPDATE_FAILED', category: 'SUBSCRIPTION_PLANS',
    texts: { en: 'Failed to update subscription plan.', kn: 'ಚಂದಾದಾರಿಕೆ ಯೋಜನೆಯನ್ನು ನವೀಕರಿಸಲು ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'SUBSCRIPTION_PLANS.ACTIVATED', category: 'SUBSCRIPTION_PLANS',
    texts: { en: "Plan '{name}' is now available for new subscribers.", kn: "ಯೋಜನೆ '{name}' ಈಗ ಹೊಸ ಚಂದಾದಾರರಿಗೆ ಲಭ್ಯವಿದೆ." } },
  { code: 'SUBSCRIPTION_PLANS.RETIRED', category: 'SUBSCRIPTION_PLANS',
    texts: { en: "Plan '{name}' is now retired.", kn: "ಯೋಜನೆ '{name}' ಈಗ ನಿವೃತ್ತಿಗೊಂಡಿದೆ." } },

  { code: 'BILLING.PLAN_RETIRED', category: 'BILLING',
    texts: { en: "Plan '{name}' has been retired and is no longer available for new subscriptions.", kn: "ಯೋಜನೆ '{name}' ನಿವೃತ್ತಿಗೊಂಡಿದೆ ಮತ್ತು ಹೊಸ ಚಂದಾದಾರಿಕೆಗಳಿಗೆ ಇನ್ನು ಲಭ್ಯವಿಲ್ಲ." } },
  { code: 'BILLING.NO_SUBSCRIPTION_YET', category: 'BILLING',
    texts: { en: 'This bank has no subscription plan yet — assign a plan before recording a payment.', kn: 'ಈ ಬ್ಯಾಂಕ್‌ಗೆ ಇನ್ನೂ ಚಂದಾದಾರಿಕೆ ಯೋಜನೆ ಇಲ್ಲ — ಪಾವತಿ ದಾಖಲಿಸುವ ಮೊದಲು ಯೋಜನೆಯನ್ನು ನಿಯೋಜಿಸಿ.' } },
  { code: 'BILLING.PAYMENT_RECORDED', category: 'BILLING',
    texts: { en: 'Payment recorded.', kn: 'ಪಾವತಿ ದಾಖಲಿಸಲಾಗಿದೆ.' } },
  { code: 'BILLING.PAYMENT_RECORD_FAILED', category: 'BILLING',
    texts: { en: 'Failed to record payment.', kn: 'ಪಾವತಿ ದಾಖಲಿಸಲು ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'BILLING.NO_SUBSCRIPTION_RECORD', category: 'BILLING',
    texts: { en: 'No subscription record found for this bank.', kn: 'ಈ ಬ್ಯಾಂಕ್‌ಗೆ ಯಾವುದೇ ಚಂದಾದಾರಿಕೆ ದಾಖಲೆ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'BILLING.SUBSCRIPTION_FETCH_FAILED', category: 'BILLING',
    texts: { en: 'Failed to load subscription details.', kn: 'ಚಂದಾದಾರಿಕೆ ವಿವರಗಳನ್ನು ಲೋಡ್ ಮಾಡಲು ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'BILLING.PLAN_CHANGE_FAILED', category: 'BILLING',
    texts: { en: 'Failed to change subscription plan.', kn: 'ಚಂದಾದಾರಿಕೆ ಯೋಜನೆಯನ್ನು ಬದಲಾಯಿಸಲು ವಿಫಲವಾಗಿದೆ.' } },
  { code: 'BILLING.NO_SUBSCRIPTION_YET_BRANCH', category: 'BILLING',
    texts: { en: 'This branch has no subscription plan yet — assign a plan before recording a payment.', kn: 'ಈ ಶಾಖೆಗೆ ಇನ್ನೂ ಚಂದಾದಾರಿಕೆ ಯೋಜನೆ ಇಲ್ಲ — ಪಾವತಿ ದಾಖಲಿಸುವ ಮೊದಲು ಯೋಜನೆಯನ್ನು ನಿಯೋಜಿಸಿ.' } },
  { code: 'BILLING.NO_SUBSCRIPTION_RECORD_BRANCH', category: 'BILLING',
    texts: { en: 'No subscription record found for this branch.', kn: 'ಈ ಶಾಖೆಗೆ ಯಾವುದೇ ಚಂದಾದಾರಿಕೆ ದಾಖಲೆ ಕಂಡುಬಂದಿಲ್ಲ.' } },

  { code: 'ACCOUNT_PRODUCTS.IN_USE', category: 'ACCOUNT_PRODUCTS',
    texts: { en: "Cannot delete '{productName}': {count} account(s) are still open against this product.", kn: "'{productName}' ಅನ್ನು ಅಳಿಸಲಾಗುವುದಿಲ್ಲ: {count} ಖಾತೆ(ಗಳು) ಈ ಉತ್ಪನ್ನದ ವಿರುದ್ಧ ಇನ್ನೂ ತೆರೆದಿವೆ." } },
  { code: 'ACCOUNT_PRODUCTS.INTEREST_RATE_MUST_BE_POSITIVE', category: 'ACCOUNT_PRODUCTS',
    texts: { en: 'Interest Rate must be greater than zero {productName}.', kn: 'ಬಡ್ಡಿ ದರ ಶೂನ್ಯಕ್ಕಿಂತ ಹೆಚ್ಚಿರಬೇಕು {productName}.' } },
  { code: 'ACCOUNT_PRODUCTS.NOT_FOUND', category: 'ACCOUNT_PRODUCTS',
    texts: { en: "Account product '{id}' not found.", kn: "ಖಾತೆ ಉತ್ಪನ್ನ '{id}' ಕಂಡುಬಂದಿಲ್ಲ." } },
  { code: 'ACCOUNT_PRODUCTS.PLATFORM_TEMPLATE_MODIFY_DENIED', category: 'ACCOUNT_PRODUCTS',
    texts: { en: 'Access Denied: Only a Platform Admin can modify a platform-level product template.', kn: 'ಪ್ರವೇಶ ನಿರಾಕರಿಸಲಾಗಿದೆ: ಪ್ಲಾಟ್‌ಫಾರ್ಮ್-ಮಟ್ಟದ ಉತ್ಪನ್ನ ಟೆಂಪ್ಲೇಟ್ ಅನ್ನು ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಅಡ್ಮಿನ್ ಮಾತ್ರ ಮಾರ್ಪಡಿಸಬಹುದು.' } },
  { code: 'ACCOUNT_PRODUCTS.BANK_NOT_FOUND', category: 'ACCOUNT_PRODUCTS',
    texts: { en: 'Bank not found.', kn: 'ಬ್ಯಾಂಕ್ ಕಂಡುಬಂದಿಲ್ಲ.' } },
  { code: 'ACCOUNT_PRODUCTS.BANK_DISABLED', category: 'ACCOUNT_PRODUCTS',
    texts: { en: 'Cannot create a product for a disabled bank.', kn: 'ನಿಷ್ಕ್ರಿಯಗೊಂಡ ಬ್ಯಾಂಕ್‌ಗೆ ಉತ್ಪನ್ನವನ್ನು ರಚಿಸಲಾಗುವುದಿಲ್ಲ.' } },
];

export async function seedSystemMessagesBatch9() {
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
    `✅ System messages batch 9 seeded (${created} new, ${MESSAGES.length - created} already present)`,
  );
}
