import { UploadedAttachment } from './attachment.model';

export interface ChatReplyPreview {
  id: string;
  senderId: string;
  senderName: string;
  message: string | null;
  hasAttachments: boolean;
  isDeleted: boolean;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  recipientId: string | null;
  message: string | null;
  attachments: UploadedAttachment[];
  readAt: string | null;
  editedAt: string | null;
  isDeleted: boolean;
  createdAt: string;
  forwarded: boolean;
  /** Team notices: CREATED, ADDED, REMOVED, LEFT, RENAMED, OWNER. */
  eventType: string | null;
  eventData: Record<string, any> | null;
  replyTo: ChatReplyPreview | null;
}

/** Someone I can chat with. group: BANK = my bank's staff, PLATFORM = platform support. */
export interface ChatPerson {
  id: string;
  firstName: string;
  lastName: string | null;
  roleType: string;
  roleName: string | null;
  branchId: string | null;
  branchName: string | null;
  group: 'BANK' | 'PLATFORM';
}

export interface ChatMember extends ChatPerson {
  memberRole: 'OWNER' | 'MEMBER';
}

export interface ChatConversation {
  id: string;
  kind: 'DIRECT' | 'TEAM';
  name: string | null;
  description: string | null;
  bankId: string | null;
  ownerId: string | null;
  myRole: 'OWNER' | 'MEMBER';
  other: ChatPerson | null;
  memberCount: number;
  lastMessage: ChatMessage | null;
  lastMessageAt: string | null;
  unreadCount: number;
  members?: ChatMember[];
}

export interface ChatPageMeta {
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

export interface ChatMessagesPage {
  data: ChatMessage[];
  meta: { hasMore: boolean };
}

export interface ChatPage<T> {
  data: T[];
  meta: ChatPageMeta;
}

export interface ChatPreferences {
  sound_enabled?: boolean;
  sound_preset?: string;
  background?: string;
  favorite_contact_ids?: string[];
  send_on_enter?: boolean;
}

// `label` is a translate KEY, not display text — chat-widget.component.html
// pipes it through `| translate`.
export const CHAT_BACKGROUND_PRESETS: { key: string; label: string; preview: string; css: string }[] = [
  { key: 'default', label: 'CHAT.PRESETS.BACKGROUND.DEFAULT', preview: '#f8fafc', css: '' },
  { key: 'ocean', label: 'CHAT.PRESETS.BACKGROUND.OCEAN', preview: 'linear-gradient(135deg,#e0f2fe,#bae6fd)', css: 'linear-gradient(135deg,#e0f2fe,#bae6fd)' },
  { key: 'sunset', label: 'CHAT.PRESETS.BACKGROUND.SUNSET', preview: 'linear-gradient(135deg,#fff1f2,#fed7aa)', css: 'linear-gradient(135deg,#fff1f2,#fed7aa)' },
  { key: 'forest', label: 'CHAT.PRESETS.BACKGROUND.FOREST', preview: 'linear-gradient(135deg,#ecfdf5,#bbf7d0)', css: 'linear-gradient(135deg,#ecfdf5,#bbf7d0)' },
  { key: 'lavender', label: 'CHAT.PRESETS.BACKGROUND.LAVENDER', preview: 'linear-gradient(135deg,#f5f3ff,#ddd6fe)', css: 'linear-gradient(135deg,#f5f3ff,#ddd6fe)' },
  { key: 'midnight', label: 'CHAT.PRESETS.BACKGROUND.MIDNIGHT', preview: 'linear-gradient(135deg,#1e293b,#0f172a)', css: 'linear-gradient(135deg,#1e293b,#0f172a)' },
];

export const CHAT_SOUND_PRESETS: { key: string; label: string }[] = [
  { key: 'chime', label: 'CHAT.PRESETS.SOUND.CHIME' },
  { key: 'pop', label: 'CHAT.PRESETS.SOUND.POP' },
  { key: 'ding', label: 'CHAT.PRESETS.SOUND.DING' },
];
