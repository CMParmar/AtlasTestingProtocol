// Apply Notification Governance (62657, module COMM): browser-observable part only -- see testData/notificationGovernanceData.js.
// The governance decision (duplicate suppression, rate limits, Emitted / Suppressed, NotificationMessageReady, summaries) is server
// side; the cases listed in `notAutomated` are skipped with their reason. Messages cannot be deleted from the UI, so every text carries
// the run tag. ONE WORKER, no retries (a retried test would post twice).

const { test, expect } = require('../fixtures/fixtures');
const { MODULE, DATA, text, BURST_SIZE, cases: c, notAutomated } = require('../testData/notificationGovernanceData');
const { tcDetails, tcTitle, applyAllureLabels, knownDefect, recordTestValues } = require('../utils/testCase');

async function begin(testCase, testInfo) {
  await applyAllureLabels(testCase, MODULE);
  knownDefect(testInfo, testCase);
}
const handleOf = person => person.handle.toLowerCase();

test.describe('Notification Governance (62657)', () => {
  test.describe.configure({ mode: 'default' });

  test(tcTitle(c.distinctIntents), tcDetails(c.distinctIntents, MODULE), async ({ notificationGovernancePage: p }, testInfo) => {
    await begin(c.distinctIntents, testInfo);
    await recordTestValues(testInfo, { 'Mentioned person': DATA.person.name });
    await p.openConversation();
    const [first, second] = await p.postMentions(DATA.person, 2, i => text(`Gov distinct ${i}`));
    expect(first.id, 'first message posted').not.toBeNull();
    expect(second.id, 'second message posted').not.toBeNull();
    expect(second.id, 'distinct message ids = distinct intent keys').not.toBe(first.id);
    expect(first.handles).toEqual([handleOf(DATA.person)]);
    expect(second.handles).toEqual([handleOf(DATA.person)]);
  });

  test(tcTitle(c.reopenNoDuplicate), tcDetails(c.reopenNoDuplicate, MODULE), async ({ notificationGovernancePage: p }, testInfo) => {
    await begin(c.reopenNoDuplicate, testInfo);
    await p.openConversation();
    const [msg] = await p.postMentions(DATA.person, 1, () => text('Gov reopen'));
    expect(msg.id, 'message posted').not.toBeNull();
    const ids = await p.reopenAndListMessageIds();
    expect(ids.filter(id => id === msg.id), 'listed exactly once').toHaveLength(1);
    expect((await p.getMentionHandles(msg.id)).map(h => h.toLowerCase()), 'mentioned exactly once').toEqual([handleOf(DATA.person)]);
  });

  test.describe('burst', () => {
    let burst = [];

    test(tcTitle(c.burstPersisted), tcDetails(c.burstPersisted, MODULE), async ({ notificationGovernancePage: p }, testInfo) => {
      await begin(c.burstPersisted, testInfo);
      await p.openConversation();
      burst = await p.postMentions(DATA.person, BURST_SIZE, i => text(`Gov burst ${i}`));
      expect(burst.every(m => m.id), 'every message of the burst is posted').toBe(true);
      expect(new Set(burst.map(m => m.id)).size, 'distinct ids').toBe(BURST_SIZE);
      for (const m of burst) expect(m.handles, `message ${m.id} mentions the person`).toEqual([handleOf(DATA.person)]);
      await expect(p.feedback, 'no alert while posting').toHaveCount(0);
    });

    test(tcTitle(c.burstPersistedAfterReload), tcDetails(c.burstPersistedAfterReload, MODULE), async ({ notificationGovernancePage: p }, testInfo) => {
      await begin(c.burstPersistedAfterReload, testInfo);
      test.skip(burst.length === 0, 'The burst case did not run.');
      const ids = await p.reopenAndListMessageIds();
      for (const m of burst) expect(ids.filter(id => id === m.id), `message ${m.id} listed once`).toHaveLength(1);
    });
  });

  test(tcTitle(c.burstNoErrorFeedback), tcDetails(c.burstNoErrorFeedback, MODULE), async ({ notificationGovernancePage: p }, testInfo) => {
    await begin(c.burstNoErrorFeedback, testInfo);
    await p.openConversation();
    const posted = await p.postMentions(DATA.person, BURST_SIZE, i => text(`Gov silent ${i}`));
    expect(posted.every(m => m.id), 'burst posted').toBe(true);
    await expect(p.feedback, 'suppression never alerts the author').toHaveCount(0);
  });

  test(tcTitle(c.mentionedCountStable), tcDetails(c.mentionedCountStable, MODULE), async ({ notificationGovernancePage: p }, testInfo) => {
    await begin(c.mentionedCountStable, testInfo);
    const before = await p.readSignalCounts();
    await p.openConversation();
    const posted = await p.postMentions(DATA.person, BURST_SIZE, i => text(`Gov count ${i}`));
    expect(posted.every(m => m.id), 'burst posted').toBe(true);
    const after = await p.readSignalCounts();
    expect(after.mentioned, "the author's own Mentioned count is unchanged").toBe(before.mentioned);
  });

  for (const tc of Object.values(notAutomated)) {
    test(tcTitle(tc), tcDetails(tc, MODULE), async ({}, testInfo) => {
      await begin(tc, testInfo);
      test.skip(true, `Not automated: ${tc.description}`);
    });
  }
});
