import assert from "node:assert/strict";
import { test } from "node:test";
import { createBrowser } from "../connector/browser.mjs";

test("a question window counts as waiting until it is answered or closed", { timeout: 60_000 }, async () => {
  const counts = [];
  let total = 0;
  const seen = [];
  const browser = createBrowser({
    headless: true,
    onWaiting: (change) => { total += change; counts.push(total); },
    onPrompt: async (window) => { seen.push(total); await (seen.length === 1 ? window.click("button[type=submit]") : window.close()); },
  });
  try {
    assert.ok(await browser.askToDelete({ site: "github.com", username: "mason" }));
    assert.equal(await browser.askToDelete({ site: "github.com", username: "mason" }), null);
    assert.deepEqual(seen, [1, 1]);
    assert.deepEqual(counts, [1, 0, 1, 0]);
  } finally {
    await browser.close();
  }
});
