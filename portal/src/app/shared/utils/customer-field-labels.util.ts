/**
 * What each customer field is called, for the language the user is working in.
 *
 * Validation messages are built as "<label> is required", and the label used
 * to be passed in from the template as an English string. In a Kannada branch
 * that produced half-translated sentences — "Title ಅಗತ್ಯವಿದೆ." — with the one
 * word naming the broken field left in a language the clerk may not read.
 *
 * Keeping the mapping here rather than in each template means the English
 * never exists in the markup to be forgotten, and the two places a customer is
 * captured (the onboarding modal and the detail page's edit form) cannot drift
 * apart in what they call the same field.
 */
export const CUSTOMER_FIELD_LABEL_KEYS: Record<string, string> = {
  title: 'CUSTOMER_ONBOARD_MODAL.PERSONAL.TITLE_LABEL',
  firstName: 'COMMON.FORM.FIRST_NAME',
  middleName: 'COMMON.FORM.MIDDLE_NAME',
  lastName: 'COMMON.FORM.LAST_NAME',
  guardianName: 'CUSTOMER_ONBOARD_MODAL.PERSONAL.GUARDIAN_LABEL',
  dateOfBirth: 'CUSTOMER_ONBOARD_MODAL.PERSONAL.DOB_LABEL',
  gender: 'CUSTOMER_ONBOARD_MODAL.PERSONAL.GENDER_LABEL',
  maritalStatus: 'CUSTOMER_ONBOARD_MODAL.PERSONAL.MARITAL_STATUS_LABEL',
  customerCategory: 'CUSTOMER_ONBOARD_MODAL.PERSONAL.CATEGORY_LABEL',
  occupation: 'CUSTOMER_ONBOARD_MODAL.PERSONAL.OCCUPATION_LABEL',
  phoneNumber: 'COMMON.FORM.PHONE',
  alternatePhoneNumber: 'CUSTOMER_ONBOARD_MODAL.CONTACT.ALT_PHONE_LABEL',
  email: 'COMMON.FORM.EMAIL',
  addressLine1: 'CUSTOMER_ONBOARD_MODAL.REVIEW_LABELS.ADDRESS_1',
  addressLine2: 'CUSTOMER_ONBOARD_MODAL.CONTACT.ADDRESS_2_LABEL',
  countryCode: 'CUSTOMER_ONBOARD_MODAL.CONTACT.COUNTRY_LABEL',
  stateId: 'CUSTOMER_ONBOARD_MODAL.CONTACT.STATE_LABEL',
  townId: 'CUSTOMER_ONBOARD_MODAL.CONTACT.TOWN_LABEL',
  villageId: 'CUSTOMER_ONBOARD_MODAL.CONTACT.VILLAGE_LABEL',
  pinCode: 'CUSTOMER_ONBOARD_MODAL.CONTACT.PIN_CODE_LABEL',
  governmentIdType: 'CUSTOMER_ONBOARD_MODAL.KYC.DOC_TYPE_LABEL',
  governmentId: 'CUSTOMER_ONBOARD_MODAL.KYC.DOC_NUMBER_LABEL',
};
