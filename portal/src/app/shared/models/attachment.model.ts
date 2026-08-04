import { environment } from '../../../environments/environment';

/** Shared shape for every "attachments" array in the app — ticket attachments,
 * customer KYC documents, loan supporting documents, chat file shares. */
export interface UploadedAttachment {
  url: string;
  filename: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
  uploadedBy: string;
}

// Attachment URLs come back API-relative ("/uploads/tickets/xyz.png") since
// they're served as static files, not through the "/api/v1" JSON API prefix —
// strip that prefix off environment.apiUrl to get the file host to resolve against.
const FILE_ORIGIN = environment.apiUrl.replace(/\/api\/v1\/?$/, '');

export function resolveAttachmentUrl(path: string): string {
  return path.startsWith('http') ? path : `${FILE_ORIGIN}${path}`;
}
