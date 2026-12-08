// Apply Notification Governance (62657, module COMM): the decision point is server side (rate limits, duplicate suppression,
// NotificationMessage state, NotificationMessageReady) and has no UI. What the browser CAN observe is the notification INTENT's input
// and the "unconditional persistence" rule (BR-1): every message that mentions a person is saved with its own mention row, whatever
// governance later decides about delivery. This page object adds only the helpers for that; all locators come from
// NotifyUserPage / ConversationMessagePage (already confirmed in the sandbox).
// No assertions here -- methods act or return values; specs assert.

const { NotifyUserPage } = require('./notifyUserPage');

class NotificationGovernancePage extends NotifyUserPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    super(page);
  }

  /** Posts `count` messages that each mention `person`; returns [{ id, text, handles }] in posting order. */
  async postMentions(person, count, makeText) {
    const posted = [];
    for (let i = 1; i <= count; i++) {
      const text = `${makeText(i)} @${person.handle}`;
      const { id, handles } = await this.postAndReadMentions(text);
      posted.push({ id, text, handles });
    }
    return posted;
  }

  /** Reloads the parent record, reopens the Conversation and returns the ids of the message cards listed. */
  async reopenAndListMessageIds() {
    await this.openConversation();
    return this.panel.locator('.message-card[data-message-id]').evaluateAll(els => els.map(e => e.getAttribute('data-message-id')));
  }
}

module.exports = { NotificationGovernancePage };
