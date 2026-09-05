import { AppDataSource } from '../../config/data-source';
import { SystemMessageEntity } from '../../modules/system-messages/entities/system-message.entity';

/**
 * Seventeenth batch — loan-product targeted savings/share crediting +
 * deploy-order enforcement (AccountProductsService.assertProductOrder()/
 * assertTargetProducts()/assertValidTargetProduct()). Same idempotent seed
 * pattern as batches 1-16.
 */
const MESSAGES: {
  code: string;
  category: string;
  texts: Record<string, string>;
  description?: string;
}[] = [
  { code: 'ACCOUNT_PRODUCTS.SHARE_REQUIRES_SAVINGS', category: 'ACCOUNT_PRODUCTS',
    description: 'assertProductOrder(): a bank tried to create a SHARE-type product before it has any active SAVINGS-type product.',
    texts: { en: 'Create at least one active Savings product for this bank before creating a Share product.', kn: 'ಷೇರು ಉತ್ಪನ್ನವನ್ನು ರಚಿಸುವ ಮೊದಲು ಈ ಬ್ಯಾಂಕಿಗೆ ಕನಿಷ್ಠ ಒಂದು ಸಕ್ರಿಯ ಉಳಿತಾಯ ಉತ್ಪನ್ನವನ್ನು ರಚಿಸಿ.' } },
  { code: 'ACCOUNT_PRODUCTS.PRODUCT_ORDER_VIOLATION', category: 'ACCOUNT_PRODUCTS',
    description: 'assertProductOrder(): a bank tried to create a LOAN or other non-SAVINGS/non-SHARE product before it has active SAVINGS and SHARE products.',
    texts: { en: 'Create at least one active Savings product and one active Share product for this bank before creating this product.', kn: 'ಈ ಉತ್ಪನ್ನವನ್ನು ರಚಿಸುವ ಮೊದಲು ಈ ಬ್ಯಾಂಕಿಗೆ ಕನಿಷ್ಠ ಒಂದು ಸಕ್ರಿಯ ಉಳಿತಾಯ ಉತ್ಪನ್ನ ಮತ್ತು ಒಂದು ಸಕ್ರಿಯ ಷೇರು ಉತ್ಪನ್ನವನ್ನು ರಚಿಸಿ.' } },
  { code: 'ACCOUNT_PRODUCTS.TARGET_SAVINGS_REQUIRED', category: 'ACCOUNT_PRODUCTS',
    description: 'assertTargetProducts(): a LOAN-category product was created without targetSavingsProductId — mandatory going forward (existing loan products predate this and are unaffected).',
    texts: { en: 'Select which Savings product this loan product credits its disbursed proceeds against.', kn: 'ಈ ಸಾಲ ಉತ್ಪನ್ನವು ತನ್ನ ವಿತರಿಸಿದ ಮೊತ್ತವನ್ನು ಯಾವ ಉಳಿತಾಯ ಉತ್ಪನ್ನಕ್ಕೆ ಜಮಾ ಮಾಡುತ್ತದೆ ಎಂಬುದನ್ನು ಆಯ್ಕೆಮಾಡಿ.' } },
  { code: 'ACCOUNT_PRODUCTS.INVALID_TARGET_SAVINGS_PRODUCT', category: 'ACCOUNT_PRODUCTS',
    description: 'assertValidTargetProduct(): targetSavingsProductId did not resolve to an active SAVINGS-type product owned by this bank.',
    texts: { en: 'Selected Savings product is not a valid, active product for this bank.', kn: 'ಆಯ್ಕೆಮಾಡಿದ ಉಳಿತಾಯ ಉತ್ಪನ್ನವು ಈ ಬ್ಯಾಂಕಿಗೆ ಮಾನ್ಯವಾದ, ಸಕ್ರಿಯ ಉತ್ಪನ್ನವಲ್ಲ.' } },
  { code: 'ACCOUNT_PRODUCTS.INVALID_TARGET_SHARE_PRODUCT', category: 'ACCOUNT_PRODUCTS',
    description: 'assertValidTargetProduct(): targetShareProductId did not resolve to an active SHARE-type product owned by this bank.',
    texts: { en: 'Selected Share product is not a valid, active product for this bank.', kn: 'ಆಯ್ಕೆಮಾಡಿದ ಷೇರು ಉತ್ಪನ್ನವು ಈ ಬ್ಯಾಂಕಿಗೆ ಮಾನ್ಯವಾದ, ಸಕ್ರಿಯ ಉತ್ಪನ್ನವಲ್ಲ.' } },
];

export async function seedSystemMessagesBatch17() {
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
    `✅ System messages batch 17 seeded (${created} new, ${MESSAGES.length - created} already present)`,
  );
}
