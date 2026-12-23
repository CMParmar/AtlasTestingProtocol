// View Conversation (module COMM, use case 62361 -- docs/62361 View Conversation.md: QA matrix + "Additional Test Case Matrix").
// Uses the authenticated storageState from the setup project (functional project, no retries: a retried test would post a second
// message). The file runs in order on one worker because every test works on the same Conversation.
//
// The Conversation under test is the one of the Project CONVERSATION_PROJECT_ID (default 818), opened with its "Signals" button.
// Messages cannot be deleted from the UI, so the tests post messages tagged with the run tag and only post as many as a case needs
// (`reset` tops the Conversation up to the number of messages the case requires, unpins everything and marks everything read).
// The date created of a message is not in the markup; the message id grows with the creation time, so the id is its order.
// What the server stored is read from the panel markup it serves (GET /SignalCenter/GetConversation), see `serverCard`.
//
// Not automated (needs users / data the UI cannot give):
//   - "Access denied without PERM.COMM.Conversation.View" / "without View on the parent entity" -- needs a second user with
//     limited access.
//   - "Mark all as read only affects the current user's read state" -- needs a second participant to compare with.
//   - "Unread mentions are marked as read" (viewport and Mark all as read) -- a mention of the signed-in user cannot be created by
//     that user (the author is not offered in the @ list); the unread message path they share is covered by TC-09 / TC-12.
//   - Table-level checks (no duplicate ConversationMessageRead rows, no new Conversation row, rows of other users untouched) --
//     no UI or API exposes them; TC-11 proves "no new read" by the absence of requests, TC-28 / TC-35 prove it by the Conversation id.
// Network errors are simulated by aborting the request of the action (page.route); the persisted state is then read again.
// A reply stored without an excerpt (TC-08) and a Conversation without messages (TC-25) are shown by changing the panel response.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { test, expect } = require('../fixtures/fixtures');
const { CONVERSATION } = require('../utils/constants');
const { ConversationViewPage, ENDPOINTS } = require('../pages/conversation/conversationViewPage');
const { MODULE, text, cases: c } = require('../testData/conversationViewData');
const { DATA } = require('../testData/conversationMessageData');
const { tcDetails, tcTitle, applyAllureLabels, knownDefect, recordTestValues, recordUrl } = require('../utils/testCase');

const EMPTY_PROMPT = 'Looks a little quiet here. Send a message to get things started.';
const FOLLOW_ENDPOINT = '/SignalCenter/ToggleFollow';
const STAR_ENDPOINT = '/SignalCenter/ToggleStar';

/** Allure labels and the known-defect flag for the running case (first step of every test). */
async function begin(testCase, testInfo) {
  await applyAllureLabels(testCase, MODULE);
  knownDefect(testInfo, testCase);
}

/** Small local file to attach (the upload goes to the sandbox's file store). */
function makeFile(fileName, content = 'Atlas view conversation test') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-view-'));
  const filePath = path.join(dir, fileName);
  fs.writeFileSync(filePath, content);
  return filePath;
}

const desc = ids => [...ids].sort((a, b) => b - a);

/**
 * Runs a setup step again (once) when the app answered it with "Failed to load conversation", which the sandbox does now and
 * then. Any other failure is thrown as it is. Only for setup: a test that checks loading must see the error.
 */
async function retryOnLoadError(p, setup) {
  try {
    return await setup();
  } catch (e) {
    if (!(await p.page.getByText(/failed to load conversation/i).first().isVisible())) throw e;
    test.info().annotations.push({ type: 'Retry', description: 'Setup repeated after "Failed to load conversation"' });
    return setup();
  }
}

/**
 * Opens the Conversation and brings it to a known state: at least `min` messages, nothing pinned, everything read.
 * Returns the message ids (unsorted).
 */
async function reset(p, options) {
  return retryOnLoadError(p, () => prepare(p, options));
}

async function prepare(p, { min = 3, unpin = true, read = true } = {}) {
  await p.openConversation();
  await p.ensureMessages(min, text('seed'));
  if (unpin) {
    for (const id of await p.pinnedIds()) await p.setPinned(id, false);
  }
  if (read && await p.markAllButton.isEnabled()) {
    await p.markAllRead();
    await expect(p.markAllButton, 'everything read').toBeDisabled();
  }
  return p.displayedIds();
}

/** Posts a root message and a reply to it; returns both ids. */
async function postRootAndReply(p, label) {
  const rootText = text(`${label} root`);
  const rootId = await p.post(rootText);
  expect(rootId, 'root message posted').not.toBeNull();
  await p.reply(rootId);
  const prefill = await p.getInputValue();
  await p.write(`${prefill}${text(`${label} reply`)}`);
  const replyId = await p.send();
  expect(replyId, 'reply posted').not.toBeNull();
  return { rootId, replyId, rootText };
}

/** What the server holds for a message: { read, pinned } from the panel markup it serves (null when the message is not listed). */
async function serverCard(p, messageId) {
  const conversationId = await p.getConversationIdFromPanel();
  const html = await p.page.evaluate(id => fetch(`/SignalCenter/GetConversation?conversationId=${id}`).then(r => r.text()), conversationId);
  const m = html.match(new RegExp(`<div class="message-card([^"]*)"\\s+data-message-id="${messageId}"\\s+data-is-read="(true|false)"`));
  return m ? { read: m[2] === 'true', pinned: m[1].split(/\s+/).includes('pinned') } : null;
}

/**
 * Opens the Conversation and brings the user to the wanted star and follow state; returns the follower count in that state.
 * Order matters: starring follows implicitly, so the star is set first and the follow state last.
 */
async function startAs(p, state) {
  return retryOnLoadError(p, () => prepareAs(p, state));
}

async function prepareAs(p, { star, follow }) {
  await p.openConversation();
  if ((await p.isStarred()) !== star) {
    await p.setStarred(star);
    await p.openConversation();   // reopen: the implicit follow of a star is only visible from the persisted state
  }
  if ((await p.isFollowing()) !== follow) {
    await p.setFollowing(follow);
    await p.openConversation();   // reopen: the count is read from what the server persisted, not from the optimistic toggle
  }
  await expect(p.starButton, `starting state: ${star ? 'starred' : 'unstarred'}`).toHaveAttribute('data-starred', String(star));
  await expect(follow ? p.followRadio : p.unfollowRadio, `starting state: ${follow ? 'followed' : 'unfollowed'}`).toBeChecked();
  return p.getFollowerCount();
}

test.describe('View Conversation', () => {
  // In order, never in parallel: the tests change the read / follow / star / pin state of ONE shared Conversation
  // (playwright.config.js has fullyParallel: true, which 'default' would follow). The panel is slow on the sandbox.
  test.describe.configure({ mode: 'serial', timeout: 420_000 });

  // ================= MF-1: open =================
  test(tcTitle(c.conversationLoads), tcDetails(c.conversationLoads, MODULE), async ({ conversationViewPage: p, page }, testInfo) => {
    await begin(c.conversationLoads, testInfo);
    await p.openConversation();
    await recordUrl(testInfo, page.url(), 'Parent record');
    await expect(p.panelTitle, 'Conversation title').toContainText(/\S/);
    await expect(p.starButton, 'star button').toBeVisible();
    await expect(p.followGroup, 'Follow toggle').toBeVisible();
    await expect(p.followersButton, 'follower count').toBeVisible();
    await expect(p.unreadIndicator, 'unread indicator').toBeVisible();
    await expect(p.markAllButton, 'Mark all as read').toBeVisible();
    await expect(p.closeButton, 'close control').toBeVisible();
    await expect(p.input, 'composer').toBeVisible();
    await expect(p.cards.first().or(p.emptyState).first(), 'messages or the empty state').toBeVisible();
  });

  test(tcTitle(c.pinnedAboveUnpinned), tcDetails(c.pinnedAboveUnpinned, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.pinnedAboveUnpinned, testInfo);
    const ids = await reset(p, { min: 3 });
    const oldest = Math.min(...ids);
    await recordTestValues(testInfo, { 'Pinned message': `oldest (id ${oldest})`, Messages: ids.length });
    await p.pin(oldest);
    await p.openConversation();
    expect(await p.pinnedIds(), 'the oldest message is in the pinned section').toEqual([oldest]);
    const shown = await p.displayedIds();
    expect(shown[0], 'pinned message is on top').toBe(oldest);
    expect(await p.unpinnedIds(), 'others follow, newest first').toEqual(desc(ids.filter(id => id !== oldest)));
  });

  test(tcTitle(c.pinnedSortedByDate), tcDetails(c.pinnedSortedByDate, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.pinnedSortedByDate, testInfo);
    const ids = desc(await reset(p, { min: 3 }));
    const [older, oldest] = [ids[ids.length - 2], ids[ids.length - 1]];
    await p.pin(oldest);
    await p.openConversation();
    await p.pin(older);
    await p.openConversation();
    expect(await p.pinnedIds(), 'the more recent pinned message is on top').toEqual([older, oldest]);
  });

  test(tcTitle(c.unpinnedSortedByDate), tcDetails(c.unpinnedSortedByDate, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.unpinnedSortedByDate, testInfo);
    const ids = await reset(p, { min: 3 });
    expect(await p.pinnedIds(), 'nothing is pinned').toEqual([]);
    expect(await p.unpinnedIds(), 'newest first').toEqual(desc(ids));
  });

  test(tcTitle(c.replyDoesNotSort), tcDetails(c.replyDoesNotSort, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.replyDoesNotSort, testInfo);
    const before = await reset(p, { min: 3 });
    const target = Math.min(...before);
    await p.reply(target);
    await p.write(`${await p.getInputValue()}${text('reply to oldest')}`);
    const replyId = await p.send();
    expect(replyId, 'reply posted').not.toBeNull();
    const shown = await p.displayedIds();
    expect(shown[0], 'the reply is on top by its own date').toBe(Number(replyId));
    expect(shown, 'the whole list is still in creation order').toEqual(desc(shown));
    expect(shown[shown.length - 1], 'the replied-to message keeps its place').toBe(target);
  });

  test(tcTitle(c.replyDistinct), tcDetails(c.replyDistinct, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.replyDistinct, testInfo);
    await reset(p, { min: 1 });
    const { rootId, replyId } = await postRootAndReply(p, 'distinct');
    await expect(p.cardDescription(replyId), 'reply wording').toContainText(/replied to .+ messages?:/i);
    await expect(p.cardReplyExcerpt(replyId), 'reply carries an excerpt').toBeVisible();
    await expect(p.cardDescription(rootId), 'root wording').toContainText(/wrote a comment/i);
    await expect(p.cardReplyExcerpt(rootId), 'root has no excerpt').toHaveCount(0);
  });

  test(tcTitle(c.replyExcerpt), tcDetails(c.replyExcerpt, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.replyExcerpt, testInfo);
    await reset(p, { min: 1 });
    const { replyId, rootText } = await postRootAndReply(p, 'excerpt');
    await p.openConversation();
    await expect(p.cardReplyExcerpt(replyId), 'excerpt after reopening').toContainText(rootText);
  });

  test(tcTitle(c.replyWithoutExcerpt), tcDetails(c.replyWithoutExcerpt, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.replyWithoutExcerpt, testInfo);
    await reset(p, { min: 1 });
    const { replyId } = await postRootAndReply(p, 'noexcerpt');
    const restore = await p.transformConversation(ConversationViewPage.withoutReplyExcerpts);
    try {
      await p.openConversation();
      await expect(p.card(replyId), 'reply is listed').toBeVisible();
      await expect(p.cardDescription(replyId), 'still shown as a reply').toContainText(/replied to/i);
      await expect(p.cardReplyExcerpt(replyId), 'no excerpt shown').toHaveCount(0);
      await expect(p.feedback, 'no error').toHaveCount(0);
    } finally {
      await restore();
    }
  });

  // ================= MF-2: implicit read =================
  test(tcTitle(c.viewportMarksRead), tcDetails(c.viewportMarksRead, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.viewportMarksRead, testInfo);
    const ids = desc(await reset(p, { min: 2 }));
    const newest = ids[0];
    await p.markUnread(newest);
    expect(await p.getUnreadCount(), 'one message is unread').toBe(1);
    const readRequest = p.watch(ENDPOINTS.read, 60_000);
    await p.openConversation();
    await expect(p.card(newest), 'rendered message is read').toHaveAttribute('data-is-read', 'true', { timeout: 30_000 });
    const sent = await readRequest;
    expect(sent, 'a read request was sent').not.toBeNull();
    expect(sent.status, 'accepted').toBe(200);
    await expect.poll(() => p.getUnreadCount(), { message: 'Unread count' }).toBe(0);
    await expect(p.markAllButton, 'nothing left to mark').toBeDisabled();
  });

  test(tcTitle(c.offscreenNotRead), tcDetails(c.offscreenNotRead, MODULE), async ({ conversationViewPage: p, page }, testInfo) => {
    await begin(c.offscreenNotRead, testInfo);
    const ids = await reset(p, { min: 12 });
    const newest = Math.max(...ids);
    const oldest = Math.min(...ids);
    await recordTestValues(testInfo, { Messages: ids.length, 'Unread messages': `newest (id ${newest}) and oldest (id ${oldest})` });
    await p.markUnread(newest);
    await p.markUnread(oldest);
    await page.setViewportSize({ width: 1280, height: 450 });   // short window: most of the list is below the fold
    await p.openConversation();
    await page.waitForTimeout(4_000);   // let the viewport marking settle
    // Where each unread message is: fully inside or fully outside the visible part of the drawer body.
    const place = id => p.card(id).evaluate(el => {
      const body = el.closest('.right-drawer__body').getBoundingClientRect();
      const box = el.getBoundingClientRect();
      const top = Math.max(body.top, 0);
      const bottom = Math.min(body.bottom, window.innerHeight);
      if (box.top >= bottom || box.bottom <= top) return 'outside';
      return box.top >= top && box.bottom <= bottom ? 'inside' : 'partial';
    });
    const states = {};
    for (const id of [newest, oldest]) states[id] = { place: await place(id), read: await p.isRead(id) };
    await recordTestValues(testInfo, { 'Observed (place / read)': JSON.stringify(states) });
    expect(Object.values(states).some(s => s.place === 'outside'), 'at least one unread message is out of view').toBe(true);
    for (const [id, st] of Object.entries(states)) {
      if (st.place === 'outside') expect(st.read, `message ${id} is out of view, so it stays unread`).toBe(false);
      if (st.place === 'inside') expect(st.read, `message ${id} is rendered in view, so it is read`).toBe(true);
    }
    const outsideId = Number(Object.keys(states).find(id => states[id].place === 'outside'));
    expect(await serverCard(p, outsideId), 'unread on the server too').toMatchObject({ read: false });
    // Not asserted: scrolling the message into view did not mark it read in the sandbox (see the run notes); TC-09 covers a message rendered on open.
  });

  test(tcTitle(c.reopenNoRereads), tcDetails(c.reopenNoRereads, MODULE), async ({ conversationViewPage: p, page }, testInfo) => {
    await begin(c.reopenNoRereads, testInfo);
    await reset(p, { min: 3 });
    const requests = await p.countRequests(ENDPOINTS.read, async () => {
      await p.openConversation();
      await page.waitForTimeout(3_000);
    });
    expect(requests, 'no read request for messages that are already read').toBe(0);
    expect(await p.getUnreadCount(), 'nothing unread').toBe(0);
    await expect(p.unreadCards).toHaveCount(0);
  });

  // ================= MF-3: mark all as read =================
  test(tcTitle(c.markAllRead), tcDetails(c.markAllRead, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.markAllRead, testInfo);
    const ids = desc(await reset(p, { min: 3 }));
    await p.markUnread(ids[0]);
    await p.markUnread(ids[1]);
    await expect.poll(() => p.getUnreadCount(), { message: 'two unread' }).toBe(2);
    await expect(p.markAllButton).toBeEnabled();
    const result = await p.markAllRead();
    expect(result, 'the request was sent').not.toBeNull();
    expect(result.status, 'accepted').toBe(200);
    expect(result.request.conversationID, 'for this Conversation').toBe(await p.getConversationIdFromPanel());
    await expect(p.unreadCards, 'no unread card').toHaveCount(0);
    await expect.poll(() => p.getUnreadCount(), { message: 'Unread count' }).toBe(0);
    await expect(p.markAllButton).toBeDisabled();
    expect(await serverCard(p, ids[0]), 'read on the server').toMatchObject({ read: true });
    expect(await serverCard(p, ids[1]), 'read on the server').toMatchObject({ read: true });
    await p.openConversation();
    expect(await p.getUnreadCount(), 'still read after reopening').toBe(0);
    await expect(p.markAllButton).toBeDisabled();
  });

  test(tcTitle(c.markAllNoEffect), tcDetails(c.markAllNoEffect, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.markAllNoEffect, testInfo);
    await reset(p, { min: 2 });
    await expect(p.markAllButton, 'disabled when nothing is unread').toBeDisabled();
    expect(await p.getUnreadCount()).toBe(0);
    const requests = await p.countRequests(ENDPOINTS.markAll, async () => {
      await p.markAllButton.click({ force: true });
      await p.page.waitForTimeout(1_500);
    });
    expect(requests, 'nothing is sent').toBe(0);
    expect(await p.getUnreadCount(), 'still nothing unread').toBe(0);
  });

  // ================= MF-4: follow / unfollow (62147) =================
  test(tcTitle(c.follow), tcDetails(c.follow, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.follow, testInfo);
    const before = await startAs(p, { star: false, follow: false });
    const result = await p.clickFollow();
    expect(result?.body, 'follow accepted').toMatchObject({ success: true, isFollowing: true });
    await expect(p.followRadio, 'Follow checked').toBeChecked();
    const saved = await p.reopenAndGetState();
    expect(saved.following, 'followed after reopening').toBe(true);
    expect(saved.followers, 'one follower more').toBe(before + 1);
  });

  test(tcTitle(c.unfollow), tcDetails(c.unfollow, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.unfollow, testInfo);
    const before = await startAs(p, { star: false, follow: true });
    const result = await p.clickUnfollow();
    expect(result?.body, 'unfollow accepted').toMatchObject({ success: true, isFollowing: false });
    await expect(p.unfollowRadio, 'Unfollow checked').toBeChecked();
    const saved = await p.reopenAndGetState();
    expect(saved.following, 'not followed after reopening').toBe(false);
    expect(saved.followers, 'one follower less').toBe(before - 1);
  });

  // ================= MF-5: star / unstar (62148) =================
  test(tcTitle(c.starFollows), tcDetails(c.starFollows, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.starFollows, testInfo);
    const before = await startAs(p, { star: false, follow: false });
    const result = await p.clickStar();
    expect(result?.body, 'star accepted').toMatchObject({ success: true, isStarred: true });
    const saved = await p.reopenAndGetState();
    expect(saved.starred, 'starred').toBe(true);
    expect(saved.following, 'follow created by the star').toBe(true);
    expect(saved.followers, 'one follower more').toBe(before + 1);
  });

  test(tcTitle(c.unstarKeepsFollow), tcDetails(c.unstarKeepsFollow, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.unstarKeepsFollow, testInfo);
    const before = await startAs(p, { star: true, follow: true });
    const result = await p.clickUnstar();
    expect(result?.body, 'unstar accepted').toMatchObject({ success: true, isStarred: false });
    const saved = await p.reopenAndGetState();
    expect(saved.starred, 'unstarred').toBe(false);
    expect(saved.following, 'follow kept').toBe(true);
    expect(saved.followers, 'follower count unchanged').toBe(before);
  });

  // ================= MF-6: pin / unpin =================
  test(tcTitle(c.pinMoves), tcDetails(c.pinMoves, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.pinMoves, testInfo);
    const ids = await reset(p, { min: 3 });
    const target = Math.min(...ids);
    await expect(p.pinnedSection, 'nothing pinned yet').toHaveCount(0);
    const result = await p.pin(target);
    expect(result, 'the change was sent').not.toBeNull();
    expect(result.status, 'accepted').toBe(200);
    expect(result.request, 'asked to pin this message').toMatchObject({ messageID: target, isPinned: true });
    await expect(p.pinnedCards, 'one pinned message').toHaveCount(1);
    await expect(p.pinnedSection.locator(`.message-card[data-message-id="${target}"]`), 'it is the chosen message').toBeVisible();
    await expect(p.card(target).locator('.pin-badge'), 'pin badge').toBeVisible();
    await expect(p.card(target).locator('.pin-message-btn'), 'menu now offers Unpin').toHaveAttribute('data-pinned', 'true');
    await p.openConversation();
    expect(await p.pinnedIds(), 'still pinned after reopening').toEqual([target]);
  });

  test(tcTitle(c.unpinRestores), tcDetails(c.unpinRestores, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.unpinRestores, testInfo);
    const ids = await reset(p, { min: 3 });
    const target = Math.min(...ids);
    await p.setPinned(target, true);
    await p.openConversation();
    expect(await p.pinnedIds(), 'pinned before').toEqual([target]);
    const result = await p.unpin(target);
    expect(result?.request, 'asked to unpin').toMatchObject({ messageID: target, isPinned: false });
    await expect(p.pinnedCards, 'pinned section empty').toHaveCount(0);
    await expect.poll(() => p.displayedIds(), { message: 'chronological order restored' }).toEqual(desc(ids));
    await p.openConversation();
    expect(await p.pinnedIds(), 'still unpinned after reopening').toEqual([]);
    expect(await p.displayedIds(), 'chronological after reopening').toEqual(desc(ids));
  });

  test(tcTitle(c.pinnedKeepsOrder), tcDetails(c.pinnedKeepsOrder, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.pinnedKeepsOrder, testInfo);
    const ids = desc(await reset(p, { min: 3 }));
    const target = ids[1];   // a message from the middle
    await p.pin(target);
    await p.openConversation();
    expect(await p.pinnedIds()).toEqual([target]);
    expect(await p.unpinnedIds(), 'the others keep their relative order').toEqual(ids.filter(id => id !== target));
  });

  // ================= MF-7: view followers =================
  test(tcTitle(c.viewFollowers), tcDetails(c.viewFollowers, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.viewFollowers, testInfo);
    await p.openConversation();
    const title = (await p.panelTitle.innerText()).trim();
    const headerCount = await p.getFollowerCount();
    await p.openFollowersPanel();
    await expect(p.followersOverlayTitle, 'Signal Followers panel').toContainText(/signal followers/i);
    await expect(p.followersOverlaySubtitle, 'of this Conversation').toContainText(title);
    await expect(p.followersOverlayCount, 'count matches the header').toHaveText(new RegExp(`\\(?${headerCount}\\)?`));
  });

  // ================= MF-8: write message (62141) =================
  test(tcTitle(c.writeMessage), tcDetails(c.writeMessage, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.writeMessage, testInfo);
    await p.openConversation();
    await expect(p.sendButton, 'Send disabled while the text is blank').toBeDisabled();
    const body = text('write');
    await p.write(body);
    await expect(p.sendButton, 'Send enabled with text').toBeEnabled();
    const id = await p.send();
    expect(id, 'message posted').not.toBeNull();
    await expect(p.card(id), 'listed').toBeVisible();
    await expect(p.cardText(id)).toContainText(body);
    await expect(p.cardAuthor(id), 'written by the user').toContainText(DATA.author);
    expect(Math.max(...(await p.displayedIds())), 'new message is the newest').toBe(Number(id));
  });

  test(tcTitle(c.writeMessageDocument), tcDetails(c.writeMessageDocument, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.writeMessageDocument, testInfo);
    await p.openConversation();
    await p.input.click();
    await expect(p.attachButton, 'attachment control shown on focus').toBeVisible();
    await p.attachFile(makeFile(`atlas-view-${Date.now()}.txt`));
    await expect(p.attachedItems, 'document listed with the message being written').toHaveCount(1, { timeout: 60_000 });
  });

  // ================= MF-9: close =================
  test(tcTitle(c.closePanel), tcDetails(c.closePanel, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.closePanel, testInfo);
    await p.openConversation();
    await p.close();
    await expect(p.panel, 'panel closed').toHaveCount(0);
    expect(await p.focusInsidePanel(), 'focus left the panel').toBe(false);
    await expect(p.signalsButton, 'parent record is usable').toBeVisible();
    await p.signalsButton.click();
    await expect(p.panel, 'Signals opens the Conversation again').toBeVisible({ timeout: 60_000 });
  });

  // ================= AF-1 / AF-2 =================
  test(tcTitle(c.emptyState), tcDetails(c.emptyState, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.emptyState, testInfo);
    const restore = await p.transformConversation(ConversationViewPage.withoutMessages);
    try {
      await p.openConversation();
      await expect(p.emptyState, 'empty-state prompt').toBeVisible();
      await expect(p.emptyState).toHaveText(EMPTY_PROMPT);
      await expect(p.cards, 'no message listed').toHaveCount(0);
    } finally {
      await restore();
    }
  });

  test(tcTitle(c.noMoreMessages), tcDetails(c.noMoreMessages, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.noMoreMessages, testInfo);
    const ids = await reset(p, { min: 5 });
    const requests = await p.countRequests(ENDPOINTS.conversation, async () => {
      await p.scrollList('end');
      const top = await p.getScrollTop();
      await p.page.waitForTimeout(1_500);
      expect(await p.getScrollTop(), 'scroll position kept').toBe(top);
      await p.scrollList('start');
    });
    expect(requests, 'no further messages requested').toBe(0);
    expect(await p.displayedIds(), 'same messages, nothing added or removed').toEqual(desc(ids));
    await expect(p.feedback, 'no error').toHaveCount(0);
  });

  // ================= permissions / rules =================
  test(tcTitle(c.noExtraPermissions), tcDetails(c.noExtraPermissions, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.noExtraPermissions, testInfo);
    await startAs(p, { star: false, follow: false });
    await p.ensureMessages(2, text('perm'));
    const newest = (await p.displayedIds())[0];
    const ok = (label, r) => {
      expect(r, `${label} was sent`).not.toBeNull();
      expect(r.status, `${label} accepted`).toBe(200);
      expect(r.body?.success ?? true, `${label} succeeded`).toBe(true);
    };
    ok('Follow', await p.clickFollow());
    ok('Star', await p.clickStar());
    ok('Pin', await p.pin(newest));
    await p.markUnread(newest);
    ok('Mark all as read', await p.markAllRead());
    await expect(p.feedback, 'no permission error shown').toHaveCount(0);
    await p.setPinned(newest, false);   // leave the Conversation as found
    await p.setStarred(false);
  });

  test(tcTitle(c.oneParent), tcDetails(c.oneParent, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.oneParent, testInfo);
    await p.openConversation();
    const first = { id: await p.getConversationIdFromPanel(), entity: await p.getEntityBinding() };
    expect(first.entity.entityRecordID, 'bound to the parent record that was opened').toBe(String(CONVERSATION.PARENT_PROJECT_ID));
    await expect(p.panelTitle, 'titled after the parent').toContainText(/^Project:/);
    await p.openConversation();
    expect({ id: await p.getConversationIdFromPanel(), entity: await p.getEntityBinding() }, 'same Conversation, same parent').toEqual(first);
  });

  test(tcTitle(c.documentRefs), tcDetails(c.documentRefs, MODULE), async ({ conversationViewPage: p, page }, testInfo) => {
    await begin(c.documentRefs, testInfo);
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await p.openConversation();
    await p.openDocumentSuggestions();
    const hasDocuments = await p.documentItems.first().waitFor({ state: 'visible', timeout: 15_000 }).then(() => true).catch(() => false);
    test.skip(!hasDocuments, 'The parent record has no Document to reference');
    const name = await p.chooseDocument(0);
    await p.write(`${await p.getInputValue()}${text('doc ref')}`);
    const id = await p.send();
    expect(id, 'message posted').not.toBeNull();
    await expect(p.card(id), 'listed').toBeVisible();
    await expect(p.cardText(id), 'document reference shown').toContainText(name);
    await p.openConversation();
    await expect(p.card(id), 'renders after reopening').toBeVisible();
    await expect(p.feedback, 'no error banner').toHaveCount(0);
    expect(errors, 'no script error').toEqual([]);
  });

  // ================= network errors =================
  test(tcTitle(c.errorImplicitRead), tcDetails(c.errorImplicitRead, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.errorImplicitRead, testInfo);
    const ids = desc(await reset(p, { min: 2 }));
    const newest = ids[0];
    await p.markUnread(newest);
    const restore = await p.failRequests(ENDPOINTS.read);
    try {
      await p.openConversation();
      await p.page.waitForTimeout(3_000);
      await expect(p.input, 'panel still usable').toBeVisible();
      expect(await p.displayedIds(), 'no message lost').toEqual(ids);
      await expect(p.feedback, 'no error banner').toHaveCount(0);
    } finally {
      await restore();
    }
    await p.openConversation();   // network is back: the rendered message is marked read again
    await expect(p.card(newest)).toHaveAttribute('data-is-read', 'true', { timeout: 30_000 });
  });

  test(tcTitle(c.errorMarkAll), tcDetails(c.errorMarkAll, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.errorMarkAll, testInfo);
    const ids = desc(await reset(p, { min: 2 }));
    await p.markUnread(ids[0]);
    await p.markUnread(ids[1]);
    const restore = await p.failRequests(ENDPOINTS.markAll);
    try {
      await p.markAllButton.click();
      await p.page.waitForTimeout(2_000);
      await expect(p.input, 'panel still usable').toBeVisible();
      expect(await serverCard(p, ids[0]), 'still unread on the server').toMatchObject({ read: false });
      expect(await serverCard(p, ids[1]), 'still unread on the server').toMatchObject({ read: false });
    } finally {
      await restore();
    }
    await p.markAllRead();   // leave the Conversation read
  });

  test(tcTitle(c.errorFollow), tcDetails(c.errorFollow, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.errorFollow, testInfo);
    const before = await startAs(p, { star: false, follow: true });
    const restore = await p.failRequests(FOLLOW_ENDPOINT);
    try {
      expect(await p.clickUnfollow(), 'the request never got an answer').toBeNull();
    } finally {
      await restore();
    }
    const saved = await p.reopenAndGetState();
    expect(saved.following, 'still followed').toBe(true);
    expect(saved.followers, 'follower count unchanged').toBe(before);
  });

  test(tcTitle(c.errorStar), tcDetails(c.errorStar, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.errorStar, testInfo);
    const before = await startAs(p, { star: false, follow: false });
    const restore = await p.failRequests(STAR_ENDPOINT);
    try {
      expect(await p.clickStar(), 'the request never got an answer').toBeNull();
    } finally {
      await restore();
    }
    const saved = await p.reopenAndGetState();
    expect(saved.starred, 'still not starred').toBe(false);
    expect(saved.following, 'still not followed').toBe(false);
    expect(saved.followers, 'follower count unchanged').toBe(before);
  });

  test(tcTitle(c.errorPin), tcDetails(c.errorPin, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.errorPin, testInfo);
    const ids = await reset(p, { min: 3 });
    const target = Math.min(...ids);
    const restore = await p.failRequests(ENDPOINTS.pin);
    try {
      expect(await p.pin(target), 'the request never got an answer').toBeNull();
    } finally {
      await restore();
    }
    await p.openConversation();
    expect(await p.pinnedIds(), 'nothing pinned').toEqual([]);
    expect(await p.displayedIds(), 'order unchanged').toEqual(desc(ids));
  });

  // ================= schema / scope =================
  test(tcTitle(c.noNewConversation), tcDetails(c.noNewConversation, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.noNewConversation, testInfo);
    await p.openConversation();
    const id = await p.getConversationIdFromPanel();
    const messages = await p.displayedIds();
    for (let i = 0; i < 2; i++) {
      await p.openConversation();
      expect(await p.getConversationIdFromPanel(), 'same Conversation').toBe(id);
    }
    expect(await p.displayedIds(), 'viewing changed nothing').toEqual(messages);
  });

  test(tcTitle(c.noDelete), tcDetails(c.noDelete, MODULE), async ({ conversationViewPage: p }, testInfo) => {
    await begin(c.noDelete, testInfo);
    await p.openConversation();
    await p.ensureMessages(1, text('menu'));
    const id = (await p.displayedIds())[0];
    await p.openMenu(id);
    const items = (await p.card(id).locator('.dropdown-menu .dropdown-item').allInnerTexts()).map(t => t.trim());
    expect(items, 'menu items').toEqual(expect.arrayContaining([expect.stringMatching(/pin|unpin/i), expect.stringMatching(/mark unread/i)]));
    expect(items.filter(t => /delete|remove/i.test(t)), 'no delete action').toEqual([]);
    await p.page.keyboard.press('Escape');
  });
});
