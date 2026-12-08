/**
 * Apply Notification Governance (use case 62657, module COMM). Domain use case: the governance decision (duplicate suppression,
 * PersonWindow / PersonBurst / TenantWindow rate limits, Emitted / Suppressed state, NotificationMessageReady, summary notifications)
 * runs server side and has no screen. These cases cover what the browser exposes of it: the notification intent's input (the mention
 * rows of a Conversation message, Signal Center only) and BR-1 / BR-2 -- persistence is unconditional and a repeated view of the same
 * intent never creates a second record. Case ids are TC_GOV_nn; `description` names the step / rule covered.
 * People / handles come from testData/conversationMessageData.js (same .env overrides).
 */
const { DATA, text } = require('./conversationMessageData');

const MODULE = 'Notification Governance';
const BURST_SIZE = 6;

const cases = {
  distinctIntents: { id: 'TC_GOV_001', name: 'Two messages mentioning the same person are two distinct notification intents', description: 'BR-1, Appendix A (ConversationMessageMention:{ConversationMessageID}): post two messages that mention the same person.', condition: 'Conversation panel open.', expected: 'Each message is saved with its own mention of the person (different message ids).', severity: 'critical' },
  reopenNoDuplicate: { id: 'TC_GOV_002', name: 'Reopening the Conversation does not duplicate a message or its mention', description: 'BR-2 (idempotent boundary): post a mention, reload the parent record, reopen the Conversation.', condition: 'Conversation panel open.', expected: 'The message is listed exactly once, with the person mentioned exactly once.', severity: 'critical' },
  burstPersisted: { id: 'TC_GOV_003', name: `A burst of ${BURST_SIZE} mentions of one person is saved in full`, description: 'BR-1 (unconditional persistence): post several mentions of the same person in a row; governance may only suppress delivery, never persistence.', condition: 'Conversation panel open.', expected: `All ${BURST_SIZE} messages are listed with the person mentioned and no error is shown.`, severity: 'critical' },
  burstPersistedAfterReload: { id: 'TC_GOV_004', name: 'The burst is still complete after the Conversation is reopened', description: 'BR-1, BR-2: reopen the Conversation after the burst.', condition: 'Burst of TC_GOV_003 posted.', expected: `The ${BURST_SIZE} messages are listed once each.` },
  burstNoErrorFeedback: { id: 'TC_GOV_005', name: 'Suppression is silent for the author: no alert is raised while posting a burst', description: 'BR-4: a suppressed notification is only a state of the NotificationMessage, not a message to the author.', condition: 'Conversation panel open.', expected: 'No alert or toast is shown while posting the burst.' },
  mentionedCountStable: { id: 'TC_GOV_006', name: "The author's Signal Center Mentioned count is not changed by mentioning others in a burst", description: "MF-1 step 4 (the target is the mentioned person only): post a burst mentioning another person, compare the author's counts.", condition: 'Signal Center and Conversation available.', expected: "The author's Mentioned count is the same before and after." },
};

const notAutomated = {
  duplicateSuppression: { id: 'TC_GOV_007', name: 'A duplicate intent (same person, Scenario, LogicalEventKey) is persisted as Suppressed and linked to the original', description: 'BR-5, MF-1 step 2: needs to call the use case twice with one key; the UI always creates a new message id.', expected: 'One Emitted message, the duplicate Suppressed with a link to the original.' },
  personWindow: { id: 'TC_GOV_008', name: 'PersonWindow limit exceeded suppresses the next intent and opens a RateLimitWindow', description: 'BR-8, MF-1 steps 3-4: needs the threshold from 62655 and database access to read NotificationMessage / RateLimitWindow.', expected: 'RateLimitWindow created (isActive = 1) and the intent saved as Suppressed.' },
  personBurst: { id: 'TC_GOV_009', name: 'PersonBurst limit exceeded suppresses the intent', description: 'BR-8: same as above for PersonBurst.', expected: 'RateLimitWindow of type PersonBurst created.' },
  tenantWindow: { id: 'TC_GOV_010', name: 'TenantWindow limit exceeded suppresses intents for every person', description: 'BR-8: needs tenant-wide volume and database access.', expected: 'RateLimitWindow with a null target created.' },
  prevailingConstraint: { id: 'TC_GOV_011', name: 'When several limits are exceeded the longest window prevails', description: 'BR-9: needs controlled settings and database access.', expected: 'The summary uses the Scenario of the longest-duration window.' },
  summary: { id: 'TC_GOV_012', name: 'One summary notification is created when a rate-limit window expires', description: 'BR-6, MF-2: needs the window to expire (a scheduled process) and a second user to read the summary.', expected: 'Exactly one summary per person, per type, per window; it is not rate limited.' },
  triggerIdempotency: { id: 'TC_GOV_013', name: 'NotificationMessageReady is emitted once per NotificationMessageID', description: 'BR-7: the INTG.Trigger table is not visible in the UI.', expected: 'No duplicate trigger on retry.' },
  statesOnly: { id: 'TC_GOV_014', name: 'Every NotificationMessage is Emitted or Suppressed, never another state', description: 'BR-3: database check.', expected: 'Only two states exist.' },
};

module.exports = { MODULE, DATA, text, BURST_SIZE, cases, notAutomated };
