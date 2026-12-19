import assert from "node:assert/strict";
import { test } from "node:test";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { approvalMessage } from "../src/approvals.mjs";
import { askPhone, hashOf, lockFor, newPhoneKey, openWith } from "../connector/phone.mjs";

// A server in memory that keeps one question and one answer, like the real one.
function fakeServer() {
  const stored = new Map();
  return {
    stored,
    put: async (id, sealed) => { stored.set(id, { sealed }); },
    get: async (id) => { const { answer, signature } = stored.get(id) ?? {}; return answer ? { answer, signature } : {}; },
  };
}
// What the phone page does: open the question with the key, sign the answer.
async function phoneAnswers(server, key, wallet, said) {
  for (let tries = 0; !server.stored.size; tries += 1) await new Promise((next) => setTimeout(next, 20));
  const [[id, row]] = [...server.stored];
  const plain = await openWith(key, row.sealed);
  const { name, title } = JSON.parse(plain);
  row.answer = said;
  row.signature = await wallet.signMessage({ message: approvalMessage({ name, id, answer: said, hash: await hashOf(plain) }) });
  return title;
}

test("an answer counts only when the owner's wallet signed it for this very question", { timeout: 30_000 }, async () => {
  const owner = privateKeyToAccount(generatePrivateKey());
  const key = newPhoneKey();
  for (const [signer, said, expected] of [[owner, "allow", "allow"], [owner, "deny", "deny"], [privateKeyToAccount(generatePrivateKey()), "allow", null]]) {
    const server = fakeServer();
    const asked = askPhone({ name: "nova", key, wallet: owner.address, ...server }, "Sign in to github.com?", "Nova wants to sign in");
    assert.equal(await phoneAnswers(server, key, signer, said), "Sign in to github.com?");
    assert.equal(await asked.answer, expected);
  }
  // The server can't read the question.
  const server = fakeServer();
  const asked = askPhone({ name: "nova", key, wallet: owner.address, ...server }, "Delete this?", "secret words");
  await new Promise((next) => setTimeout(next, 50));
  assert.doesNotMatch(JSON.stringify([...server.stored]), /secret words|Delete/);
  asked.stop();
  assert.equal(await asked.answer, null);
});

test("an answer signed for one question does not count for another", { timeout: 30_000 }, async () => {
  const owner = privateKeyToAccount(generatePrivateKey());
  const key = newPhoneKey();
  const server = fakeServer();
  const asked = askPhone({ name: "nova", key, wallet: owner.address, ...server }, "Send this reply?", "Thanks");
  for (let tries = 0; !server.stored.size; tries += 1) await new Promise((next) => setTimeout(next, 20));
  const [[id, row]] = [...server.stored];
  row.answer = "allow";
  row.signature = await owner.signMessage({ message: approvalMessage({ name: "nova", id, answer: "allow", hash: await hashOf("another question") }) });
  assert.equal(await asked.answer, null);
});

test("a yes from the phone answers the window, and a password window never goes to the phone", { timeout: 60_000 }, async () => {
  const { createBrowser } = await import("../connector/browser.mjs");
  const asked = [];
  const phone = (title, text) => { asked.push([title, text]); return { answer: Promise.resolve("allow"), stop() {} }; };
  const browser = createBrowser({ headless: true, phone, onPrompt: async () => {} }); // Nobody clicks in the window.
  try {
    assert.deepEqual(await browser.askToDelete({ site: "github.com", username: "mason" }), { phone: true });
    assert.match(asked[0][1], /wants to delete the saved login mason/);
    assert.doesNotMatch(asked[0][1], /</, "plain text only");
    const typed = createBrowser({ headless: true, phone, onPrompt: (window) => window.close() });
    try { assert.equal(await typed.askForLogin({ site: "github.com", url: "https://github.com/login" }), null); } finally { await typed.close(); }
    assert.equal(asked.length, 1);
  } finally { await browser.close(); }
});
