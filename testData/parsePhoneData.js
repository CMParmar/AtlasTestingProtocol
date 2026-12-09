const { env } = require('../utils/testData');

/**
 * 62244 Parse Raw Phone Number (docs/62244 Parse Raw Phone Number.md).
 *
 * The app parses with Google's libphonenumber on the server: POST /api/PhoneNumber/ParseToE164
 * { rawPhoneNumber, countryCode: <ISO alpha-2 of the country picked in the drawer> }
 *   -> { isValid, e164Number, ext, nationalNumber, countryCode, isoAlpha2, errorMessage }.
 * As the use case says, the library is authoritative: where a use-case rule and libphonenumber disagree the
 * expectation follows the library (noted per case as "Library rule").
 *
 * Two groups of cases:
 *  - API: the parser itself, table-driven (no record is created).
 *  - UI:  the Add Phone Number drawer on Add Person (/Person/Create) and the saved PhoneNumbers[i].* values on
 *         /Person/Edit/{id}. Created people are NOT deleted (same rule as person.spec.js).
 *
 * DefaultCountry: the drawer opens with the country of the DefaultCountry setting pre-selected (US on the sandbox).
 * Override with PPN_DEFAULT_ISO / PPN_DEFAULT_COUNTRY_ID in the root .env if the sandbox setting changes.
 */
const MODULE = 'Parse Phone Number';

const DEFAULT_ISO = process.env.PPN_DEFAULT_ISO || 'US';

/** CountryID (Country table) of the countries used below - from the drawer's country list. */
const COUNTRY = { US: '237', CA: '41', GB: '235', IN: '104', DE: '84', BS: '17' };
const DEFAULT_COUNTRY_ID = process.env.PPN_DEFAULT_COUNTRY_ID || COUNTRY[DEFAULT_ISO];

/** PhoneTypeIDF values (radio values in the drawer). */
const PHONE_TYPE = { Fax: '1', Landline: '2', Mobile: '3', VoIP: '4' };

/** PhoneVerificationStatusIDF the app gives a new number ("Pending"). */
const STATUS_PENDING = '2';

const MESSAGES = {
  invalid: 'Phone number is invalid. Please include country code (e.g., +1 for US) or use a recognizable format.',
  required: /Phone number is required/,
  extensionTooLong: 'Extension cannot exceed 10 characters',
  // use-case text, or the text the app shows today (same rule, different wording)
  duplicate: /This number already exists for this contact\.|The same phone number cannot be used twice for the same entity/,
};

const kw = env.keyword;
const digits = env.runTag.replace(/\D/g, '');

const tc = (no, def) => ({ id: `TC_PPN_${String(no).padStart(3, '0')}`, ...def });

/** A valid parse result. `ext` defaults to ''. */
const ok = (e164, iso, nationalNumber, ext = '') => ({ isValid: true, e164Number: e164, isoAlpha2: iso, nationalNumber, ext });
/** A rejected parse: no E.164, no country. */
const bad = (errorMessage = MESSAGES.invalid) => ({ isValid: false, e164Number: '', errorMessage });

/**
 * API cases: each `inputs` row = [rawPhoneNumber, countryCode, expected].
 * `countryCode` is what the drawer sends: the explicitly chosen country, or DefaultCountry when none was chosen.
 */
const apiCases = {
  // ---------- MF-2 / MF-3 / MF-4: parse, normalize, resolve country ----------
  defaultCountry: tc(1, {
    severity: 'critical', name: 'Raw national number is parsed with DefaultCountry and normalized to E.164',
    description: 'Verify a number without an international prefix is read with the DefaultCountry dialling rules (MF-2 rule 4) and normalized to E.164 (MF-3); the country is resolved (MF-4).',
    condition: `DefaultCountry = ${DEFAULT_ISO}; no explicit country; raw = "(970) 236-6339".`,
    expected: 'isValid; NumberE164 = +19702366339; country = US; national number 9702366339.',
    inputs: [['(970) 236-6339', DEFAULT_ISO, ok('+19702366339', 'US', 9702366339)]],
  }),
  separators: tc(2, {
    severity: 'normal', name: 'Punctuation and surrounding spaces in the raw number are ignored',
    description: 'Verify dots, dashes, brackets, spaces and leading/trailing blanks do not change the result (MF-2).',
    condition: `DefaultCountry = ${DEFAULT_ISO}.`,
    expected: 'Every variant normalizes to the same E.164 number.',
    inputs: [
      ['970.236.6339', DEFAULT_ISO, ok('+19702366339', 'US', 9702366339)],
      ['970-236-6339', DEFAULT_ISO, ok('+19702366339', 'US', 9702366339)],
      ['  +1 970 236 6339  ', DEFAULT_ISO, ok('+19702366339', 'US', 9702366339)],
      ['1-800-555-0199', DEFAULT_ISO, ok('+18005550199', 'US', 8005550199)],
    ],
  }),
  plusPrefix: tc(3, {
    severity: 'critical', name: '"+" prefix: the calling code decides the country, not DefaultCountry',
    description: 'Verify a number starting with "+" is matched against the E.164 calling codes and the country is taken from it, even when DefaultCountry differs (MF-2 rule 1, MF-4).',
    condition: `DefaultCountry = ${DEFAULT_ISO}; raw numbers start with +1, +44, +91.`,
    expected: '+19702366339 -> US; +442079460018 -> GB; +919876543210 -> IN.',
    inputs: [
      ['+19702366339', DEFAULT_ISO, ok('+19702366339', 'US', 9702366339)],
      ['+44 20 7946 0018', DEFAULT_ISO, ok('+442079460018', 'GB', 2079460018)],
      ['+91 98765 43210', DEFAULT_ISO, ok('+919876543210', 'IN', 9876543210)],
    ],
  }),
  internationalPrefix: tc(4, {
    severity: 'critical', name: 'International dialling prefix of the country is stripped ("00" / "011")',
    description: 'Verify the international prefix is treated like "+" (MF-2 rule 2). Library rule: the prefix that counts is the one of the country the number is read with - "00" from GB/DE/IN, "011" from US/CA.',
    condition: 'Raw numbers dialled with the international prefix of the given country.',
    expected: '"00 1 970 236 6339" (GB) -> +19702366339 US; "0049 30 123456" (GB) -> +4930123456 DE; "011 44 20 7946 0018" (US) -> +442079460018 GB.',
    inputs: [
      ['00 1 970 236 6339', 'GB', ok('+19702366339', 'US', 9702366339)],
      ['0049 30 123456', 'GB', ok('+4930123456', 'DE', 30123456)],
      ['011 44 20 7946 0018', 'US', ok('+442079460018', 'GB', 2079460018)],
    ],
  }),
  doubleZeroFromNanp: tc(5, {
    type: 'Negative', severity: 'normal', name: '"00" is not an international prefix for a NANP country (library rule)',
    description: 'Use-case rule MF-2.2 says "00" always means international. libphonenumber (authoritative) only accepts the prefix of the country the number is read with, and the NANP prefix is "011" - so "0044 ..." read as US is invalid.',
    condition: 'DefaultCountry / explicit country = US; raw = "0044 20 7946 0018".',
    expected: 'isValid = false; no E.164.',
    inputs: [['0044 20 7946 0018', 'US', bad()]],
  }),
  explicitCountry: tc(6, {
    severity: 'critical', name: 'Explicit country: the number is read with that country\'s dialling rules',
    description: 'Verify an explicitly chosen country (not DefaultCountry) is used to read a national number (MF-2 rule 3).',
    condition: 'Explicit country GB for "020 7946 0018"; IN for "98765 43210".',
    expected: '"020 7946 0018" (GB) -> +442079460018 GB; "98765 43210" (IN) -> +919876543210 IN.',
    inputs: [
      ['020 7946 0018', 'GB', ok('+442079460018', 'GB', 2079460018)],
      ['98765 43210', 'IN', ok('+919876543210', 'IN', 9876543210)],
    ],
  }),
  nanpRegion: tc(7, {
    severity: 'normal', name: 'NANP (+1) numbers resolve to the region that owns the area code',
    description: 'Completeness concern "NANPA ambiguity": verify the library resolves countries sharing +1 from the number itself, not from DefaultCountry or the chosen +1 country.',
    condition: '+1 numbers of Canada (416) and the Bahamas (242) with US; a Colorado (970) number with CA chosen.',
    expected: '+14165550123 -> CA; +12423571234 -> BS; 970 236 6339 with CA -> US.',
    inputs: [
      ['+1 416 555 0123', 'US', ok('+14165550123', 'CA', 4165550123)],
      ['+1 242 357 1234', 'US', ok('+12423571234', 'BS', 2423571234)],
      ['9702366339', 'CA', ok('+19702366339', 'US', 9702366339)],
    ],
  }),

  // ---------- A1-1: cannot be parsed ----------
  tooShort: tc(8, {
    type: 'Negative', severity: 'critical', name: 'Number too short for the country is invalid',
    description: 'A1-1 example: "1234" with DefaultCountry = US is too short (A1-1.2).',
    condition: `DefaultCountry = ${DEFAULT_ISO}; raw = "1234".`,
    expected: `isValid = false; NumberE164 empty; "${MESSAGES.invalid}"`,
    inputs: [['1234', DEFAULT_ISO, bad()]],
  }),
  unknownCallingCode: tc(9, {
    type: 'Negative', severity: 'critical', name: '"+" followed by a calling code that does not exist is invalid',
    description: 'A1-1 example: "+999123456" - 999 is not an ITU-T E.164 calling code (A1-1.1).',
    condition: 'raw = "+999123456".',
    expected: 'isValid = false; NumberE164 empty.',
    inputs: [['+999123456', DEFAULT_ISO, bad()]],
  }),
  tooLong: tc(10, {
    type: 'Negative', severity: 'normal', name: 'Number too long for the country is invalid',
    description: 'Verify a number longer than the country numbering plan allows is rejected (A1-1.2).',
    condition: `DefaultCountry = ${DEFAULT_ISO}; raw = 14 digits "97023663391234".`,
    expected: 'isValid = false; NumberE164 empty.',
    inputs: [['97023663391234', DEFAULT_ISO, bad()]],
  }),
  structurallyInvalid: tc(11, {
    type: 'Negative', severity: 'normal', name: 'Structurally invalid number (right length, unassigned range) is invalid',
    description: 'Verify a number of the right length that is not valid in the numbering plan (+1 555 555 5555, an unassigned range) is rejected (A1-1.2 / A1-1.3).',
    condition: 'raw = "+1 555 555 5555"; raw = "+1 970 236 633" (one digit short).',
    expected: 'isValid = false; NumberE164 empty.',
    inputs: [['+1 555 555 5555', DEFAULT_ISO, bad()], ['+1 970 236 633', DEFAULT_ISO, bad()]],
  }),
  nonNumeric: tc(12, {
    type: 'Negative', severity: 'normal', name: 'Letters only cannot be parsed',
    description: 'Verify a raw value with no digits cannot produce +<CountryCode><NationalNumber> (A1-1.3).',
    condition: 'raw = "abcd".',
    expected: 'isValid = false; NumberE164 empty.',
    inputs: [['abcd', DEFAULT_ISO, bad()]],
  }),
  empty: tc(13, {
    type: 'Negative', severity: 'normal', name: 'Empty raw number is rejected as required',
    description: 'Verify an empty raw value is rejected before parsing.',
    condition: 'raw = "".',
    expected: 'isValid = false; "Phone number is required".',
    inputs: [['', DEFAULT_ISO, { isValid: false, errorMessage: MESSAGES.required }]],
  }),

  // ---------- A2-1: country ambiguous / does not fit DefaultCountry ----------
  ambiguousCountry: tc(14, {
    type: 'Negative', severity: 'critical', name: 'National number that does not fit DefaultCountry is not guessed',
    description: 'A2-1: "020 7946 0018" is a UK national number. Read with DefaultCountry = US it must not be normalized to some other country; the user is asked for the country / country code.',
    condition: 'DefaultCountry = US; raw = "020 7946 0018"; no explicit country.',
    expected: `isValid = false; no E.164; message asks for the country code ("${MESSAGES.invalid}").`,
    inputs: [['020 7946 0018', 'US', bad()], ['020 7946 0018', 'NL', bad()]],
  }),

  // ---------- A6-1: extension ----------
  extensionMarkers: tc(15, {
    severity: 'critical', name: 'Extension markers x / ext. / extension / # are split from the base number',
    description: 'A6-1: the base number is parsed with the MF-2 rules and the digits after an extension marker are returned separately.',
    condition: `DefaultCountry = ${DEFAULT_ISO}; raw numbers with each extension marker.`,
    expected: 'NumberE164 = +19702366339 (base number only); Extension = the digits after the marker.',
    inputs: [
      ['+1 (970) 236-6339 x123', DEFAULT_ISO, ok('+19702366339', 'US', 9702366339, '123')],
      ['970-236-6339 ext. 456', DEFAULT_ISO, ok('+19702366339', 'US', 9702366339, '456')],
      ['970-236-6339 extension 12', DEFAULT_ISO, ok('+19702366339', 'US', 9702366339, '12')],
      ['970-236-6339 #789', DEFAULT_ISO, ok('+19702366339', 'US', 9702366339, '789')],
    ],
  }),
  extensionTooLong: tc(16, {
    type: 'Negative', severity: 'minor', name: 'Extension longer than the field allows is rejected',
    description: 'Verify an extension of 11 digits (Extension holds at most 10) in the raw number is rejected rather than truncated.',
    condition: 'raw = "+1 970 236 6339 x12345678901".',
    expected: 'isValid = false; no E.164.',
    inputs: [['+1 970 236 6339 x12345678901', DEFAULT_ISO, bad()]],
  }),

  // ---------- Permissions ----------
  requiresSignIn: tc(17, {
    type: 'Negative', severity: 'normal', name: 'Parse endpoint is not available to anonymous callers',
    description: 'Permissions section: parsing runs inside parent workflows (Add/Edit Phone Number) and relies on their permissions, so the endpoint must not answer a caller who is not signed in.',
    condition: 'No session cookie; POST /api/PhoneNumber/ParseToE164 with a valid number.',
    expected: 'The request is refused (401/403 or a redirect to sign-in); no parse result is returned.',
    defect: 'POST /api/PhoneNumber/ParseToE164 answers anonymous callers with HTTP 200 and a full parse result - the endpoint has no authentication.',
    inputs: [['9702366339', 'US', null]],
  }),
};

/** UI cases (Add Person -> + Add Phone Number drawer). `phones` are added in order. */
const person = suffix => ({ firstName: 'Parse', lastName: `${kw}Phone${suffix}${digits}` });

const uiCases = {
  happyPath: tc(20, {
    severity: 'critical', name: 'Raw number entered in the drawer is stored normalized with defaults',
    description: 'MF-1 to MF-7 end to end: "(970) 236-6339", type Mobile, DefaultCountry pre-selected; the person is saved and the stored phone is read back.',
    condition: `Add Person page; drawer opened; country left at DefaultCountry (${DEFAULT_ISO}); first phone of the person.`,
    expected: `NumberE164 = +19702366339; CountryIDF = ${DEFAULT_ISO}; PhoneTypeIDF = Mobile; IsPrimary = true; PhoneVerificationStatusIDF = Pending; PhoneNumberID assigned on save; shown as "Primary Phone Number".`,
    person: person('Happy'),
    phones: [{ number: '(970) 236-6339', type: 'Mobile' }],
    stored: [{ e164: '+19702366339', countryId: DEFAULT_COUNTRY_ID, type: 'Mobile', isPrimary: 'true', extension: '' }],
  }),
  rawKept: tc(21, {
    severity: 'normal', name: 'NumberRaw keeps the number exactly as the user typed it',
    description: 'MF-1: the system accepts and stores the string into NumberRaw (QA matrix: NumberRaw = "(970) 236-6339").',
    condition: 'Add Person page; "(970) 236-6339" entered in the drawer; person saved.',
    expected: 'Stored NumberRaw = "(970) 236-6339".',
    defect: 'After parsing, the drawer overwrites NumberRaw with the national number from the parser ("9702366339"), so the raw text the user typed is not stored.',
    person: person('Raw'),
    phones: [{ number: '(970) 236-6339', type: 'Mobile' }],
  }),
  plusPrefixUi: tc(22, {
    severity: 'critical', name: '"+" number sets the country from the calling code',
    description: 'MF-2 rule 1 / MF-4 in the drawer: "+44 20 7946 0018" typed while the DefaultCountry is selected; the country is resolved from +44.',
    condition: `Drawer country = ${DEFAULT_ISO} (DefaultCountry); raw = "+44 20 7946 0018".`,
    expected: 'Accepted although US is selected; stored NumberE164 = +442079460018 and CountryIDF = GB.',
    person: person('Plus'),
    phones: [{ number: '+44 20 7946 0018', type: 'Mobile' }],
    stored: [{ e164: '+442079460018', countryId: COUNTRY.GB, type: 'Mobile', isPrimary: 'true' }],
  }),
  explicitCountryUi: tc(23, {
    severity: 'critical', name: 'Explicitly chosen country is used to read a national number',
    description: 'MF-2 rule 3 in the drawer: the user picks GB, then types the UK national number "020 7946 0018".',
    condition: 'Drawer country changed to GB; raw = "020 7946 0018".',
    expected: 'Stored NumberE164 = +442079460018; CountryIDF = GB.',
    person: person('Explicit'),
    phones: [{ number: '020 7946 0018', type: 'Landline', country: 'GB' }],
    stored: [{ e164: '+442079460018', countryId: COUNTRY.GB, type: 'Landline', isPrimary: 'true' }],
  }),
  secondNotPrimary: tc(24, {
    severity: 'critical', name: 'Only the first number of the person is primary',
    description: 'MF-6: the first number stored for the entity gets IsPrimary = 1; a second number gets IsPrimary = 0.',
    condition: 'Two numbers added to the same new person: US Mobile, then UK Mobile.',
    expected: 'Phone 1 IsPrimary = true ("Primary Phone Number"); phone 2 IsPrimary = false ("Alternate Phone Number").',
    person: person('Second'),
    phones: [{ number: '(970) 236-6339', type: 'Mobile' }, { number: '+44 20 7946 0018', type: 'Mobile' }],
    stored: [
      { e164: '+19702366339', countryId: COUNTRY.US, type: 'Mobile', isPrimary: 'true' },
      { e164: '+442079460018', countryId: COUNTRY.GB, type: 'Mobile', isPrimary: 'false' },
    ],
  }),
  extensionX: tc(25, {
    severity: 'critical', name: 'Extension typed with "x" is moved to the Extension field',
    description: 'A6-1 QA row 1: "+1 (970) 236-6339 x123" on a Landline.',
    condition: 'Drawer type = Landline; raw = "+1 (970) 236-6339 x123".',
    expected: 'Ext. field shows 123; stored NumberE164 = +19702366339, Extension = 123; Landline is not SMS capable.',
    person: person('ExtX'),
    phones: [{ number: '+1 (970) 236-6339 x123', type: 'Landline' }],
    stored: [{ e164: '+19702366339', countryId: COUNTRY.US, type: 'Landline', isPrimary: 'true', extension: '123', smsCapable: false }],
  }),
  extensionExt: tc(26, {
    severity: 'normal', name: 'Extension typed with "ext." is moved to the Extension field',
    description: `A6-1 QA row 2: "970-236-6339 ext. 456" with DefaultCountry = ${DEFAULT_ISO}.`,
    condition: 'Drawer type = Landline; raw = "970-236-6339 ext. 456".',
    expected: 'Stored NumberE164 = +19702366339, Extension = 456.',
    person: person('ExtDot'),
    phones: [{ number: '970-236-6339 ext. 456', type: 'Landline' }],
    stored: [{ e164: '+19702366339', countryId: COUNTRY.US, type: 'Landline', isPrimary: 'true', extension: '456' }],
  }),
  invalidUi: tc(27, {
    type: 'Negative', severity: 'critical', name: 'Unparseable number is not accepted with an E.164 value',
    description: 'A1-1 in the drawer: "1234" with DefaultCountry = US cannot be normalized.',
    condition: `Drawer country = ${DEFAULT_ISO}; raw = "1234"; Continue clicked.`,
    expected: 'The parser message is shown, Continue is disabled and no phone (and no NumberE164) is added to the person.',
    message: MESSAGES.invalid,
    phone: { number: '1234', type: 'Mobile' },
  }),
  unknownCodeUi: tc(28, {
    type: 'Negative', severity: 'normal', name: 'Unknown calling code is not accepted',
    description: 'A1-1 in the drawer: "+999123456" (999 is not an E.164 calling code).',
    condition: 'raw = "+999123456"; Continue clicked.',
    expected: 'The parser message is shown and no phone is added.',
    message: MESSAGES.invalid,
    phone: { number: '+999123456', type: 'Mobile' },
  }),
  ambiguousUi: tc(29, {
    type: 'Negative', severity: 'critical', name: 'Number that does not fit DefaultCountry asks for the country, then saves with it',
    description: 'A2-1 QA row: "02079460018" with DefaultCountry = US is not valid for US but is valid in the UK; the number is not added until the user picks the right country.',
    condition: 'Drawer country = US; raw = "02079460018"; Continue; then country changed to GB.',
    expected: 'With US: the message asks for the country code and nothing is added. After choosing GB: accepted, NumberE164 = +442079460018, CountryIDF = GB.',
    message: MESSAGES.invalid,
    person: person('Ambig'),
    phone: { number: '02079460018', type: 'Mobile' },
    fixCountry: 'GB',
    stored: [{ e164: '+442079460018', countryId: COUNTRY.GB, type: 'Mobile', isPrimary: 'true' }],
  }),
  extensionFieldTooLong: tc(30, {
    type: 'Negative', severity: 'minor', name: 'Ext. field rejects more than 10 characters',
    description: 'Extension column holds at most 10 characters; the drawer must not accept a longer extension.',
    condition: 'Drawer type = Landline; raw = "970 236 6339"; Ext. = "12345678901" (11).',
    expected: `"${MESSAGES.extensionTooLong}" (or the field stops at 10 characters) and nothing longer is added.`,
    message: MESSAGES.extensionTooLong,
    phone: { number: '970 236 6339', type: 'Landline', extension: '12345678901' },
  }),
  duplicate: tc(31, {
    type: 'Negative', severity: 'critical', name: 'Same number twice for the same person is rejected',
    description: 'A3-1: a number already stored for the same person is rejected with "This number already exists for this contact."',
    condition: 'New person; "(970) 236-6339" added, then "970.236.6339" (same E.164) added again; Add Person clicked.',
    expected: '"This number already exists for this contact." (the app words it "The same phone number cannot be used twice for the same entity...") is shown and the person is not saved.',
    message: MESSAGES.duplicate,
    person: person('Dup'),
    phones: [{ number: '(970) 236-6339', type: 'Mobile' }, { number: '970.236.6339', type: 'Landline' }],
  }),
};

module.exports = { MODULE, DEFAULT_ISO, DEFAULT_COUNTRY_ID, COUNTRY, PHONE_TYPE, STATUS_PENDING, MESSAGES, apiCases, uiCases };
