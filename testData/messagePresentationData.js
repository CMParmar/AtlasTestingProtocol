const { env } = require('../utils/testData');

/**
 * 62727 User-Facing Message Presentation Standard (docs: 62727 User-Facing Message Presentation Standard.md).
 * Screens observed: the Report pages (/Report/Edit/{id}); every case builds its own report first
 * ("Playwright MSG <label> <MMDD-HHmmss>"). NO CLEANUP: the reports stay in the sandbox.
 * The standard defines presentation only; wording is not checked here.
 */
const MODULE = 'Message Presentation';

const kw = env.keyword;
const name = label => `${kw} MSG ${label} ${env.runTag}`;

const SQL = 'SELECT ServiceStatuses.ServiceStatusID, ServiceStatuses.ServiceStatusName FROM ServiceStatuses';

/** history: 'publish' (publish the draft) | 'draft' (Edit = new draft from the published version) */
const seed = (label, history = []) => ({
  reportName: name(label), description: `${kw} seed report for the Message Presentation Standard (${label}).`, keywords: `${kw}, msg`,
  sql: SQL, history,
});

const TEXT = {
  saved: 'Your changes have been saved.',
  keyTitle: 'Save Report Key?',
  // the transient-message limit used by the lifetime case (the standard asks for "long enough for normal reading", then it must go)
  toastMaxSeconds: 30,
};

const VIEW = 'User can view and edit reports; the report was built by the test.';
const tc = (id, severity, title, description, expected, extra = {}) => ({ id, severity, name: title, description, condition: VIEW, expected, ...extra });

const messageCases = {
  // ---------------------------------------------------------------- Modal dialog (blocking)
  abandonModal: tc('TC_MSG_001', 'critical', 'Confirming a destructive action uses a modal dialog with title, body and actions',
    'Standard "Modal Dialog": Abandon Draft opens one blocking dialog with a title, a body, a primary action with a clear caption and a Go Back (dismiss) action, over a backdrop.',
    'One modal: title, body, Continue-type primary action, Go Back; backdrop present.', { seed: seed('Abandon Modal', ['publish', 'draft']) }),
  deleteModal: tc('TC_MSG_002', 'critical', 'Delete report confirmation is a modal dialog with a dismiss action',
    'Standard "Modal Dialog": Delete report (high impact) opens a modal with a title, a body, a confirm action and Go Back.',
    'One modal: title, body, confirm and Go Back actions.', { seed: seed('Delete Modal'),
      defect: 'The delete dialog has only a title ("Are you sure you want to delete this report?") and no body text; the standard requires a title and a body.' }),
  publishModal: tc('TC_MSG_003', 'high', 'Publish confirmation is a modal dialog with a dismiss action',
    'Standard "Modal Dialog": Publish Report opens a modal with a title, a body, a primary action and Go Back.',
    'One modal: title, body, primary action and Go Back.', { seed: seed('Publish Modal') }),
  draftModal: tc('TC_MSG_004', 'high', 'Edit version confirmation is a modal dialog with a dismiss action',
    'Standard "Modal Dialog": Edit on a published version opens a modal with a title, a body, a primary action and Go Back.',
    'One modal: title, body, primary action and Go Back.', { seed: seed('Draft Modal', ['publish']) }),
  keyModal: tc('TC_MSG_005', 'normal', 'Required-input confirmation (Report Key) is a modal dialog',
    'Standard "Modal Dialog": entering a Report Key and saving opens "Save Report Key?" with a title, a body, a confirm action and Go Back.',
    'One modal: title, body, confirm and Go Back actions.', { seed: seed('Key Modal') }),
  modalBlocks: tc('TC_MSG_006', 'critical', 'A modal dialog blocks the workflow behind it',
    'Standard "Modal Dialog": the user must interact with the message before continuing - the tabs behind the open dialog cannot be clicked.',
    'Clicking the page behind the dialog is intercepted.', { seed: seed('Modal Blocks', ['publish', 'draft']) }),
  modalFocus: tc('TC_MSG_007', 'high', 'Focus moves into the modal dialog and returns when it closes',
    'Standard "Accessibility": focus must move predictably when a modal opens and closes; the dialog is exposed as a dialog to assistive technology.',
    'Focus inside the dialog while open; dialog role / aria-modal present; focus leaves the dialog after Go Back.', { seed: seed('Modal Focus', ['publish', 'draft']),
      defect: 'Focus does not move into the dialog when it opens (the standard requires predictable focus movement).' }),
  modalDismiss: tc('TC_MSG_008', 'high', 'Go Back dismisses the dialog and never stacks blocking dialogs',
    'Standard "Accessibility": the dismiss action is available and the system must not stack blocking dialogs - exactly one dialog is open, none after Go Back.',
    'One modal while open; zero after Go Back; backdrop removed.', { seed: seed('Modal Dismiss', ['publish', 'draft']) }),

  // ---------------------------------------------------------------- Routine success (toast)
  saveNotModal: tc('TC_MSG_009', 'critical', 'A routine save confirmation is not a modal dialog',
    'Standard "Pattern Selection": do not use a modal for routine success messages. Saving the report shows a success message while no dialog is open and the page stays usable.',
    'Message shown; no modal; the page behind it can be clicked.', { seed: seed('Save Not Modal') }),
  saveReadable: tc('TC_MSG_010', 'normal', 'The success message is readable without relying on colour',
    'Standard "Accessibility": the message carries text (not only colour) and is exposed to assistive technology (role or aria-live).',
    'Non-empty message text; role alert / status or aria-live set.', { seed: seed('Save Readable') }),
  saveTransient: tc('TC_MSG_011', 'high', 'A routine success message is transient (toast behaviour)',
    'Standard "Toast Message": toasts disappear automatically and do not block interaction. After saving, the message must go away without user action.',
    'The success message disappears on its own within the limit.', { seed: seed('Save Transient'), type: 'Negative',
      defect: 'The save confirmation is a persistent page banner (.alert) that stays visible for over 30 seconds; the standard expects a transient toast.' }),
};

module.exports = { MODULE, TEXT, SQL, messageCases, name };
