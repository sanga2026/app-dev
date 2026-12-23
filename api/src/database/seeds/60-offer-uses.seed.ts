import { AppDataSource } from '../../config/data-source';

/**
 * Offers (docs/offers.md): plans that already carried an offer before uses
 * were logged get one use each, and their discounted bills are tied to the
 * offer, so the Offers dashboard starts from the real history. Safe to run
 * again: only rows with no use / no offer yet are filled.
 */
export async function seedOfferUses() {
  const bank = await AppDataSource.query(`
    INSERT INTO promotion_redemptions ("promotionId", "bankId", "branchId", kind, "newCustomer", "discountPerBill", "billingCycle", "redeemedAt")
    SELECT s."promotionId", s."bankId", NULL, 'BANK', true, s."promotionDiscountAmount", s."billingCycle"::text, s."subscribedAt"
      FROM bank_subscriptions s
     WHERE s."promotionId" IS NOT NULL
       AND EXISTS (SELECT 1 FROM promotions p WHERE p.id = s."promotionId")
       AND NOT EXISTS (SELECT 1 FROM promotion_redemptions r WHERE r."promotionId" = s."promotionId" AND r."bankId" = s."bankId" AND r."branchId" IS NULL)
    RETURNING id`);
  const branch = await AppDataSource.query(`
    INSERT INTO promotion_redemptions ("promotionId", "bankId", "branchId", kind, "newCustomer", "discountPerBill", "billingCycle", "redeemedAt")
    SELECT s."promotionId", s."bankId", s."branchId", 'BRANCH', true, s."promotionDiscountAmount", s."billingCycle"::text, s."subscribedAt"
      FROM branch_subscriptions s
     WHERE s."promotionId" IS NOT NULL
       AND EXISTS (SELECT 1 FROM promotions p WHERE p.id = s."promotionId")
       AND NOT EXISTS (SELECT 1 FROM promotion_redemptions r WHERE r."promotionId" = s."promotionId" AND r."branchId" = s."branchId")
    RETURNING id`);
  const bills = await AppDataSource.query(`
    UPDATE subscription_bills b SET "promotionId" = s."promotionId"
      FROM (SELECT "bankId", NULL::uuid AS "branchId", "promotionId" FROM bank_subscriptions WHERE "promotionId" IS NOT NULL
            UNION ALL SELECT "bankId", "branchId", "promotionId" FROM branch_subscriptions WHERE "promotionId" IS NOT NULL) s
     WHERE b."promotionId" IS NULL AND b."discountAmount" > 0
       AND b."bankId" = s."bankId" AND b."branchId" IS NOT DISTINCT FROM s."branchId"
    RETURNING b.id`);
  // Offers can now be for chosen banks, so the old "billing cycle" wording
  // misled a bank the offer was not made for. Only the untouched old text
  // is replaced.
  await AppDataSource.query(
    `UPDATE system_messages SET texts = $2::jsonb WHERE code = $1 AND texts->>'en' = $3`,
    ['PROMOTIONS.CODE_NOT_VALID', JSON.stringify({
      en: "Offer code '{code}' is not valid for this bank and billing frequency right now.",
      kn: "ಆಫರ್ ಕೋಡ್ '{code}' ಈಗ ಈ ಬ್ಯಾಂಕ್ ಮತ್ತು ಬಿಲ್ಲಿಂಗ್ ಅವಧಿಗೆ ಮಾನ್ಯವಾಗಿಲ್ಲ.",
      hi: "ऑफ़र कोड '{code}' अभी इस बैंक और बिलिंग अवधि के लिए मान्य नहीं है।",
    }), "Promotion code '{code}' is not valid for this billing cycle right now."],
  );
  await AppDataSource.query(
    `UPDATE system_messages SET texts = $2::jsonb WHERE code = $1 AND texts->>'en' = $3`,
    ['PROMOTIONS.VALID_UNTIL_BEFORE_FROM', JSON.stringify({
      en: 'The end date must be on or after the start date.',
      kn: 'ಕೊನೆಯ ದಿನಾಂಕ ಆರಂಭ ದಿನಾಂಕದಂದು ಅಥವಾ ನಂತರ ಇರಬೇಕು.',
      hi: 'अंतिम तारीख शुरू की तारीख के दिन या बाद होनी चाहिए।',
    }), 'validUntil must be after validFrom.'],
  );
  for (const [code, oldEn, en, kn] of [
    ['PROMOTIONS.CREATED', "Promotion '{name}' created.", "Offer '{name}' created.", "ಆಫರ್ '{name}' ರಚಿಸಲಾಗಿದೆ."],
    ['PROMOTIONS.UPDATED', "Promotion '{name}' updated. Banks already subscribed under it keep their snapshotted discount.", "Offer '{name}' updated. Branches that already took it keep the discount they got.", "ಆಫರ್ '{name}' ನವೀಕರಿಸಲಾಗಿದೆ. ಈಗಾಗಲೇ ಪಡೆದ ಶಾಖೆಗಳು ತಮಗೆ ಸಿಕ್ಕ ರಿಯಾಯಿತಿಯನ್ನು ಉಳಿಸಿಕೊಳ್ಳುತ್ತವೆ."],
    ['PROMOTIONS.ACTIVATED', "Promotion '{name}' is now active.", "Offer '{name}' is now switched on.", "ಆಫರ್ '{name}' ಈಗ ಸಕ್ರಿಯವಾಗಿದೆ."],
    ['PROMOTIONS.DISABLED', "Promotion '{name}' is now disabled.", "Offer '{name}' is now switched off.", "ಆಫರ್ '{name}' ಈಗ ನಿಷ್ಕ್ರಿಯಗೊಂಡಿದೆ."],
  ] as const) {
    await AppDataSource.query(
      `UPDATE system_messages SET texts = texts || $2::jsonb WHERE code = $1 AND texts->>'en' = $3`,
      [code, JSON.stringify({ en, kn }), oldEn],
    );
  }
  // Offer dates are whole India days (PromotionsService.dayStart/dayEnd).
  // Older offers were saved at 00:00 UTC, which cut off their last day.
  const ends = [
    ...await AppDataSource.query(`
    UPDATE promotions SET "validUntil" = (("validUntil" AT TIME ZONE 'UTC')::date + interval '1 day' - interval '1 millisecond') AT TIME ZONE 'Asia/Kolkata'
     WHERE "validUntil" IS NOT NULL AND ("validUntil" AT TIME ZONE 'UTC')::time = '00:00:00' RETURNING id`),
    ...await AppDataSource.query(`
    UPDATE promotions SET "validUntil" = "validUntil" + interval '1 day' - interval '1 millisecond'
     WHERE "validUntil" IS NOT NULL AND ("validUntil" AT TIME ZONE 'Asia/Kolkata')::time = '00:00:00' RETURNING id`),
  ];
  const starts = await AppDataSource.query(`
    UPDATE promotions SET "validFrom" = (("validFrom" AT TIME ZONE 'UTC')::date)::timestamp AT TIME ZONE 'Asia/Kolkata'
     WHERE "validFrom" IS NOT NULL AND ("validFrom" AT TIME ZONE 'UTC')::time = '00:00:00' RETURNING id`);
  console.log(`✅ Offer uses: ${bank.length + branch.length} logged, ${bills.length} bills tied to their offer, ${ends.length + starts.length} offer dates set to whole days`);
}
