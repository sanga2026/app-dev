import { CodedMessageBody } from './coded-exception.util';

/**
 * The success-response counterpart to CodedBadRequestException & friends —
 * use this instead of a bare `message: 'hardcoded English string'` anywhere
 * a 2xx response carries user-facing text (a create/update/delete
 * confirmation, a toast). MessageTranslationInterceptor resolves `message`
 * to the caller's language before the response ships, the same way
 * SystemLogExceptionFilter already does for error responses — see either's
 * doc comment for the full flow.
 *
 * Usage: `return { success: true, data, ...codedMessage('USERS.PROFILE_UPDATED', 'User profile updated successfully.') };`
 */
export function codedMessage(
  code: string,
  fallback: string,
  params?: Record<string, string | number>,
): CodedMessageBody {
  return { messageCode: code, messageParams: params, message: fallback };
}
