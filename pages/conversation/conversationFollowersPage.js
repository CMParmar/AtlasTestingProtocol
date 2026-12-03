// View & Add Conversation Followers (spec 62593, module COMM): the "Signal Followers" overlay of the Conversation panel.
// Opened from the follower count of the Conversation header (.follower-count[data-open-followers-panel], title "View followers",
// data-conversation-id / data-display-name). Sandbox (observed, js/signal-center.js):
//   - GET /SignalCenter/GetFollowersPanel?conversationId=&displayName= -> the overlay (.followers-overlay, appended to
//     #slideOutPanel): "Signal Followers", subtitle (.followers-subtitle = "Project: <name>"), "Followers (<#followersCount>)",
//     list #followersList (.follower-item: .follower-avatar initials + name; "No followers yet." when empty), close
//     [data-followers-close], "Add New Follower" #addFollowerBtn[data-expanded] which shows #addFollowerSearch.
//   - then GET /SignalCenter/GetFollowers?conversationId= -> { success, errorMessage, displayName, followers: [{ conversationParticipantID,
//     personID, displayName, initials, handle }] } re-renders the list and binds the panel events ("Conversation not found." for
//     an unknown id).
//   - Search #followerSearchInput ("Search by @handle"): from 2 trimmed characters, 300 ms debounce, GET
//     /SignalCenter/GetAddFollowerCandidates?conversationId=&searchText= -> { success, candidates: [...same shape] } (name or
//     handle, any case; current followers excluded). Results #followerSearchResults: .follower-search-item[data-participant-id]
//     or .follower-search-no-results "No user found. Try adjusting your search or check the spelling.". The first result is
//     highlighted; ArrowDown / ArrowUp move it, Enter adds it, a click adds the clicked one.
//   - Add: POST /SignalCenter/AddFollower { conversationID, conversationParticipantID } (JSON, RequestVerificationToken) ->
//     { success, addedSelf, errorMessage }; success: toast "Follower added successfully.", the overlay is reloaded, the header
//     count + 1 and, when the user added themselves, the Follow toggle is switched on. Failure: error toast (errorMessage).
// Reuses ConversationFollowPage (opening the Conversation through the parent's "Signals" button, Follow toggle, count).
// No assertions here -- methods act or return values; specs assert.

const { ConversationFollowPage } = require('./conversationFollowPage');

const URLS = {
  panel: /\/SignalCenter\/GetFollowersPanel/i,
  followers: /\/SignalCenter\/GetFollowers\?/i,
  candidates: /\/SignalCenter\/GetAddFollowerCandidates/i,
  add: /\/SignalCenter\/AddFollower/i,
};

const clean = t => (t || '').replace(/\s+/g, ' ').trim();

class ConversationFollowersPage extends ConversationFollowPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    super(page);
    this.followersOpener = this.panel.locator('.follower-count[data-open-followers-panel], .follower-count').first();
    this.overlay = page.locator('#slideOutPanel .followers-overlay');
    this.overlayTitle = this.overlay.locator('.followers-panel-body h5').first();
    this.overlaySubtitle = this.overlay.locator('.followers-subtitle');
    this.overlayCount = this.overlay.locator('#followersCount');
    this.followerItems = this.overlay.locator('#followersList .follower-item');
    this.followerList = this.overlay.locator('#followersList');
    this.closeFollowersButton = this.overlay.locator('[data-followers-close]');
    this.addFollowerButton = this.overlay.locator('#addFollowerBtn');
    this.searchSection = this.overlay.locator('#addFollowerSearch');
    this.searchInput = this.overlay.locator('#followerSearchInput');
    this.results = this.overlay.locator('#followerSearchResults');
    this.resultItems = this.results.locator('.follower-search-item');
    this.noResults = this.results.locator('.follower-search-no-results');
    this.toasts = page.locator('.toast-message').filter({ visible: true });
    this.userName = page.locator('#userMenu .user-name').first();
  }

  // ---- Conversation ------------------------------------------------------

  async currentUser() {
    return clean(await this.userName.textContent().catch(() => ''));
  }

  /** Id of the open Conversation (data-conversation-id of the follower count). */
  async conversationId() {
    return Number(await this.followersOpener.getAttribute('data-conversation-id'));
  }

  /** Display name of the Conversation ("Project: <name>"). */
  async conversationName() {
    return clean(await this.followersOpener.getAttribute('data-display-name'));
  }

  // ---- Followers view (MF-1) ---------------------------------------------

  /** Clicks the follower count and waits for the overlay and its follower list (GetFollowers binds the panel events). */
  async openFollowers() {
    const loaded = this.page.waitForResponse(r => URLS.followers.test(r.url()), { timeout: 60_000 });
    await this.followersOpener.click();
    const response = await loaded;
    await this.overlay.waitFor({ state: 'visible', timeout: 30_000 });
    await this.page.waitForTimeout(300);   // the list is re-rendered from the response
    return response.json().catch(() => null);
  }

  /** What the Followers view shows: { title, subtitle, count, names, initials, empty }. */
  async followersView() {
    const items = await this.followerItems.evaluateAll(els => els.map(e => ({
      initials: (e.querySelector('.follower-avatar') || {}).textContent || '',
      name: (e.querySelector('span') || {}).textContent || '',
    })));
    return {
      title: clean(await this.overlayTitle.textContent().catch(() => '')),
      subtitle: clean(await this.overlaySubtitle.textContent().catch(() => '')),
      count: Number(clean(await this.overlayCount.textContent().catch(() => '')) || NaN),
      names: items.map(i => clean(i.name)),
      initials: items.map(i => clean(i.initials)),
      empty: /no followers yet/i.test(await this.followerList.textContent().catch(() => '')),
    };
  }

  /**
   * Closes the Followers view. With text in the search box the panel counts as changed and the app asks first
   * (#dirtyRecordWarningModal "Unsaved Changes"): "Continue Without Saving" (data-action="continue") is chosen.
   * Returns true when that prompt was shown.
   */
  async closeFollowers() {
    await this.closeFollowersButton.click();
    const prompted = await this.dirtyModal.waitFor({ state: 'visible', timeout: 2_000 }).then(() => true, () => false);
    if (prompted) {
      await this.dirtyModal.locator('.modal-footer [data-action="continue"]').click();
      await this.dirtyModal.waitFor({ state: 'hidden', timeout: 15_000 });
    }
    await this.overlay.waitFor({ state: 'detached', timeout: 15_000 });
    return prompted;
  }

  // ---- Add Follower (MF-2 / MF-3) ------------------------------------------

  /** "Add New Follower": shows the search box (no-op when it is already shown). */
  async openAddFollower() {
    if ((await this.addFollowerButton.getAttribute('data-expanded')) !== 'true') await this.addFollowerButton.click();
    await this.searchInput.waitFor({ state: 'visible', timeout: 15_000 });
  }

  /**
   * Types `text` into the search box. From 2 trimmed characters waits for the candidates request and the rendered results.
   * Returns { requested, candidates (server JSON), names, ids, noResults }.
   */
  async search(text) {
    const searched = text.trim().length >= 2;
    const response = searched
      ? this.page.waitForResponse(r => URLS.candidates.test(r.url()) && new URL(r.url()).searchParams.get('searchText') === text.trim(), { timeout: 30_000 })
      : null;
    let requested = false;
    const onRequest = r => { if (URLS.candidates.test(r.url())) requested = true; };
    this.page.on('request', onRequest);
    try {
      await this.searchInput.fill(text);
      let json = null;
      if (response) {
        json = await (await response).json().catch(() => null);
        await this.resultItems.first().or(this.noResults).waitFor({ state: 'visible', timeout: 15_000 });
      } else {
        await this.page.waitForTimeout(1_500);
      }
      return { requested, candidates: (json && json.candidates) || [], ...(await this.shownResults()) };
    } finally {
      this.page.off('request', onRequest);
    }
  }

  /** The rendered results: { names, ids, highlighted, noResults }. */
  async shownResults() {
    const items = await this.resultItems.evaluateAll(els => els.map(e => ({
      id: e.getAttribute('data-participant-id'), name: (e.querySelector('span') || {}).textContent || '', highlighted: e.classList.contains('highlighted'),
    })));
    return {
      names: items.map(i => clean(i.name)),
      ids: items.map(i => i.id),
      highlighted: (items.find(i => i.highlighted) || {}).name ? clean(items.find(i => i.highlighted).name) : '',
      noResults: clean(await this.noResults.textContent().catch(() => '')),
    };
  }

  /** Waits for the AddFollower POST started by `action` and the reloaded follower list. Returns { status, body, toast }. */
  async whileAdding(action) {
    const posted = this.page.waitForResponse(r => r.request().method() === 'POST' && URLS.add.test(r.url()), { timeout: 30_000 });
    const reloaded = this.page.waitForResponse(r => URLS.followers.test(r.url()), { timeout: 45_000 }).catch(() => null);
    await action();
    const response = await posted;
    const body = await response.json().catch(() => null);
    if (body && body.success) {
      await reloaded;
      await this.overlay.waitFor({ state: 'visible', timeout: 15_000 });
      await this.page.waitForTimeout(300);
    }
    const toast = clean(await this.toasts.last().textContent({ timeout: 10_000 }).catch(() => ''));
    return { status: response.status(), request: response.request().postDataJSON(), body, toast };
  }

  /** Clicks the result named `name`. */
  async addByClick(name) {
    return this.whileAdding(() => this.resultItems.filter({ hasText: name }).first().click());
  }

  /** Enter in the search box: adds the highlighted result. */
  async addByEnter() {
    return this.whileAdding(() => this.searchInput.press('Enter'));
  }

  // ---- Server reads / requests (same endpoints the page calls) -------------

  async getFollowers(conversationId) {
    const r = await this.page.request.get(`/SignalCenter/GetFollowers?conversationId=${encodeURIComponent(conversationId)}`);
    return { status: r.status(), ...((await r.json().catch(() => null)) || {}) };
  }

  async getCandidates(conversationId, searchText) {
    const r = await this.page.request.get(`/SignalCenter/GetAddFollowerCandidates?conversationId=${encodeURIComponent(conversationId)}&searchText=${encodeURIComponent(searchText)}`);
    return { status: r.status(), ...((await r.json().catch(() => null)) || {}) };
  }

  /** POST /SignalCenter/AddFollower from the page (antiforgery token of the page), as the panel sends it. */
  async postAddFollower(conversationId, participantId) {
    return this.page.evaluate(async ([cid, pid]) => {
      const token = document.querySelector('input[name="__RequestVerificationToken"]')?.value
        || document.querySelector('meta[name="RequestVerificationToken"], meta[name="csrf-token"]')?.content || '';
      const r = await fetch('/SignalCenter/AddFollower', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', RequestVerificationToken: token },
        body: JSON.stringify({ conversationID: cid, conversationParticipantID: pid }),
      });
      const text = await r.text();
      let body = null;
      try { body = JSON.parse(text); } catch { /* not JSON */ }
      return { status: r.status, body, text: body ? '' : text.slice(0, 300) };
    }, [conversationId, participantId]);
  }
}

module.exports = { ConversationFollowersPage, FOLLOWER_URLS: URLS };
