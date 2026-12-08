// View Conversation (module COMM, use case 62361): the Conversation panel (#slideOutPanel) opened with the "Signals" button of a
// parent record (a Project in the sandbox, /Project/Edit/{id}). Locators were read from the live sandbox panel.
//   - Header: .star-btn[data-starred], the Follow / Unfollow radio toggle, close button .right-drawer__close[data-drawer-close].
//   - Title row: .conversation-title, .follower-count ("View followers"). Status row: .unread-indicator .unread-count "(n)" and
//     .mark-all-read-btn (disabled while nothing is unread). Floating #unreadMessagesBtn "n new messages".
//   - Messages: #conversationMessages (the scroll container). Pinned messages are listed first inside .pinned-section; the other
//     messages follow in the container. A card is .message-card[data-message-id][data-is-read="true|false"] with the extra classes
//     .pinned / .unread. A pinned card shows .pin-badge. A reply says "replied to <author>'s messages:" and has a .reply-excerpt
//     (.reply-excerpt-text); a root message says "wrote a comment:".
//   - Card menu (.message-menu-btn): .pin-message-btn[data-pinned] ("Pin to top" / "Unpin"), .mark-unread-message-btn, .edit-message-btn.
//   - Endpoints: POST /SignalCenter/TogglePin { messageID, isPinned }, /MarkMessageAsRead, /MarkMessageAsUnread { conversationID,
//     messageID }, /MarkAllAsRead { conversationID }, GET /GetConversation?conversationId= (the panel markup, HTML).
//   - The date created of a message is not in the markup; the message id grows with the creation time and is used as its order.
// Reuses the opening / composer / follow / star helpers of ConversationStarPage (same panel). No assertions here -- methods act
// or return values; specs assert.

const { ConversationStarPage } = require('./conversationStarPage');
const { CONVERSATION } = require('../../utils/constants');

const ENDPOINTS = {
  pin: '/SignalCenter/TogglePin',
  read: '/SignalCenter/MarkMessageAsRead',
  unread: '/SignalCenter/MarkMessageAsUnread',
  markAll: '/SignalCenter/MarkAllAsRead',
  conversation: '/SignalCenter/GetConversation',
};

/** Returns `html` with the element that starts at `startIdx` (an opening <div ...>) cut out / replaced by `replacement`. */
function replaceDivAt(html, startIdx, replacement) {
  const re = /<div\b|<\/div>/gi;
  re.lastIndex = startIdx;
  let depth = 0;
  let m;
  while ((m = re.exec(html))) {
    depth += m[0][1] === '/' ? -1 : 1;
    if (depth === 0) return html.slice(0, startIdx) + replacement + html.slice(m.index + m[0].length);
  }
  return html;
}

class ConversationViewPage extends ConversationStarPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    super(page);

    // ---- Header / title / status rows ------------------------------------
    this.closeButton = this.panel.locator('[data-drawer-close]');
    this.unreadIndicator = this.panel.locator('.unread-indicator');
    this.unreadCount = this.panel.locator('.unread-count');
    this.markAllButton = this.panel.locator('.mark-all-read-btn');
    this.unreadFloatingButton = this.panel.locator('#unreadMessagesBtn');
    this.composerAnchor = this.panel.locator('#messageComposer');

    // ---- Message list ----------------------------------------------------
    this.messageList = this.panel.locator('#conversationMessages');
    this.pinnedSection = this.panel.locator('.pinned-section');
    this.pinnedCards = this.pinnedSection.locator('.message-card');
    this.unpinnedCards = this.messageList.locator('.message-card:not(.pinned)');
    this.unreadCards = this.panel.locator('.message-card[data-is-read="false"]');
    this.replyCards = this.cards.filter({ has: this.page.locator('.reply-excerpt') });
    this.rootDescriptions = this.panel.locator('.message-description', { hasText: /wrote a comment/i });
    this.replyDescriptions = this.panel.locator('.message-description', { hasText: /replied to/i });
    this.pinBadges = this.panel.locator('.message-card .pin-badge');

    // ---- Signal Followers overlay (View Followers, MF-7; the use case itself is 62593) ------
    this.followersOverlay = page.locator('#slideOutPanel .followers-overlay');
    this.followersOverlayTitle = this.followersOverlay.locator('.followers-panel-body h5').first();
    this.followersOverlaySubtitle = this.followersOverlay.locator('.followers-subtitle');
    this.followersOverlayCount = this.followersOverlay.locator('#followersCount');
  }

  // ---- Opening -----------------------------------------------------------

  /**
   * Same as ConversationStarPage.openConversation, but waits for the "load" event before clicking Signals: a click made right after
   * the response arrives ("commit") is lost because the page script has not bound the button yet, and the panel then stays empty.
   */
  async openConversation(projectId = CONVERSATION.PARENT_PROJECT_ID) {
    const attempts = 2;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        await this.openRecord(`/Project/Edit/${projectId}`, { waitUntil: 'commit', timeout: 60_000 });
        await this.page.waitForLoadState('load', { timeout: 120_000 });
        await this.signalsButton.click({ timeout: 60_000 });
        await this.input.waitFor({ state: 'visible', timeout: 120_000 });
        await this.cards.first().or(this.emptyState).first().waitFor({ state: 'visible', timeout: 120_000 });
        return;
      } catch (e) {
        if (attempt === attempts) throw e;
      }
    }
  }

  // ---- Reading -----------------------------------------------------------

  /** Message ids of the pinned section, top to bottom. */
  async pinnedIds() {
    return this.pinnedCards.evaluateAll(els => els.map(e => Number(e.getAttribute('data-message-id'))));
  }

  /** Message ids of the unpinned messages, top to bottom. */
  async unpinnedIds() {
    return this.unpinnedCards.evaluateAll(els => els.map(e => Number(e.getAttribute('data-message-id'))));
  }

  /** All ids in the order they are shown (pinned first). */
  async displayedIds() {
    return this.cards.evaluateAll(els => els.map(e => Number(e.getAttribute('data-message-id'))));
  }

  /** Number in "Unread (n)". */
  async getUnreadCount() {
    return Number((await this.unreadCount.innerText()).replace(/\D/g, '') || 0);
  }

  async isRead(id) {
    return (await this.card(id).getAttribute('data-is-read')) === 'true';
  }

  async isPinned(id) {
    return (await this.card(id).getAttribute('class')).split(/\s+/).includes('pinned');
  }

  async getConversationIdFromPanel() {
    return Number(await this.panel.getAttribute('data-signal-conversation-id'));
  }

  /** Entity the composer is bound to: the parent record the Conversation belongs to. */
  async getEntityBinding() {
    return {
      entityIDF: await this.composerAnchor.getAttribute('data-entity-idf'),
      entityRecordID: await this.composerAnchor.getAttribute('data-entity-record-id'),
    };
  }

  /** Is the keyboard focus (document.activeElement) inside the Conversation panel? */
  async focusInsidePanel() {
    return this.page.evaluate(() => !!document.activeElement?.closest('#slideOutPanel'));
  }

  // ---- Making sure there is something to look at ---------------------------

  /** Posts messages until the Conversation lists at least `count`; returns the ids posted by this call. */
  async ensureMessages(count, label = 'ATL view') {
    const posted = [];
    let n = await this.getMessageCount();
    while (n < count) {
      const id = await this.post(`${label} ${Date.now()}-${n}`);
      if (!id) throw new Error('A message could not be posted while preparing the Conversation');
      posted.push(id);
      n = await this.getMessageCount();
    }
    return posted;
  }

  // ---- Acting --------------------------------------------------------------

  /** Waits for a request of the page to `endpoint`; resolves with { status, request, body } (null when none was seen in time). */
  watch(endpoint, timeout = 10_000) {
    return this.page.waitForResponse(r => r.url().includes(endpoint) && ['POST', 'GET'].includes(r.request().method()), { timeout })
      .then(async r => ({ status: r.status(), request: r.request().postDataJSON?.() ?? null, body: await r.json().catch(() => null) }))
      .catch(() => null);
  }

  /** Counts the requests sent to `endpoint` while `action` runs. */
  async countRequests(endpoint, action) {
    let n = 0;
    const onRequest = r => { if (r.url().includes(endpoint)) n += 1; };
    this.page.on('request', onRequest);
    try { await action(); } finally { this.page.off('request', onRequest); }
    return n;
  }

  async openMenu(id) {
    await this.click(this.menuButton(id));
  }

  /** Pins the message through its menu; returns the TogglePin response (null when nothing was sent). */
  async pin(id) {
    return this.togglePin(id, true);
  }

  /** Unpins the message through its menu; returns the TogglePin response (null when nothing was sent). */
  async unpin(id) {
    return this.togglePin(id, false);
  }

  async togglePin(id, pinned) {
    const sent = this.page.waitForResponse(
      r => r.url().includes(ENDPOINTS.pin) && r.request().postDataJSON?.()?.isPinned === pinned, { timeout: 15_000 }).catch(() => null);
    await this.openMenu(id);
    await this.click(this.card(id).locator('.pin-message-btn'));
    const response = await sent;
    if (!response) return null;
    return { status: response.status(), request: response.request().postDataJSON(), body: await response.json().catch(() => null) };
  }

  /** Brings the message to the wanted pinned state (no-op when it already is) and waits until the panel shows it. */
  async setPinned(id, pinned) {
    if ((await this.isPinned(id)) === pinned) return;
    await this.togglePin(id, pinned);
    await this.page.waitForFunction(
      ([mid, want]) => !!document.querySelector(`#slideOutPanel .message-card[data-message-id="${mid}"]`)?.classList.contains('pinned') === want,
      [id, pinned], { timeout: 20_000 });
  }

  /** Marks one message unread through its menu and waits for it to show as unread. */
  async markUnread(id) {
    await this.openMenu(id);
    await this.click(this.card(id).locator('.mark-unread-message-btn'));
    await this.page.waitForFunction(
      mid => document.querySelector(`#slideOutPanel .message-card[data-message-id="${mid}"]`)?.getAttribute('data-is-read') === 'false',
      id, { timeout: 20_000 });
  }

  /** Clicks "Mark all as read"; returns the MarkAllAsRead response (null when nothing was sent). */
  async markAllRead() {
    const sent = this.page.waitForResponse(r => r.url().includes(ENDPOINTS.markAll), { timeout: 15_000 }).catch(() => null);
    await this.click(this.markAllButton);
    const response = await sent;
    if (!response) return null;
    return { status: response.status(), request: response.request().postDataJSON(), body: await response.json().catch(() => null) };
  }

  /** Scrolls the message list to its end (or its start) like a user and waits a moment for lazy loading. */
  async scrollList(to = 'end') {
    await this.messageList.evaluate((el, dir) => {   // the list grows with its messages; the drawer body (or the list) scrolls
      for (const box of [el, el.closest('.right-drawer__body')]) if (box) box.scrollTop = dir === 'end' ? box.scrollHeight : 0;
    }, to);
    await this.page.waitForTimeout(1_500);
  }

  async getScrollTop() {
    return this.messageList.evaluate(el => Math.round(el.scrollTop + (el.closest('.right-drawer__body')?.scrollTop || 0)));
  }

  /** Selects the follower count (View Followers); waits for the Signal Followers overlay. */
  async openFollowersPanel() {
    await this.click(this.followersButton);
    await this.followersOverlay.waitFor({ state: 'visible', timeout: 30_000 });
  }

  /** Closes the panel with the X control and waits until it is no longer open. */
  async close() {
    await this.click(this.closeButton);
    await this.panel.waitFor({ state: 'detached', timeout: 10_000 });
  }

  // ---- Network control -----------------------------------------------------

  /** Makes every request to `endpoint` fail at the network level until the returned function is called. */
  async failRequests(endpoint) {
    const matcher = url => url.pathname.toLowerCase().includes(endpoint.toLowerCase());
    await this.page.route(matcher, route => route.abort('failed'));
    return () => this.page.unroute(matcher);
  }

  /** Serves the panel markup (GetConversation) through `transform(html)`, e.g. to show a Conversation without messages. */
  async transformConversation(transform) {
    const matcher = url => url.pathname.toLowerCase() === ENDPOINTS.conversation.toLowerCase();   // not GetConversationForEntity
    await this.page.route(matcher, async route => {
      const response = await route.fetch();
      const headers = { ...response.headers() };
      delete headers['content-encoding'];   // the body is served as plain text
      delete headers['content-length'];
      await route.fulfill({ status: response.status(), headers, body: transform(await response.text()) });
    });
    return () => this.page.unroute(matcher);
  }

  /** transformConversation helper: the same panel with no message cards (shows the empty state of the list). */
  static withoutMessages(html) {
    const marker = '<div class="conversation-messages" id="conversationMessages">';
    const start = html.indexOf(marker);
    if (start < 0) return html;
    const empty = `${marker}<div class="empty-state d-flex flex-column align-items-center"><h6 class="mb-5 text-white-100 fw-normal">Looks a little quiet here. Send a message to get things started.</h6></div></div>`;
    return replaceDivAt(html, start, empty);
  }

  /** transformConversation helper: the same panel with the .reply-excerpt blocks removed (a reply stored without an excerpt). */
  static withoutReplyExcerpts(html) {
    let out = html;
    let idx = out.indexOf('<div class="reply-excerpt">');
    while (idx >= 0) {
      out = replaceDivAt(out, idx, '');
      idx = out.indexOf('<div class="reply-excerpt">');
    }
    return out;
  }
}

module.exports = { ConversationViewPage, ENDPOINTS };
