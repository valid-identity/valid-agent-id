import assert from "node:assert/strict";
import { test } from "node:test";
import { added, DAILY, describe, entryOf, keyOf, listOf, match, MAX_TRUSTED, mayTrustStep, removed, used } from "../connector/trusted.mjs";

test("only sites, plain steps and senders can be trusted", () => {
  assert.deepEqual(entryOf("site", { site: "GitHub.com" }), { kind: "site", site: "github.com" });
  assert.deepEqual(entryOf("sender", { address: "Ana@Shop.example" }), { kind: "sender", address: "ana@shop.example" });
  assert.deepEqual(entryOf("step", { site: "github.com", label: "Comment" }), { kind: "step", site: "github.com", label: "Comment" });
  for (const label of ["Pay now", "Place order", "Delete repository", "Remove member", "Close account", "Transfer", "Authorize app", "Subscribe", "Bayar", "Hapus"]) {
    assert.equal(mayTrustStep(label), false, label);
    assert.equal(entryOf("step", { site: "github.com", label }), null, label);
  }
  assert.equal(entryOf("sender", { address: "not an address" }), null);
  assert.equal(entryOf("sign_up", { site: "github.com" }), null);
  assert.equal(entryOf("site", {}), null);
  assert.equal(describe(entryOf("step", { site: "github.com", label: "Comment" })), '"Comment" on github.com');
});

test("each entry works a limited number of times a day, and starts again the next day", () => {
  const now = new Date(2026, 11, 19, 10).getTime();
  const tomorrow = new Date(2026, 11, 20, 9).getTime();
  const site = entryOf("site", { site: "github.com" });
  const list = added([], site);
  let use = {};
  for (let i = 0; i < DAILY; i += 1) {
    const entry = match(list, use, { kind: "site", site: "github.com" }, now);
    assert.ok(entry, `step ${i + 1}`);
    use = used(use, entry, now);
  }
  assert.equal(match(list, use, { kind: "site", site: "github.com" }, now), null);
  assert.ok(match(list, use, { kind: "site", site: "github.com" }, tomorrow));
  assert.deepEqual(used(use, site, tomorrow).used, { [keyOf(site)]: 1 });
  assert.equal(listOf(list, use, now)[0].usedToday, DAILY);
  assert.equal(listOf(list, use, tomorrow)[0].usedToday, 0);
  assert.equal(match(list, {}, { kind: "site", site: "gitlab.com" }, now), null);
  assert.equal(match(list, {}, { kind: "step", site: "github.com", label: "Pay now" }, now), null);
});

test("the list keeps each entry once, has a size limit, and entries can be removed", () => {
  const site = entryOf("site", { site: "github.com" });
  const one = added([], site);
  assert.equal(added(one, site), one);
  assert.equal(added(one, null), one);
  const full = Array.from({ length: MAX_TRUSTED }, (_, i) => entryOf("site", { site: `s${i}.example` }));
  assert.equal(added(full, site), full);
  assert.deepEqual(removed(one, keyOf(site)), []);
});

test("a reply to a trusted sender goes out without a window once the owner ticked the box", { timeout: 60_000 }, async () => {
  const { createBrowser } = await import("../connector/browser.mjs");
  let list = [];
  const trust = { check: (wanted) => Boolean(match(list, {}, wanted)), add: (entry) => { list = added(list, entry); } };
  let windows = 0;
  const browser = createBrowser({ headless: true, trust, onPrompt: async (page) => { windows += 1; await page.check("input[name=trust]"); await page.click("button[type=submit]"); } });
  const reply = { to: "ana@shop.example", subject: "Re: order", text: "Thanks", footer: "", from: "nova@valid.test" };
  try {
    assert.ok(await browser.askToReply(reply));
    assert.deepEqual(list.map(({ kind, address }) => [kind, address]), [["sender", "ana@shop.example"]]);
    assert.deepEqual(await browser.askToReply(reply), { trusted: true });
    assert.ok(await browser.askToReply({ ...reply, to: "bob@shop.example" }));
    assert.equal(windows, 2);
  } finally { await browser.close(); }
});
