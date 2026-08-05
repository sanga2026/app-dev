const SENSITIVE_FIELDS = [
  'password',
  'refreshToken',
  'token',
  'currentPassword',
  'newPassword',
  // KYC identifier PII — a create/update Customer call's full request body
  // was previously persisted verbatim into audit_logs (AuditInterceptor) and
  // system_logs (SystemLogExceptionFilter, on any error), including these
  // plaintext government-issued ID numbers. Redacted here rather than in the
  // customer module itself since both interceptors sit outside it and share
  // this one sanitizer for every resource's request body, not just customers.
  'governmentId',
  'aadhaarNumber',
  'panNumber',
  'cKycNumber',
  'eKycNumber',
  'gstin',
];

/** Shallow-clones a request body/object with sensitive fields stripped —
 * shared by AuditInterceptor and SystemLogExceptionFilter (both write a
 * request body into a persisted log; neither should ever persist a
 * password/token/KYC-identifier-number in the clear). Keep this the ONE
 * place that list lives. */
export function sanitizeSensitiveFields(obj: any): Record<string, any> | null {
  if (!obj || typeof obj !== 'object') return null;
  const clean = { ...obj };
  for (const field of SENSITIVE_FIELDS) delete clean[field];
  return clean;
}
