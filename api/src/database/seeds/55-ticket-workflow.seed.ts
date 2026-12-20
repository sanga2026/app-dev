import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Support tickets worked like a helpdesk — batch 36 of system messages for the
 * new workflow refusals, and lastActivityAt filled for older tickets so the
 * lists sort the same way for old and new tickets.
 */
const T = (en: string, kn: string, hi: string) => ({ en, kn, hi });
const MESSAGES: { code: string; category: string; texts: Record<string, string> }[] = [
  { code: 'TICKETS.EMPTY_MESSAGE', category: 'TICKETS', texts: T('Write a message first.', 'ಮೊದಲು ಸಂದೇಶ ಬರೆಯಿರಿ.', 'पहले एक संदेश लिखें।') },
  { code: 'TICKETS.PRIORITY_PLATFORM_ONLY', category: 'TICKETS', texts: T("Only the platform support team can change a ticket's priority.", 'ಟಿಕೆಟ್‌ನ ಆದ್ಯತೆಯನ್ನು ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಬೆಂಬಲ ತಂಡ ಮಾತ್ರ ಬದಲಿಸಬಹುದು.', 'टिकट की प्राथमिकता केवल प्लेटफ़ॉर्म सहायता टीम बदल सकती है।') },
  { code: 'TICKETS.CUSTOMER_ONLY', category: 'TICKETS', texts: T('This is for the bank or branch that raised the ticket.', 'ಇದು ಟಿಕೆಟ್ ಎತ್ತಿದ ಬ್ಯಾಂಕ್ ಅಥವಾ ಶಾಖೆಗಾಗಿ.', 'यह टिकट उठाने वाले बैंक या शाखा के लिए है।') },
  { code: 'TICKETS.CLOSE_ONLY_RESOLVED', category: 'TICKETS', texts: T('Only a resolved ticket can be closed.', 'ಪರಿಹರಿಸಿದ ಟಿಕೆಟ್ ಅನ್ನು ಮಾತ್ರ ಮುಚ್ಚಬಹುದು.', 'केवल हल हुआ टिकट बंद किया जा सकता है।') },
  { code: 'TICKETS.REOPEN_ONLY_DONE', category: 'TICKETS', texts: T('Only a resolved or closed ticket can be reopened.', 'ಪರಿಹರಿಸಿದ ಅಥವಾ ಮುಚ್ಚಿದ ಟಿಕೆಟ್ ಅನ್ನು ಮಾತ್ರ ಮತ್ತೆ ತೆರೆಯಬಹುದು.', 'केवल हल या बंद टिकट फिर से खोला जा सकता है।') },
  { code: 'TICKETS.REOPEN_REASON', category: 'TICKETS', texts: T('Say why the ticket needs another look.', 'ಟಿಕೆಟ್ ಅನ್ನು ಮತ್ತೆ ನೋಡಬೇಕಾದ ಕಾರಣ ತಿಳಿಸಿ.', 'बताएँ कि टिकट को फिर से क्यों देखना है।') },
  { code: 'TICKETS.INVALID_STATUS', category: 'TICKETS', texts: T('Unknown ticket status.', 'ತಿಳಿಯದ ಟಿಕೆಟ್ ಸ್ಥಿತಿ.', 'अज्ञात टिकट स्थिति।') },
  { code: 'TICKETS.INVALID_PRIORITY', category: 'TICKETS', texts: T('Unknown ticket priority.', 'ತಿಳಿಯದ ಟಿಕೆಟ್ ಆದ್ಯತೆ.', 'अज्ञात टिकट प्राथमिकता।') },
  { code: 'TICKETS.INVALID_VIEW', category: 'TICKETS', texts: T('Unknown ticket view.', 'ತಿಳಿಯದ ಟಿಕೆಟ್ ನೋಟ.', 'अज्ञात टिकट दृश्य।') },
  { code: 'TICKETS.BAD_PAGE_SIZE', category: 'TICKETS', texts: T('Ask for between 1 and 100 messages at a time.', 'ಒಮ್ಮೆಗೆ 1 ರಿಂದ 100 ಸಂದೇಶಗಳನ್ನು ಕೇಳಿ.', 'एक बार में 1 से 100 संदेश माँगें।') },
  { code: 'TICKETS.BAD_CURSOR', category: 'TICKETS', texts: T('That message is not in this ticket.', 'ಆ ಸಂದೇಶ ಈ ಟಿಕೆಟ್‌ನಲ್ಲಿ ಇಲ್ಲ.', 'वह संदेश इस टिकट में नहीं है।') },
];

export async function seedTicketWorkflow() {
  const repo = AppDataSource.getRepository(SystemMessageEntity);
  let created = 0;
  for (const m of MESSAGES) {
    const exists = await repo.findOne({ where: { code: m.code } });
    if (exists) continue;
    const row = await repo
      .createQueryBuilder('m')
      .select('MAX(m.messageNumber)', 'max')
      .where('m.category = :category', { category: m.category })
      .getRawOne<{ max: number | null }>();
    await repo.save(repo.create({ ...m, messageNumber: (row?.max ?? 0) + 1, isSystem: false }));
    created++;
  }
  // Older tickets: last activity = their last reply, else last update.
  const res = await AppDataSource.query(
    `UPDATE support_tickets t
        SET "lastActivityAt" = GREATEST(t.updated_at, COALESCE((SELECT MAX(c.created_at) FROM support_ticket_comments c WHERE c."ticketId" = t.id), t.created_at))
      WHERE t."lastActivityAt" IS NULL
      RETURNING t.id`,
  );
  const n = Array.isArray(res?.[0]) ? res[0].length : Array.isArray(res) ? res.length : 0;
  console.log(`✅ Ticket workflow: ${created} new messages, last activity filled on ${n} older tickets`);
}
