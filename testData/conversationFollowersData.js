const { env } = require('../utils/testData');

/**
 * Spec 62593 - View & Add Conversation Followers (module COMM). The Followers view is the "Signal Followers" overlay of a
 * Conversation (see pages/conversation/conversationFollowersPage.js), opened from the follower count of the Conversation
 * header; the Conversation is the one of a Project, opened with the Project's "Signals" button.
 *
 * Test data - built once per run (ONE worker, in order) and reused:
 *   Project "Playwright CVF Project <tag>" (Active) on the account: its Conversation starts without followers (observed:
 *   not even the user who created the project), so every run works on a Conversation of its own.
 *   Followers added (existing ConversationParticipants of the sandbox, found by the search):
 *     Kalpesh Patel (click), Kiran Patel (Enter), Hemang Mehta + Chirag Parmar (one after the other), the signed-in user (re-added
 *     after unfollowing).
 * NO CLEANUP: the project and its ConversationFollow records stay in the sandbox and are listed in the dated workbook.
 *
 * Optional environment: SERVICE_ACCOUNT_NAME (account of the project, default "Stratym Test case factory"),
 * FOLLOWER_A / FOLLOWER_B / FOLLOWER_C / FOLLOWER_D (other participants to add, by display name).
 */
const MODULE = 'Conversation Followers';

const kw = env.keyword;
const tag = env.runTag;

const person = (envName, displayName, search, handle) => ({ displayName: process.env[envName] || displayName, search: process.env[envName] ? process.env[envName].split(' ')[0] : search, handle });

const PEOPLE = {
  byClick: person('FOLLOWER_A', 'Kalpesh Patel', 'Kalpesh', 'Kalpesh'),
  byEnter: person('FOLLOWER_B', 'Kiran Patel', 'Kiran', 'Kiran'),
  first: person('FOLLOWER_C', 'Hemang Mehta', 'Hemang', 'Hemang'),
  second: person('FOLLOWER_D', 'Chirag Parmar', 'Chirag.Parmar', 'Chirag.Parmar'),
};

const SEARCH = {
  oneChar: 'K',
  spaces: '   ',
  lower: 'kalpesh',
  upper: 'KALPESH',
  handle: PEOPLE.second.handle,
  partial: 'an',
  noMatch: `zzq ${kw} nobody ${tag}`,
  abandoned: 'Manasi',
};

const TEXT = {
  title: 'Signal Followers',
  placeholder: 'Search by @handle',
  added: 'Follower added successfully.',
  noUser: 'No user found. Try adjusting your search or check the spelling.',
  notFound: 'Conversation not found.',
  duplicate: 'This person is already following this conversation.',
};

const INVALID = { conversationId: 999999999, participantId: 999999999 };

const SCENARIO = {
  account: process.env.SERVICE_ACCOUNT_NAME || 'Stratym Test case factory',
  project: { projectName: `${kw} CVF Project ${tag}` },
};

const NEG = { type: 'Negative' };
const tc = (id, severity, title, description, condition, expected, extra = {}) => ({ id, severity, name: title, description, condition, expected, ...extra });

const CONV = 'Conversation of the run\'s project "Playwright CVF Project", opened with the project\'s "Signals" button; signed in with PERM.COMM.Conversation.View, PERM.COMM.ConversationMessage.Create and View on the project.';

const followerCases = {
  // ------------------------------------------------------------------ MF-1: View Followers
  openView: tc('TC_CVF_001', 'critical', 'View Followers opens from the Conversation',
    'Verify the follower count of the Conversation header opens the Followers view of that Conversation (MF-1, TC-1).',
    CONV, `"${TEXT.title}" overlay with the Conversation name ("Project: <project name>") as subtitle.`),
  creatorFollows: tc('TC_CVF_002', 'critical', 'A Conversation without followers shows an empty Followers view',
    'Verify the view of a new Conversation shows no follower and a count of 0 when no ConversationFollow record exists (MF-1).',
    `${CONV} Read when the project was created, before any follower is added.`,
    'Followers (0), "No followers yet.", header count 0, the user\'s Follow toggle off; the server lists no follower.'),
  countMatches: tc('TC_CVF_003', 'normal', 'The follower count equals the listed followers',
    'Verify "Followers (n)" in the view, the count in the Conversation header and the number of listed followers agree (MF-1).',
    CONV, 'All three numbers are equal.'),
  matchesServer: tc('TC_CVF_004', 'normal', 'The follower list shows every ConversationFollow of the Conversation',
    'Verify the view lists exactly the followers the server returns for the Conversation (MF-1).', CONV,
    'Names and count of the view = GetFollowers of the Conversation.'),
  closeView: tc('TC_CVF_005', 'minor', 'Closing the Followers view returns to the Conversation',
    'Verify the close button removes the Followers view and leaves the Conversation open.', CONV,
    'Overlay closed; Conversation title and composer still shown.'),

  // ------------------------------------------------------------------ MF-2: Initiate Add Follower
  addOpensSearch: tc('TC_CVF_006', 'critical', 'Add New Follower opens an empty search box',
    'Verify "Add New Follower" presents the searchable selection interface (MF-2).', CONV,
    `Search box shown, empty, placeholder "${TEXT.placeholder}", no results yet.`),
  oneCharacter: tc('TC_CVF_007', 'minor', 'One character does not search',
    'Verify the search starts from two characters.', `${CONV} Search "${SEARCH.oneChar}".`, 'No search request and no results.'),
  byName: tc('TC_CVF_008', 'critical', 'Search finds an eligible participant by name',
    'Verify a participant who can view the project and does not follow yet is offered (MF-2, BR-3).',
    `${CONV} Search "${PEOPLE.byClick.search}".`, `${PEOPLE.byClick.displayName} is offered (first result highlighted).`),
  anyCase: tc('TC_CVF_009', 'normal', 'Search ignores letter case',
    'Verify lower-case and upper-case searches find the same participant.', `${CONV} Search "${SEARCH.lower}" and "${SEARCH.upper}".`,
    `${PEOPLE.byClick.displayName} is offered for both.`),
  byHandle: tc('TC_CVF_010', 'normal', 'Search finds a participant by handle',
    'Verify the search matches the participant handle.', `${CONV} Search "${SEARCH.handle}".`, `${PEOPLE.second.displayName} is offered.`),
  partial: tc('TC_CVF_011', 'normal', 'A partial search lists every matching participant',
    'Verify a two-letter search lists several participants, each matching by name or handle, and the view shows what the server returned.',
    `${CONV} Search "${SEARCH.partial}".`, 'At least one result; every result name or handle contains the text; the view = the server candidates.'),
  followerExcluded: tc('TC_CVF_012', 'critical', 'A current follower is not offered',
    'Verify participants who already follow the Conversation are excluded (BR-3).', `${CONV} The signed-in user follows; search the user's first name.`,
    `The signed-in user is not offered ("${TEXT.noUser}" when nobody else matches).`),
  noMatch: tc('TC_CVF_013', 'normal', 'A search without matches says no user was found',
    'Verify the empty search result message.', `${CONV} Search "${SEARCH.noMatch}".`, `"${TEXT.noUser}"; nothing to select.`),

  // ------------------------------------------------------------------ MF-3 / MF-4: Add Follower
  addByClick: tc('TC_CVF_014', 'blocker', 'Add an eligible participant as a follower',
    'Verify selecting a participant creates the ConversationFollow and refreshes the view (MF-3, MF-4, TC-2).',
    `${CONV} Search "${PEOPLE.byClick.search}", click ${PEOPLE.byClick.displayName}.`,
    `"${TEXT.added}"; ${PEOPLE.byClick.displayName} listed; Followers and header count + 1.`),
  persisted: tc('TC_CVF_015', 'critical', 'An added follower is kept after reopening',
    'Verify the ConversationFollow is committed (MF-4).', `${CONV} ${PEOPLE.byClick.displayName} added; project reopened.`,
    `${PEOPLE.byClick.displayName} still listed; the header count and the server agree.`),
  addedExcluded: tc('TC_CVF_016', 'critical', 'An added follower is no longer offered',
    'Verify a participant cannot be selected twice (BR-2, BR-3).', `${CONV} Search "${PEOPLE.byClick.search}" after adding ${PEOPLE.byClick.displayName}.`,
    `${PEOPLE.byClick.displayName} not offered.`),
  addByEnter: tc('TC_CVF_017', 'normal', 'Add a follower with the keyboard',
    'Verify Enter adds the highlighted participant (MF-3).', `${CONV} Search "${PEOPLE.byEnter.search}", Enter.`,
    `${PEOPLE.byEnter.displayName} added and listed; count + 1.`),
  addSeveral: tc('TC_CVF_018', 'normal', 'Add several followers one after the other',
    'Verify each add refreshes the view and the count (MF-4).', `${CONV} Add ${PEOPLE.first.displayName}, then ${PEOPLE.second.displayName}.`,
    'Both listed; count + 2; nobody listed twice.'),
  sameParticipant: tc('TC_CVF_019', 'critical', 'Adding a follower reuses the existing ConversationParticipant',
    'Verify no ConversationParticipant is created: the follower carries the participant id the search offered (BR-4, TC-5).',
    `${CONV} ${PEOPLE.byClick.displayName} added.`, 'Follower participant id and person id = the ones the search offered; the participant ids of the other followers are unchanged.'),
  ownFollowKept: tc('TC_CVF_020', 'normal', 'Adding others leaves the user\'s own follow and the messages unchanged',
    'Verify adding followers changes nothing else (BR-4, BR-5): the user still follows, title and messages unchanged.',
    `${CONV} Followers added by TC_CVF_014 - 018.`, 'Follow toggle still on; title and message list unchanged.'),
  addSelf: tc('TC_CVF_021', 'normal', 'A user who unfollowed can add themselves again',
    'Verify the user is offered once they no longer follow and adding themselves switches their Follow toggle on.',
    `${CONV} The user unfollows with the toggle, then searches their own first name.`, 'Offered; added; Follow toggle on; count back.'),

  // ------------------------------------------------------------------ negative
  duplicate: tc('TC_CVF_022', 'critical', 'A duplicate follower is not created',
    'Verify a second ConversationFollow is not created for an existing follower (BR-2, AF-1, TC-3).',
    `${CONV} The add request is sent again for ${PEOPLE.byClick.displayName}, who already follows.`,
    `No duplicate: ${PEOPLE.byClick.displayName} listed once, count unchanged (expected message "${TEXT.duplicate}").`, NEG),
  unknownConversation: tc('TC_CVF_023', 'normal', 'Followers of an unknown Conversation are refused',
    'Verify the view validates the Conversation.', `GetFollowers for Conversation ${INVALID.conversationId}.`, `"${TEXT.notFound}"; no followers.`, NEG),
  addUnknownConversation: tc('TC_CVF_024', 'normal', 'Adding a follower to an unknown Conversation is refused',
    'Verify the add validates the Conversation.', `AddFollower: Conversation ${INVALID.conversationId}, participant of ${PEOPLE.first.displayName}.`,
    'Refused (no success).', NEG),
  addUnknownParticipant: tc('TC_CVF_025', 'normal', 'Adding a participant that does not exist is refused',
    'Verify only existing ConversationParticipants can be added (BR-4).', `${CONV} AddFollower: participant ${INVALID.participantId}.`,
    'Refused (no success); the follower count is unchanged.', NEG),
  candidatesUnknown: tc('TC_CVF_026', 'minor', 'No candidates are offered for an unknown Conversation',
    'Verify nobody can be selected for a Conversation that does not exist.', `GetAddFollowerCandidates: Conversation ${INVALID.conversationId}, "${PEOPLE.byEnter.search}".`,
    'No candidates.', NEG),
  spacesOnly: tc('TC_CVF_027', 'minor', 'A search of spaces only does not search',
    'Verify blank input is ignored.', `${CONV} Search of three spaces.`, 'No search request and no results.', NEG),
  abandoned: tc('TC_CVF_028', 'normal', 'Closing the view during a search adds nobody',
    'Verify no ConversationFollow is created without a selection.', `${CONV} Search "${SEARCH.abandoned}", close the view.`,
    'No add request; the follower count and list are unchanged.', NEG),
};

module.exports = { MODULE, PEOPLE, SEARCH, TEXT, INVALID, SCENARIO, followerCases };
