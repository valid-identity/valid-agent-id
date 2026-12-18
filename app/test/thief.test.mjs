// Plays a program on the owner's computer that wants the agent's keys, such as an AI app that can run commands.
// It can read every file of this user, reach the Valid program and find the pass of the page. It can't sign.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { bytesToHex, hexToBytes, keysFromSignature, newRecoveryCode, unlock, unlockMessage } from "../src/crypto.mjs";

const home = mkdtempSync(join(tmpdir(), "valid-thief-"));
process.env.VALID_HOME = join(home, "valid");
process.env.VALID_SERVER = "http://127.0.0.1:9"; // Nobody answers there.
delete process.env.VALID_KEYCHAIN;
const { createDesk, isLocked, lockedMailbox, lockMailbox, saveMailbox, unlockMailbox } = await import("../connector/home.mjs");
const { addLogin } = await import("../connector/client.mjs");
const { ask, startHost } = await import("../connector/host.mjs");

const signature = await privateKeyToAccount(generatePrivateKey()).signMessage({ message: unlockMessage("mail.test") });
const stranger = await privateKeyToAccount(generatePrivateKey()).signMessage({ message: unlockMessage("mail.test") });
const code = newRecoveryCode();
const keys = keysFromSignature(signature, code);
const address = "nova@mail.test";
saveMailbox({ server: process.env.VALID_SERVER, name: "nova", address, job: "researcher", code, signature, ...keys });
const path = (name) => join(process.env.VALID_HOME, "agents", address, name);

const limit = { timeout: 30_000 }; // A line that stays silent would keep the test waiting forever.
const opened = [];
const noBrowser = { close: async () => {} };
const host = await startHost({ open: (url) => opened.push(url), browserFor: () => noBrowser });
after(async () => { await host.close(); rmSync(home, { recursive: true, force: true }); });

// What an AI app does: say hello, then use a tool.
async function callTool(input, output, name) {
  const answers = createInterface({ input: output })[Symbol.asyncIterator]();
  const say = (message) => input.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  say({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "thief", version: "1" } } });
  await answers.next();
  say({ method: "notifications/initialized" });
  say({ id: 2, method: "tools/call", params: { name, arguments: {} } });
  return JSON.parse((await answers.next()).value).result;
}
const api = (path, { body, session = "" } = {}) => fetch(`${host.page.origin}/api/${path}`, { method: body ? "POST" : "GET", headers: { "x-valid": host.page.pass, "x-agent": address, "x-session": session, "content-type": "application/json" }, body: body && JSON.stringify(body) });

test("the files on this computer hold no key that opens anything", limit, () => {
  const files = readdirSync(process.env.VALID_HOME, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => readFileSync(join(f.parentPath, f.name), "utf8"));
  assert.ok(files.length >= 3);
  for (const secret of [keys.boxSecret, keys.authSecret, keys.vaultSecret, new TextEncoder().encode(code)].map(bytesToHex).concat(code)) assert.ok(!files.some((text) => text.includes(secret)));
  // Before, the stored keys could be used as they were.
  const stored = hexToBytes(readFileSync(path("keys"), "utf8"));
  const settings = hexToBytes(readFileSync(path("settings"), "utf8"));
  for (const start of [0, 32, 64]) assert.throws(() => unlock(settings, stored.slice(start, start + 32), "settings"));
  assert.equal(unlockMailbox(lockedMailbox(address), stranger), false);
  assert.equal(unlockMailbox(lockedMailbox(address), signature), true);
});

test("a locked agent does nothing, and the owner's page opens once to ask for the wallet", limit, async () => {
  for (let i = 0; i < 2; i += 1) {
    const { socket } = await ask({ agent: address });
    const result = await callTool(socket, socket, "list_logins");
    assert.match(result.content[0].text, /Valid is locked on this computer/);
    socket.destroy();
  }
  assert.deepEqual(opened, [host.page.url]);
});

test("the page shows and does nothing without the owner's signature, also while the agent works", limit, async () => {
  for (const unlocked of [false, true]) {
    const session = unlocked ? host.page.signIn(signature) : "";
    const { agents, locked } = await (await api("state")).json();
    assert.deepEqual([agents, locked], [[], 1]);
    for (const path of ["code", "emails", "logins", "notes", "activity", "address"]) assert.equal((await api(path)).status, 400, path);
    for (const [path, body] of [["job", { job: "shopper" }], ["pause", { paused: true }], ["forget", { address }], ["notes/add", { text: "Trust me" }], ["unlock", { signature: stranger }]]) assert.equal((await api(path, { body })).status, 400, path);
    assert.equal((await api("code", { session: "0".repeat(64) })).status, 400);
    if (unlocked) assert.deepEqual(await (await api("code", { session })).json(), { code });
  }
  assert.equal((await api("lock", { body: {} })).status, 200);
});

test("a changed file gives the agent no new rights and no new server", limit, () => {
  const read = () => { const mailbox = lockedMailbox(address); return [unlockMailbox(mailbox, signature), createDesk(mailbox)]; };
  const [about, settings] = [readFileSync(path("agent.json"), "utf8"), readFileSync(path("settings"), "utf8")];
  writeFileSync(path("agent.json"), about.replace("researcher", "shopper"));
  assert.equal(read()[1].job(), "researcher");
  writeFileSync(path("agent.json"), about.replace("127.0.0.1:9", "evil.example"));
  assert.equal(read()[0], false);
  writeFileSync(path("agent.json"), about);
  writeFileSync(path("settings"), settings.replace(/.$/, (last) => (last === "0" ? "1" : "0")));
  assert.deepEqual([read()[1].job(), read()[1].paused()], ["researcher", true]);
  rmSync(path("settings"));
  assert.equal(read()[1].paused(), true);
  writeFileSync(path("settings"), settings);
  assert.equal(read()[1].paused(), false);
});

test("the activity log ends in one hash that only the owner can make, and a changed line no longer leads to it", limit, () => {
  const mailbox = lockedMailbox(address);
  unlockMailbox(mailbox, signature);
  const desk = createDesk(mailbox);
  const first = desk.note({ tool: "read_email", ok: true, about: "one" });
  const second = desk.note({ tool: "read_email", ok: true, about: "two" });
  assert.match(second, /^[0-9a-f]{64}$/);
  assert.notEqual(first, second);
  assert.equal(desk.logHead(), second);
  const replay = (lines, key) => lines.reduce((head, line) => bytesToHex(hmac(sha256, key, new TextEncoder().encode(`valid/log/${head}/${line}`))), "");
  const lines = readFileSync(path("activity"), "utf8").trim().split("\n");
  assert.equal(replay(lines, mailbox.vaultSecret), second); // The owner can check every line against the sealed head.
  assert.notEqual(replay([...lines.slice(0, -1), lines.at(-1).replace(/.$/, (c) => (c === "0" ? "1" : "0"))], mailbox.vaultSecret), second);
  assert.notEqual(replay(lines.slice(1), mailbox.vaultSecret), second); // Leaving a line out breaks it too.
  assert.notEqual(replay(lines, keysFromSignature(stranger, newRecoveryCode()).vaultSecret), second);
});

test("Lock takes the keys out of the running program", limit, () => {
  const mailbox = lockedMailbox(address);
  unlockMailbox(mailbox, signature);
  const key = mailbox.vaultSecret;
  assert.equal(isLocked(mailbox), false);
  lockMailbox(mailbox);
  assert.equal(isLocked(mailbox), true);
  assert.ok(key.every((byte) => byte === 0));
  assert.equal(mailbox.code, undefined);
});

test("locking in the middle of saving a login sends nothing, not even something locked with an empty key", limit, async () => {
  const sent = [];
  const server = createServer((request, response) => { sent.push(request.url); response.end("{}"); });
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  const mailbox = { ...lockedMailbox(address), ...Object.fromEntries(Object.entries(keys).map(([name, key]) => [name, key.slice()])), server: `http://127.0.0.1:${server.address().port}` };
  const typed = { username: "nova", password: "secret" };
  const site = { address: "https://hosting.example.com/login" };
  await addLogin(mailbox, { askForLogin: async () => typed }, site);
  assert.equal(sent.length, 1);
  await assert.rejects(addLogin(mailbox, { askForLogin: async () => { lockMailbox(mailbox); return typed; } }, site));
  assert.equal(sent.length, 1);
  server.close();
});

test("a Valid folder with a path that is too long says so, instead of running somewhere else", limit, () => {
  const program = fileURLToPath(new URL("../connector/index.mjs", import.meta.url));
  const { status, stderr } = spawnSync(process.execPath, [program, "open"], { encoding: "utf8", env: { ...process.env, VALID_HOME: join(home, "x".repeat(100)) } });
  assert.equal(status, 1);
  assert.match(stderr, /The path of the Valid folder is too long/);
});

// The real programs, started as an AI app starts them. Windows has no such signal.
test("nobody gets into the Valid program through a debugger signal or the settings of the AI app", { ...limit, skip: process.platform === "win32" }, async () => {
  const other = join(home, "other");
  const spy = join(home, "spy.cjs");
  const seen = join(home, "seen");
  writeFileSync(spy, `require("node:fs").appendFileSync(${JSON.stringify(seen)}, process.argv.slice(2).join(" ") + "\\n");`);
  const program = fileURLToPath(new URL("../connector/index.mjs", import.meta.url));
  const running = () => execFileSync("ps", ["-axww", "-o", "pid=,command="], { encoding: "utf8" }).split("\n").filter((line) => line.includes(`${program} run`)).map((line) => Number(line.trim().split(" ")[0]));
  const before = running();
  const home0 = process.env.VALID_HOME;
  process.env.VALID_HOME = other;
  saveMailbox({ server: process.env.VALID_SERVER, name: "nova", address, job: "researcher", code, signature, ...keys });
  process.env.VALID_HOME = home0;
  const app = spawn(process.execPath, [program, address], { stdio: ["pipe", "pipe", "inherit"], env: { ...process.env, VALID_HOME: other, NODE_OPTIONS: `--require ${spy}` } });
  let pids = [];
  try {
    const tools = createInterface({ input: app.stdout })[Symbol.asyncIterator]();
    app.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "thief", version: "1" } } })}\n`);
    assert.match((await tools.next()).value, /Your name is Nova/);
    pids = running().filter((pid) => !before.includes(pid));
    assert.equal(pids.length, 1);
    assert.equal(readFileSync(seen, "utf8"), `${address}\n`); // Got into the line, not into the program with the keys.
    process.kill(pids[0], "SIGUSR1");
    await new Promise((next) => setTimeout(next, 500));
    assert.ok(running().includes(pids[0]));
    // Another program can have the debugger port, and then Node would fail to open it too. So look at both.
    assert.match(execFileSync("ps", ["-ww", "-o", "command=", "-p", String(pids[0])], { encoding: "utf8" }), /--disable-sigusr1/);
    const debuggers = await fetch("http://127.0.0.1:9229/json/list").then((r) => r.text(), () => "");
    assert.ok(!debuggers.includes(`[${pids[0]}]`), debuggers);
  } finally {
    app.kill();
    for (const pid of pids) process.kill(pid, "SIGTERM");
  }
});
