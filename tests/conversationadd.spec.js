const fs = require('fs');
const path = require('path');
const { test, expect } = require('../fixtures/fixtures');
const { env } = require('../utils/testData');
const { MODULE, PEOPLE, SEARCH, TEXT, INVALID, SCENARIO, followerCases: c } = require('../testData/conversationFollowersData');
const { tcDetails, tcTitle, applyAllureLabels, knownDefectFor, recordTestValues, recordCreated, recordUpdated, recordUrl } = require('../utils/testCase');

/**
 * Spec 62593 - View & Add Conversation Followers (module COMM). Conversation of a Project -> "Signals" -> follower count ->
 * "Signal Followers" view -> "Add New Follower" -> search -> select (POST /SignalCenter/AddFollower).
 *
 * 28 test cases (TC_CVF_001 - TC_CVF_028):
 *   001-005  MF-1 view followers: open, a new Conversation without followers, counts, list = server, close
 *   006-013  MF-2 add follower search: search box, 1 character, by name, any case, by handle, partial, current follower
 *            excluded, no match
 *   014-021  MF-3 / MF-4 add: click, persisted, no longer offered, Enter, several, existing participant reused, nothing
 *            else changed, the user re-adding themselves
 *   022-028  negative: duplicate add (AF-1), unknown Conversation (view / add / candidates), unknown participant, blank
 *            search, view closed without a selection
 * Not automated: TC-4 / AF-2 (a participant without View on the parent: the search never offers one and the sandbox has no
 * known person without access to the project), the permission checks of MF-1 (need a second user without
 * PERM.COMM.Conversation.View / ConversationMessage.Create), SignInIDF / timestamps of ConversationFollow (database only).
 *
 * ONE WORKER, in file order (mode 'default'; the npm scripts add --workers=1). The project is created once per run and
 * cached with the added followers in reports/.cache/conversation-followers-<RUN_ID>.json; every add is done once per run
 * (a test that needs a follower adds it only when the server does not list it yet), so a restarted worker continues.
 * NO CLEANUP: the project and its followers stay in the sandbox and are listed in
 * reports/excel/conversation-followers/Atlas_ConversationFollowers_<date>.xlsx.
 */

const CACHE_FILE = path.join(process.cwd(), 'reports', '.cache', `conversation-followers-${env.runId}.json`);
const cache = (() => { try { return JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8')); } catch { return {}; } })();
function saveCache() {
  fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
  fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 2));
}
function nextAttempt(key) {
  cache.attempts = cache.attempts || {};
  cache.attempts[key] = (cache.attempts[key] || 0) + 1;
  saveCache();
  return cache.attempts[key];
}
const suffixed = (text, n) => (n > 1 ? `${text} R${n}` : text);
const names = list => (list || []).map(f => f.displayName);

test.describe('Conversation - View & Add Conversation Followers (62593)', () => {
  test.describe.configure({ mode: 'default', timeout: 300_000 });

  // confirmed app defects (cases with `defect` in the test data) are expected to fail
  test.beforeEach(async ({}, testInfo) => knownDefectFor(testInfo, c));

  async function snap(page, testInfo, label) {
    await testInfo.attach(label, { body: await page.screenshot({ fullPage: false }), contentType: 'image/png' });
  }

  function observe(testInfo, text) {
    testInfo.annotations.push({ type: 'Observed', description: text });
  }

  // ================================================================== builders (run once, reused)
  /** Project "Playwright CVF Project <tag>" (Active) and its Conversation: { id, url, name, conversationId, conversationName }. */
  async function project(f, testInfo, tc) {
    if (cache.P) return cache.P;
    const n = nextAttempt('P');
    const projectName = suffixed(SCENARIO.project.projectName, n);
    const P = await test.step(`Create the project "${projectName}"`, async () => {
      await f.pp.gotoCreate();
      const account = (await f.pp.accountOptions()).find(a => a.name === SCENARIO.account);
      if (!account) throw new Error(`Account "${SCENARIO.account}" is not offered on Add Project`);
      const values = await f.pp.fillForm({ projectName, accountId: account.id });
      const record = await f.pp.submitNew();
      await recordCreated(testInfo, MODULE, tc, { 'Record Type': 'Project', Name: projectName, Details: `Account ${values.account}; status ${values.projectStatus}` }, record);
      return { ...record, name: projectName };
    });
    await test.step('Open its Conversation ("Signals")', async () => {
      await f.cv.openConversation(P.id);
      P.conversationId = await f.cv.conversationId();
      P.conversationName = await f.cv.conversationName();
      const server = await f.cv.getFollowers(P.conversationId);
      cache.initialFollowers = server.followers || [];
      // what the new Conversation shows before any test adds a follower (read by TC_CVF_002)
      const header = await f.cv.getFollowerCount();
      const following = await f.cv.isFollowing();
      await f.cv.openFollowers();
      cache.initialView = { header, following, ...(await f.cv.followersView()) };
      await snap(f.cv.page, testInfo, 'new-conversation-followers');
      await f.cv.closeFollowers();
    });
    cache.P = P;
    saveCache();
    return P;
  }

  async function userName(f) {
    if (!cache.user) {
      cache.user = await f.cv.currentUser();
      saveCache();
    }
    return cache.user;
  }

  const fx = ({ conversationFollowersPage, projectPage }) => ({ cv: conversationFollowersPage, pp: projectPage });

  /** Labels, project, test values; opens the Conversation (and the Followers view unless view: false). */
  async function start(f, testInfo, tc, values = {}, { view = true } = {}) {
    await applyAllureLabels(tc, MODULE);
    const P = await project(f, testInfo, tc);
    await recordTestValues(testInfo, { Project: `${P.name} (#${P.id})`, Conversation: `${P.conversationName} (#${P.conversationId})`, ...values });
    await recordUrl(testInfo, P.url || `/Project/Edit/${P.id}`, `Project #${P.id}`);
    await f.cv.openConversation(P.id);
    if (view) await f.cv.openFollowers();
    return P;
  }

  /** Followers the server lists for the Conversation. */
  const serverFollowers = async (f, P) => (await f.cv.getFollowers(P.conversationId)).followers || [];

  /**
   * Adds PEOPLE[key] through the open Followers view (search + click, or Enter) once per run; when the server already lists
   * the person, nothing is sent. Returns { name, participantId, personId, result } (result only on the run that added).
   */
  async function ensureFollower(f, testInfo, tc, P, key, { by = 'click' } = {}) {
    cache.added = cache.added || {};
    const who = PEOPLE[key];
    const listed = (await serverFollowers(f, P)).find(x => x.displayName === who.displayName);
    if (listed) {
      cache.added[key] = cache.added[key] || { name: who.displayName, participantId: listed.conversationParticipantID, personId: listed.personID, preexisting: true };
      saveCache();
      return cache.added[key];
    }
    return test.step(`Add follower ${who.displayName} (${by})`, async () => {
      if (!(await f.cv.overlay.isVisible().catch(() => false))) await f.cv.openFollowers();
      await f.cv.openAddFollower();
      const found = await f.cv.search(who.search);
      const candidate = found.candidates.find(x => x.displayName === who.displayName);
      expect(candidate, `${who.displayName} offered for "${who.search}" (offered: ${found.names.join(', ') || found.noResults})`).toBeTruthy();
      let result;
      if (by === 'enter') {
        expect(found.highlighted, 'Highlighted result').toBe(who.displayName);
        result = await f.cv.addByEnter();
      } else {
        result = await f.cv.addByClick(who.displayName);
      }
      expect(result.status, 'POST /SignalCenter/AddFollower').toBeLessThan(400);
      expect(result.body && result.body.success, `Follower added (${(result.body && result.body.errorMessage) || result.toast})`).toBe(true);
      await snap(f.cv.page, testInfo, `added-${key}`);
      const added = { name: who.displayName, participantId: candidate.conversationParticipantID, personId: candidate.personID, handle: candidate.handle,
        result: { body: result.body, toast: result.toast, request: result.request }, at: new Date().toISOString() };
      await recordCreated(testInfo, MODULE, tc, { 'Record Type': 'Conversation Follower', Name: who.displayName,
        Details: `Conversation ${P.conversationName} (#${P.conversationId}); participant #${candidate.conversationParticipantID}; handle ${candidate.handle}; added by ${by}` },
        { id: `${P.conversationId}/${candidate.conversationParticipantID}`, url: P.url });
      cache.added[key] = added;
      saveCache();
      return added;
    });
  }

  // ================================================================== MF-1: View Followers
  test(tcTitle(c.openView), tcDetails(c.openView, MODULE), async ({ conversationFollowersPage, projectPage }, testInfo) => {
    const f = fx({ conversationFollowersPage, projectPage });
    const P = await start(f, testInfo, c.openView, { 'Opened From': 'Conversation header -> follower count (View followers)' });
    const v = await f.cv.followersView();
    await snap(f.cv.page, testInfo, 'followers-view');
    observe(testInfo, JSON.stringify(v));
    expect(v.title, 'Title').toBe(TEXT.title);
    expect(v.subtitle, 'Conversation name').toBe(P.conversationName);
    expect(v.subtitle, 'Names the project').toContain(P.name);
  });

  test(tcTitle(c.creatorFollows), tcDetails(c.creatorFollows, MODULE), async ({ conversationFollowersPage, projectPage }, testInfo) => {
    const f = fx({ conversationFollowersPage, projectPage });
    const P = await start(f, testInfo, c.creatorFollows, { 'Read At': 'Project creation, before any follower is added', 'Expected Followers': 0 }, { view: false });
    const v = cache.initialView;
    observe(testInfo, `When the project was created - server: ${JSON.stringify(cache.initialFollowers)}; view: ${JSON.stringify(v)}`);
    expect(v, 'Followers view read when the project was created').toBeTruthy();
    expect(cache.initialFollowers, 'No ConversationFollow records yet').toEqual([]);
    expect(v.count, 'Followers (0)').toBe(0);
    expect(v.names, 'Nobody listed').toEqual([]);
    expect(v.empty, '"No followers yet." shown').toBe(true);
    expect(v.header, 'Header count 0').toBe(0);
    expect(v.following, 'The user\'s Follow toggle is off').toBe(false);
    // the view is still the Followers view of this Conversation now that followers were added
    await f.cv.openFollowers();
    const now = await f.cv.followersView();
    expect(now.subtitle, 'Same Conversation').toBe(P.conversationName);
    expect(now.count, 'Followers (n) = listed').toBe(now.names.length);
  });

  test(tcTitle(c.countMatches), tcDetails(c.countMatches, MODULE), async ({ conversationFollowersPage, projectPage }, testInfo) => {
    const f = fx({ conversationFollowersPage, projectPage });
    await start(f, testInfo, c.countMatches, {}, { view: false });
    const header = await f.cv.getFollowerCount();
    await f.cv.openFollowers();
    const v = await f.cv.followersView();
    observe(testInfo, `Header ${header}; Followers (${v.count}); listed ${v.names.length}: ${v.names.join(', ')}`);
    expect(v.count, 'Followers (n) = listed followers').toBe(v.names.length);
    expect(header, 'Header count = Followers (n)').toBe(v.count);
  });

  test(tcTitle(c.matchesServer), tcDetails(c.matchesServer, MODULE), async ({ conversationFollowersPage, projectPage }, testInfo) => {
    const f = fx({ conversationFollowersPage, projectPage });
    const P = await start(f, testInfo, c.matchesServer);
    const v = await f.cv.followersView();
    const server = await serverFollowers(f, P);
    observe(testInfo, `View: ${v.names.join(', ')} | Server: ${names(server).join(', ')}`);
    expect([...v.names].sort(), 'View = server followers').toEqual(names(server).sort());
    expect(v.count, 'Count = server followers').toBe(server.length);
  });

  test(tcTitle(c.closeView), tcDetails(c.closeView, MODULE), async ({ conversationFollowersPage, projectPage }, testInfo) => {
    const f = fx({ conversationFollowersPage, projectPage });
    const P = await start(f, testInfo, c.closeView);
    await f.cv.closeFollowers();
    await expect(f.cv.overlay, 'Followers view closed').toHaveCount(0);
    await expect(f.cv.panelTitle, 'Conversation still open').toHaveText(P.conversationName);
    await expect(f.cv.input, 'Composer still shown').toBeVisible();
  });

  // ================================================================== MF-2: Initiate Add Follower
  test(tcTitle(c.addOpensSearch), tcDetails(c.addOpensSearch, MODULE), async ({ conversationFollowersPage, projectPage }, testInfo) => {
    const f = fx({ conversationFollowersPage, projectPage });
    await start(f, testInfo, c.addOpensSearch, { 'Expected Placeholder': TEXT.placeholder });
    await expect(f.cv.searchSection, 'Search hidden before Add New Follower').toBeHidden();
    await f.cv.openAddFollower();
    await snap(f.cv.page, testInfo, 'search-box');
    await expect(f.cv.searchInput, 'Search box').toBeVisible();
    await expect(f.cv.searchInput, 'Empty').toHaveValue('');
    await expect(f.cv.searchInput, 'Placeholder').toHaveAttribute('placeholder', TEXT.placeholder);
    await expect(f.cv.searchInput, 'Focused').toBeFocused();
    await expect(f.cv.resultItems, 'No results yet').toHaveCount(0);
  });

  for (const [tc, text] of [[c.oneCharacter, SEARCH.oneChar], [c.spacesOnly, SEARCH.spaces]]) {
    test(tcTitle(tc), tcDetails(tc, MODULE), async ({ conversationFollowersPage, projectPage }, testInfo) => {
      const f = fx({ conversationFollowersPage, projectPage });
      await start(f, testInfo, tc, { 'Search Text': JSON.stringify(text) });
      await f.cv.openAddFollower();
      const r = await f.cv.search(text);
      observe(testInfo, JSON.stringify(r));
      expect(r.requested, 'No search request').toBe(false);
      expect(r.names, 'No results').toEqual([]);
      expect(r.noResults, 'No message').toBe('');
    });
  }

  test(tcTitle(c.byName), tcDetails(c.byName, MODULE), async ({ conversationFollowersPage, projectPage }, testInfo) => {
    const f = fx({ conversationFollowersPage, projectPage });
    const P = await start(f, testInfo, c.byName, { 'Search Text': PEOPLE.byClick.search, 'Expected Participant': PEOPLE.byClick.displayName }, { view: false });
    // the participant must not follow yet: when a restarted run already added them, the check moves to the next person
    const following = names(await serverFollowers(f, P));
    const who = [PEOPLE.byClick, PEOPLE.byEnter, PEOPLE.first, PEOPLE.second].find(p => !following.includes(p.displayName));
    if (!who) test.skip(true, 'Every test participant already follows (restarted run)');
    await f.cv.openFollowers();
    await f.cv.openAddFollower();
    const r = await f.cv.search(who.search);
    await snap(f.cv.page, testInfo, 'results');
    observe(testInfo, `"${who.search}": ${r.names.join(', ') || r.noResults}; highlighted ${r.highlighted}`);
    expect(r.names, `${who.displayName} offered`).toContain(who.displayName);
    expect(r.highlighted, 'First result highlighted').toBe(r.names[0]);
    expect(r.ids.every(Boolean), 'Every result carries its participant id').toBe(true);
  });

  test(tcTitle(c.anyCase), tcDetails(c.anyCase, MODULE), async ({ conversationFollowersPage, projectPage }, testInfo) => {
    const f = fx({ conversationFollowersPage, projectPage });
    const P = await start(f, testInfo, c.anyCase, { 'Search Text': [SEARCH.lower, SEARCH.upper] }, { view: false });
    const followsAlready = (await serverFollowers(f, P)).some(x => x.displayName === PEOPLE.byClick.displayName);
    const expected = followsAlready ? [] : [PEOPLE.byClick.displayName];
    await f.cv.openFollowers();
    await f.cv.openAddFollower();
    const lower = await f.cv.search(SEARCH.lower);
    const upper = await f.cv.search(SEARCH.upper);
    observe(testInfo, `"${SEARCH.lower}": ${lower.names.join(', ') || lower.noResults} | "${SEARCH.upper}": ${upper.names.join(', ') || upper.noResults}`);
    expect(upper.names, 'Same result for both cases').toEqual(lower.names);
    expect(lower.names.filter(n => n === PEOPLE.byClick.displayName), followsAlready ? 'Already a follower: not offered' : 'Offered').toEqual(expected);
  });

  test(tcTitle(c.byHandle), tcDetails(c.byHandle, MODULE), async ({ conversationFollowersPage, projectPage }, testInfo) => {
    const f = fx({ conversationFollowersPage, projectPage });
    const P = await start(f, testInfo, c.byHandle, { 'Search Text': SEARCH.handle, 'Expected Participant': PEOPLE.second.displayName }, { view: false });
    if ((await serverFollowers(f, P)).some(x => x.displayName === PEOPLE.second.displayName)) test.skip(true, `${PEOPLE.second.displayName} already follows (restarted run)`);
    await f.cv.openFollowers();
    await f.cv.openAddFollower();
    const r = await f.cv.search(SEARCH.handle);
    observe(testInfo, `"${SEARCH.handle}": ${JSON.stringify(r.candidates)}`);
    const hit = r.candidates.find(x => x.displayName === PEOPLE.second.displayName);
    expect(hit, `${PEOPLE.second.displayName} offered`).toBeTruthy();
    expect(hit.handle.toLowerCase(), 'Matched by handle').toBe(SEARCH.handle.toLowerCase());
    expect(r.names, 'Shown in the results').toContain(PEOPLE.second.displayName);
  });

  test(tcTitle(c.partial), tcDetails(c.partial, MODULE), async ({ conversationFollowersPage, projectPage }, testInfo) => {
    const f = fx({ conversationFollowersPage, projectPage });
    const P = await start(f, testInfo, c.partial, { 'Search Text': SEARCH.partial });
    await f.cv.openAddFollower();
    const r = await f.cv.search(SEARCH.partial);
    const followers = names(await serverFollowers(f, P));
    observe(testInfo, `"${SEARCH.partial}": ${r.candidates.map(x => `${x.displayName} (${x.handle})`).join(', ')}`);
    expect(r.candidates.length, 'At least one participant').toBeGreaterThan(0);
    for (const x of r.candidates) {
      expect.soft(`${x.displayName} ${x.handle}`.toLowerCase(), `${x.displayName} matches "${SEARCH.partial}"`).toContain(SEARCH.partial);
      expect.soft(followers, `${x.displayName} is not a follower`).not.toContain(x.displayName);
    }
    expect(r.names, 'The view shows the server candidates').toEqual(names(r.candidates));
    expect(testInfo.errors, 'Every result matches and none follows').toHaveLength(0);
  });

  test(tcTitle(c.followerExcluded), tcDetails(c.followerExcluded, MODULE), async ({ conversationFollowersPage, projectPage }, testInfo) => {
    const f = fx({ conversationFollowersPage, projectPage });
    const P = await start(f, testInfo, c.followerExcluded, {}, { view: false });
    const me = await userName(f);
    await f.cv.setFollowing(true);
    const first = me.split(/\s+/)[0];
    await recordTestValues(testInfo, { 'Search Text': first, Follower: me });
    expect(names(await serverFollowers(f, P)), `${me} follows`).toContain(me);
    await f.cv.openFollowers();
    await f.cv.openAddFollower();
    const r = await f.cv.search(first);
    await snap(f.cv.page, testInfo, 'results');
    observe(testInfo, `"${first}": ${r.names.join(', ') || r.noResults}`);
    expect(r.names, `${me} not offered`).not.toContain(me);
    if (!r.names.length) expect(r.noResults, 'No user found').toBe(TEXT.noUser);
  });

  test(tcTitle(c.noMatch), tcDetails(c.noMatch, MODULE), async ({ conversationFollowersPage, projectPage }, testInfo) => {
    const f = fx({ conversationFollowersPage, projectPage });
    await start(f, testInfo, c.noMatch, { 'Search Text': SEARCH.noMatch });
    await f.cv.openAddFollower();
    const r = await f.cv.search(SEARCH.noMatch);
    await snap(f.cv.page, testInfo, 'no-user');
    observe(testInfo, JSON.stringify(r));
    expect(r.requested, 'Searched').toBe(true);
    expect(r.names, 'Nothing to select').toEqual([]);
    expect(r.noResults, 'Message').toBe(TEXT.noUser);
  });

  // ================================================================== MF-3 / MF-4: Add Follower
  test(tcTitle(c.addByClick), tcDetails(c.addByClick, MODULE), async ({ conversationFollowersPage, projectPage }, testInfo) => {
    const f = fx({ conversationFollowersPage, projectPage });
    const who = PEOPLE.byClick;
    const P = await start(f, testInfo, c.addByClick, { 'Search Text': who.search, 'Selected Participant': who.displayName, 'Selected By': 'Click' }, { view: false });
    const headerBefore = await f.cv.getFollowerCount();
    const serverBefore = await serverFollowers(f, P);
    await f.cv.openFollowers();
    const added = await ensureFollower(f, testInfo, c.addByClick, P, 'byClick');
    const v = await f.cv.followersView();
    observe(testInfo, `Result: ${JSON.stringify(added.result || 'already added earlier in this run')}; view: ${v.names.join(', ')} (${v.count})`);
    expect(v.names, `${who.displayName} listed`).toContain(who.displayName);
    if (!added.preexisting && added.result) {
      expect(added.result.toast, 'Success message').toContain(TEXT.added);
      expect(added.result.request, 'Request: Conversation + participant').toEqual({ conversationID: P.conversationId, conversationParticipantID: added.participantId });
      expect(v.count, 'Followers (n) + 1').toBe(serverBefore.length + 1);
      expect(await f.cv.getFollowerCount(), 'Header count + 1').toBe(headerBefore + 1);
    }
  });

  test(tcTitle(c.persisted), tcDetails(c.persisted, MODULE), async ({ conversationFollowersPage, projectPage }, testInfo) => {
    const f = fx({ conversationFollowersPage, projectPage });
    const P = await start(f, testInfo, c.persisted, { Follower: PEOPLE.byClick.displayName }, { view: false });
    await ensureFollower(f, testInfo, c.persisted, P, 'byClick');
    await f.cv.openConversation(P.id);   // reopen the project
    const header = await f.cv.getFollowerCount();
    await f.cv.openFollowers();
    const v = await f.cv.followersView();
    const server = await serverFollowers(f, P);
    observe(testInfo, `After reopening: header ${header}; view ${v.names.join(', ')}; server ${names(server).join(', ')}`);
    expect(v.names, `${PEOPLE.byClick.displayName} still listed`).toContain(PEOPLE.byClick.displayName);
    expect(names(server), 'Stored on the server').toContain(PEOPLE.byClick.displayName);
    expect(header, 'Header count = stored followers').toBe(server.length);
  });

  test(tcTitle(c.addedExcluded), tcDetails(c.addedExcluded, MODULE), async ({ conversationFollowersPage, projectPage }, testInfo) => {
    const f = fx({ conversationFollowersPage, projectPage });
    const P = await start(f, testInfo, c.addedExcluded, { 'Search Text': PEOPLE.byClick.search, Follower: PEOPLE.byClick.displayName }, { view: false });
    await ensureFollower(f, testInfo, c.addedExcluded, P, 'byClick');
    await f.cv.openConversation(P.id);
    await f.cv.openFollowers();
    await f.cv.openAddFollower();
    const r = await f.cv.search(PEOPLE.byClick.search);
    await snap(f.cv.page, testInfo, 'results');
    observe(testInfo, `"${PEOPLE.byClick.search}": ${r.names.join(', ') || r.noResults}`);
    expect(r.names, `${PEOPLE.byClick.displayName} not offered again`).not.toContain(PEOPLE.byClick.displayName);
  });

  test(tcTitle(c.addByEnter), tcDetails(c.addByEnter, MODULE), async ({ conversationFollowersPage, projectPage }, testInfo) => {
    const f = fx({ conversationFollowersPage, projectPage });
    const who = PEOPLE.byEnter;
    const P = await start(f, testInfo, c.addByEnter, { 'Search Text': who.search, 'Selected Participant': who.displayName, 'Selected By': 'Enter' }, { view: false });
    const before = await serverFollowers(f, P);
    await f.cv.openFollowers();
    const added = await ensureFollower(f, testInfo, c.addByEnter, P, 'byEnter', { by: 'enter' });
    const v = await f.cv.followersView();
    observe(testInfo, `Result: ${JSON.stringify(added.result || 'already added earlier in this run')}; view: ${v.names.join(', ')}`);
    expect(v.names, `${who.displayName} listed`).toContain(who.displayName);
    if (!added.preexisting) expect(v.count, 'Followers (n) + 1').toBe(before.length + 1);
  });

  test(tcTitle(c.addSeveral), tcDetails(c.addSeveral, MODULE), async ({ conversationFollowersPage, projectPage }, testInfo) => {
    const f = fx({ conversationFollowersPage, projectPage });
    const P = await start(f, testInfo, c.addSeveral, { 'Selected Participants': [PEOPLE.first.displayName, PEOPLE.second.displayName] }, { view: false });
    const before = await serverFollowers(f, P);
    await f.cv.openFollowers();
    const a = await ensureFollower(f, testInfo, c.addSeveral, P, 'first');
    const b = await ensureFollower(f, testInfo, c.addSeveral, P, 'second');
    const v = await f.cv.followersView();
    const server = await serverFollowers(f, P);
    observe(testInfo, `View: ${v.names.join(', ')} (${v.count}); server: ${names(server).join(', ')}`);
    expect(v.names, 'Both listed').toEqual(expect.arrayContaining([PEOPLE.first.displayName, PEOPLE.second.displayName]));
    expect(new Set(v.names).size, 'Nobody listed twice').toBe(v.names.length);
    expect(v.count, 'Count = server followers').toBe(server.length);
    const newlyAdded = [a, b].filter(x => !x.preexisting).length;
    expect(server.length, `Count + ${newlyAdded}`).toBe(before.length + newlyAdded);
  });

  test(tcTitle(c.sameParticipant), tcDetails(c.sameParticipant, MODULE), async ({ conversationFollowersPage, projectPage }, testInfo) => {
    const f = fx({ conversationFollowersPage, projectPage });
    const P = await start(f, testInfo, c.sameParticipant, { Follower: PEOPLE.byClick.displayName }, { view: false });
    const added = await ensureFollower(f, testInfo, c.sameParticipant, P, 'byClick');
    const server = await serverFollowers(f, P);
    const follower = server.find(x => x.displayName === PEOPLE.byClick.displayName);
    observe(testInfo, `Offered: participant #${added.participantId}, person #${added.personId}; stored: ${JSON.stringify(follower)}; initial: ${JSON.stringify(cache.initialFollowers)}`);
    expect(follower, 'Stored follower').toBeTruthy();
    expect(follower.conversationParticipantID, 'Same ConversationParticipant as offered').toBe(added.participantId);
    expect(follower.personID, 'Same person').toBe(added.personId);
    for (const first of cache.initialFollowers || []) {
      const still = server.find(x => x.personID === first.personID);
      if (still) expect(still.conversationParticipantID, `${first.displayName}: participant unchanged`).toBe(first.conversationParticipantID);
    }
  });

  test(tcTitle(c.ownFollowKept), tcDetails(c.ownFollowKept, MODULE), async ({ conversationFollowersPage, projectPage }, testInfo) => {
    const f = fx({ conversationFollowersPage, projectPage });
    const P = await start(f, testInfo, c.ownFollowKept, { 'Followers Added': Object.values(PEOPLE).map(p => p.displayName) }, { view: false });
    await f.cv.setFollowing(true);
    await f.cv.openConversation(P.id);
    const before = await f.cv.snapshot();
    await f.cv.openFollowers();
    for (const key of ['byClick', 'byEnter', 'first', 'second']) await ensureFollower(f, testInfo, c.ownFollowKept, P, key);
    await f.cv.openConversation(P.id);
    const after = await f.cv.snapshot();
    observe(testInfo, `Before: ${JSON.stringify(before)} | After: ${JSON.stringify(after)}`);
    expect(await f.cv.isFollowing(), 'The user still follows').toBe(true);
    expect(after, 'Title, star and messages unchanged').toEqual(before);
  });

  test(tcTitle(c.addSelf), tcDetails(c.addSelf, MODULE), async ({ conversationFollowersPage, projectPage }, testInfo) => {
    const f = fx({ conversationFollowersPage, projectPage });
    const P = await start(f, testInfo, c.addSelf, {}, { view: false });
    const me = await userName(f);
    const first = me.split(/\s+/)[0];
    await recordTestValues(testInfo, { 'Search Text': first, 'Selected Participant': me, Steps: ['Unfollow (toggle)', `Search "${first}"`, `Select ${me}`] });
    await test.step('Unfollow with the toggle', async () => {
      await f.cv.setFollowing(false);
      await f.cv.openConversation(P.id);
      expect(await f.cv.isFollowing(), 'Unfollowed').toBe(false);
      await recordUpdated(testInfo, MODULE, c.addSelf, { projectName: P.name, follow: 'Following' }, { projectName: P.name, follow: 'Not following' }, P);
    });
    const before = (await serverFollowers(f, P)).length;
    await f.cv.openFollowers();
    await f.cv.openAddFollower();
    const r = await f.cv.search(first);
    observe(testInfo, `"${first}": ${r.names.join(', ') || r.noResults}`);
    expect(r.names, `${me} offered once they no longer follow`).toContain(me);
    const result = await f.cv.addByClick(me);
    await snap(f.cv.page, testInfo, 'added-self');
    observe(testInfo, `Add: ${JSON.stringify(result.body)}; toast ${result.toast}`);
    expect(result.body && result.body.success, 'Added').toBe(true);
    expect(result.body.addedSelf, 'Server: the user added themselves').toBe(true);
    await expect(f.cv.followRadio, 'Follow toggle switched on').toBeChecked();
    await recordUpdated(testInfo, MODULE, c.addSelf, { projectName: P.name, follow: 'Not following' }, { projectName: P.name, follow: 'Following (added from Signal Followers)' }, P);
    const server = await serverFollowers(f, P);
    expect(names(server), `${me} follows again`).toContain(me);
    expect(server.length, 'Count back to before + 1').toBe(before + 1);
    await f.cv.openConversation(P.id);
    expect(await f.cv.isFollowing(), 'Still following after reopening').toBe(true);
  });

  // ================================================================== negative
  test(tcTitle(c.duplicate), tcDetails(c.duplicate, MODULE), async ({ conversationFollowersPage, projectPage }, testInfo) => {
    const f = fx({ conversationFollowersPage, projectPage });
    const P = await start(f, testInfo, c.duplicate, { Follower: PEOPLE.byClick.displayName, Request: 'POST /SignalCenter/AddFollower (again)' }, { view: false });
    const added = await ensureFollower(f, testInfo, c.duplicate, P, 'byClick');
    const before = await serverFollowers(f, P);
    const r = await f.cv.postAddFollower(P.conversationId, added.participantId);
    const after = await serverFollowers(f, P);
    observe(testInfo, `Response ${r.status}: ${JSON.stringify(r.body) || r.text}; followers ${before.length} -> ${after.length}`);
    expect(after.filter(x => x.displayName === PEOPLE.byClick.displayName), `${PEOPLE.byClick.displayName} listed once`).toHaveLength(1);
    expect(after.length, 'No follower added').toBe(before.length);
    if (r.body && r.body.success === false) expect(r.body.errorMessage || '', 'Message').not.toBe('');
  });

  test(tcTitle(c.unknownConversation), tcDetails(c.unknownConversation, MODULE), async ({ conversationFollowersPage, projectPage }, testInfo) => {
    const f = fx({ conversationFollowersPage, projectPage });
    await start(f, testInfo, c.unknownConversation, { 'Conversation ID': INVALID.conversationId }, { view: false });
    const r = await f.cv.getFollowers(INVALID.conversationId);
    observe(testInfo, JSON.stringify(r));
    expect(r.success, 'Refused').toBe(false);
    expect(r.errorMessage, 'Message').toBe(TEXT.notFound);
    expect(r.followers || [], 'No followers').toEqual([]);
  });

  test(tcTitle(c.addUnknownConversation), tcDetails(c.addUnknownConversation, MODULE), async ({ conversationFollowersPage, projectPage }, testInfo) => {
    const f = fx({ conversationFollowersPage, projectPage });
    const P = await start(f, testInfo, c.addUnknownConversation, { 'Conversation ID': INVALID.conversationId, Participant: PEOPLE.first.displayName }, { view: false });
    const participant = (await serverFollowers(f, P)).find(x => x.displayName === PEOPLE.first.displayName)
      || ((await f.cv.getCandidates(P.conversationId, PEOPLE.first.search)).candidates || []).find(x => x.displayName === PEOPLE.first.displayName);
    expect(participant, `Participant id of ${PEOPLE.first.displayName}`).toBeTruthy();
    const r = await f.cv.postAddFollower(INVALID.conversationId, participant.conversationParticipantID);
    observe(testInfo, `Response ${r.status}: ${JSON.stringify(r.body) || r.text}`);
    expect(r.body && r.body.success === true, 'Not added').toBe(false);
    const check = await f.cv.getFollowers(INVALID.conversationId);
    expect(check.followers || [], 'Still no Conversation / followers').toEqual([]);
  });

  test(tcTitle(c.addUnknownParticipant), tcDetails(c.addUnknownParticipant, MODULE), async ({ conversationFollowersPage, projectPage }, testInfo) => {
    const f = fx({ conversationFollowersPage, projectPage });
    const P = await start(f, testInfo, c.addUnknownParticipant, { 'Participant ID': INVALID.participantId }, { view: false });
    const before = await serverFollowers(f, P);
    const r = await f.cv.postAddFollower(P.conversationId, INVALID.participantId);
    const after = await serverFollowers(f, P);
    observe(testInfo, `Response ${r.status}: ${JSON.stringify(r.body) || r.text}; followers ${before.length} -> ${after.length}`);
    expect(r.body && r.body.success === true, 'Not added').toBe(false);
    expect(after.length, 'Follower count unchanged').toBe(before.length);
  });

  test(tcTitle(c.candidatesUnknown), tcDetails(c.candidatesUnknown, MODULE), async ({ conversationFollowersPage, projectPage }, testInfo) => {
    const f = fx({ conversationFollowersPage, projectPage });
    await start(f, testInfo, c.candidatesUnknown, { 'Conversation ID': INVALID.conversationId, 'Search Text': PEOPLE.byEnter.search }, { view: false });
    const r = await f.cv.getCandidates(INVALID.conversationId, PEOPLE.byEnter.search);
    observe(testInfo, JSON.stringify(r));
    expect(r.candidates || [], 'Nobody offered').toEqual([]);
  });

  test(tcTitle(c.abandoned), tcDetails(c.abandoned, MODULE), async ({ conversationFollowersPage, projectPage }, testInfo) => {
    const f = fx({ conversationFollowersPage, projectPage });
    const P = await start(f, testInfo, c.abandoned, { 'Search Text': SEARCH.abandoned, Action: 'Close the view without selecting' }, { view: false });
    const header = await f.cv.getFollowerCount();
    const before = await serverFollowers(f, P);
    await f.cv.openFollowers();
    await f.cv.openAddFollower();
    let posted = false;
    const onRequest = r => { if (r.method() === 'POST' && /\/SignalCenter\/AddFollower/i.test(r.url())) posted = true; };
    f.cv.page.on('request', onRequest);
    const r = await f.cv.search(SEARCH.abandoned);
    observe(testInfo, `"${SEARCH.abandoned}": ${r.names.join(', ') || r.noResults}`);
    const prompted = await test.step('Close the view (Unsaved Changes -> Continue Without Saving)', () => f.cv.closeFollowers());
    await f.cv.page.waitForTimeout(1_000);
    f.cv.page.off('request', onRequest);
    observe(testInfo, `"Unsaved Changes" prompt on close: ${prompted}`);
    const after = await serverFollowers(f, P);
    expect(posted, 'No add request').toBe(false);
    expect(names(after).sort(), 'Followers unchanged').toEqual(names(before).sort());
    await f.cv.openConversation(P.id);
    expect(await f.cv.getFollowerCount(), 'Header count unchanged').toBe(header);
  });
});
