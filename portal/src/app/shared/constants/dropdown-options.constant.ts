// Non-geographic enums — these are code-driven constants, NOT master data.
// Geography (countries, states, towns, villages) is loaded from the API via GeographyService.
// Document types are loaded from the API via MasterDataService.

export const DROPDOWN_OPTIONS = {

  // Phone dialing codes — kept here as they rarely change
  COUNTRY_CODES: [
    { label: '+91 (India)',   value: '+91'  },
    { label: '+1 (US/CA)',    value: '+1'   },
    { label: '+44 (UK)',      value: '+44'  },
    { label: '+971 (UAE)',    value: '+971' },
    { label: '+65 (SG)',      value: '+65'  },
    { label: '+61 (AU)',      value: '+61'  },
    { label: '+81 (JP)',      value: '+81'  },
    { label: '+86 (CN)',      value: '+86'  },
    { label: '+27 (ZA)',      value: '+27'  },
  ],

  // BRANCH_TYPES — platform-managed now, see ReferenceListService ('BRANCH_TYPE').

  TIERS: [
    { label: 'DROPDOWN_VALUES.TIERS.METRO',      value: 'METRO'      },
    { label: 'DROPDOWN_VALUES.TIERS.URBAN',      value: 'URBAN'      },
    { label: 'DROPDOWN_VALUES.TIERS.SEMI-URBAN', value: 'SEMI-URBAN' },
    { label: 'DROPDOWN_VALUES.TIERS.RURAL',      value: 'RURAL'      },
  ],

  // Human labels for the raw roleType/role.role code (a legacy fixed set,
  // pre-dating the dynamic DB-driven role system), so a technical value like
  // "BRANCH_MANAGER" never leaks straight into the UI as a fallback.
  ROLE_TYPES: [
    { label: 'DROPDOWN_VALUES.ROLE_TYPES.SUPER_ADMIN',    value: 'SUPER_ADMIN'    },
    { label: 'DROPDOWN_VALUES.ROLE_TYPES.BANK_ADMIN',     value: 'BANK_ADMIN'     },
    { label: 'DROPDOWN_VALUES.ROLE_TYPES.BRANCH_MANAGER', value: 'BRANCH_MANAGER' },
    { label: 'DROPDOWN_VALUES.ROLE_TYPES.LOAN_OFFICER',   value: 'LOAN_OFFICER'   },
    { label: 'DROPDOWN_VALUES.ROLE_TYPES.KYC_OFFICER',    value: 'KYC_OFFICER'    },
    { label: 'DROPDOWN_VALUES.ROLE_TYPES.AUDITOR',        value: 'AUDITOR'        },
    { label: 'DROPDOWN_VALUES.ROLE_TYPES.STAFF',          value: 'STAFF'          },
    { label: 'DROPDOWN_VALUES.ROLE_TYPES.CUSTOMER',       value: 'CUSTOMER'       },
  ],

  // Mirrors HierarchyLevel (modules/users/enums/hierarchy-level.enum.ts on the API) —
  // the stored value is just 'L1'..'L4', never the full enum member name.
  HIERARCHY_LEVELS: [
    { label: 'DROPDOWN_VALUES.HIERARCHY_LEVELS.L1', value: 'L1' },
    { label: 'DROPDOWN_VALUES.HIERARCHY_LEVELS.L2', value: 'L2' },
    { label: 'DROPDOWN_VALUES.HIERARCHY_LEVELS.L3', value: 'L3' },
    { label: 'DROPDOWN_VALUES.HIERARCHY_LEVELS.L4', value: 'L4' },
  ],

  TITLES: [
    { label: 'Mr.',   value: 'Mr.'   },
    { label: 'Mrs.',  value: 'Mrs.'  },
    { label: 'Ms.',   value: 'Ms.'   },
    { label: 'Shri',  value: 'Shri'  },
    { label: 'Smt.',  value: 'Smt.'  },
    { label: 'Kum.',  value: 'Kum.'  },
    { label: 'Dr.',   value: 'Dr.'   },
  ],

  // GENDERS, MARITAL_STATUSES, CUSTOMER_CATEGORIES — platform-managed now,
  // see ReferenceListService ('GENDER', 'MARITAL_STATUS', 'CUSTOMER_CATEGORY').
  // KYC_STATUSES, LOAN_TYPES — confirmed unused (dead: LOAN_TYPES held a stale
  // value set that never matched the real PERSONAL_LOAN/HOME_LOAN/... codes).

  RISK_CATEGORIES: [
    { label: 'DROPDOWN_VALUES.RISK.LOW',    value: 'LOW'    },
    { label: 'DROPDOWN_VALUES.RISK.MEDIUM', value: 'MEDIUM' },
    { label: 'DROPDOWN_VALUES.RISK.HIGH',   value: 'HIGH'   },
  ],

  TIMEZONES: [
    { label: 'Asia/Kolkata (IST)',           value: 'Asia/Kolkata'          },
    { label: 'America/New_York (EST)',        value: 'America/New_York'      },
    { label: 'America/Los_Angeles (PST)',     value: 'America/Los_Angeles'   },
    { label: 'Europe/London (GMT)',           value: 'Europe/London'         },
    { label: 'Europe/Paris (CET)',            value: 'Europe/Paris'          },
    { label: 'Asia/Dubai (GST)',              value: 'Asia/Dubai'            },
    { label: 'Asia/Singapore (SGT)',          value: 'Asia/Singapore'        },
    { label: 'Australia/Sydney (AEST)',       value: 'Australia/Sydney'      },
    { label: 'Pacific/Auckland (NZST)',       value: 'Pacific/Auckland'      },
    { label: 'Asia/Tokyo (JST)',              value: 'Asia/Tokyo'            },
  ],
};
