// What stays on the owner's computer: who the agent is, its locked keys, what it did, and whether it may work.
import { execFile, execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, deviceKey, hexToBytes, lock, unlock } from "../src/crypto.mjs";
import { added, entryOf, listOf, match, removed, used } from "./trusted.mjs";

const MAC = process.platform === "darwin";
const MAX_LOG_BYTES = 2 * 1024 * 1024;
const KEPT_LINES = 2_000;

const folder = () => process.env.VALID_HOME ?? (MAC ? join(homedir(), "Library/Application Support/Valid") : join(homedir(), ".valid"));
const ADDRESS = /^[a-z0-9][a-z0-9.-]*@[a-z0-9][a-z0-9.-]*$/; // Also the name of its folder, so no slashes.
const agents = () => join(folder(), "agents");
const fileOf = (address, name) => { if (!ADDRESS.test(address)) throw new Error("Unexpected address"); return join(agents(), address, name); };
const write = (path, text) => { mkdirSync(dirname(path), { recursive: true, mode: 0o700 }); writeFileSync(path, text, { mode: 0o600 }); };
const remove = (path) => rmSync(path, { force: true, recursive: true });

// On a Mac the locked keys are in the Keychain, elsewhere in a file that only this user can read. Any program of
// this user can get them there, also an AI app that runs commands. So they are locked with the owner's wallet.
const useKeychain = () => MAC && (!process.env.VALID_HOME || Boolean(process.env.VALID_KEYCHAIN));
const chain = () => (process.env.VALID_KEYCHAIN ? [process.env.VALID_KEYCHAIN] : []);
const quiet = { encoding: "utf8", stdio: ["pipe", "pipe", "ignore"] };

const keyStore = {
  save(address, hex) {
    if (!useKeychain()) return write(fileOf(address, "keys"), hex);
    // Through standard input, because other programs can see the arguments of a command.
    execFileSync("/usr/bin/security", ["-i"], { ...quiet, input: `add-generic-password -U -s Valid -a "${address}" -l "Valid: ${address}" -w ${hex}${chain().map((c) => ` "${c}"`).join("")}\n` });
    if (this.load(address) !== hex) throw new Error("The Keychain did not save the keys");
  },
  load: (address) => (useKeychain() ? execFileSync("/usr/bin/security", ["find-generic-password", "-s", "Valid", "-a", address, "-w", ...chain()], quiet) : readFileSync(fileOf(address, "keys"), "utf8")).trim(),
  remove(address) {
    if (!useKeychain()) return remove(fileOf(address, "keys"));
    try { execFileSync("/usr/bin/security", ["delete-generic-password", "-s", "Valid", "-a", address, ...chain()], quiet); } catch { /* It was not there. */ }
  },
};

const readAbout = (address) => { try { return JSON.parse(readFileSync(fileOf(address, "agent.json"), "utf8")); } catch { return null; } };
const writeAbout = (about) => {
  // Put in place in one go, because a running connector reads the job at any moment.
  const path = fileOf(about.address, "agent.json");
  write(`${path}.new`, JSON.stringify(about, null, 2));
  renameSync(`${path}.new`, path);
};

const encode = (value) => new TextEncoder().encode(value);
const decode = (bytes) => new TextDecoder().decode(bytes);
// Tied to these three, so nobody can send the agent to another server by changing the file.
const keysOf = ({ server, name, address }) => JSON.stringify(["keys", server, name, address]);

export function saveMailbox({ server, name, address, job, code, signature, boxSecret, authSecret, vaultSecret }) {
  const path = fileOf(address, "agent.json"); // Checks the address before it goes into a command.
  if (existsSync(path)) throw new Error("This agent is already here");
  const keys = new Uint8Array([...boxSecret, ...authSecret, ...vaultSecret, ...encode(code)]);
  keyStore.save(address, bytesToHex(lock(keys, deviceKey(signature), keysOf({ server, name, address }))));
  writeSettings({ address, vaultSecret }, { job, paused: false });
  writeAbout({ server, name, address, job, since: Date.now() }); // Last, because from here on the agent counts as here.
}

export const listAgents = () => (existsSync(agents()) ? readdirSync(agents()).filter((a) => ADDRESS.test(a)).map(readAbout).filter(Boolean).sort((a, b) => a.since - b.since).map(({ address }) => address) : []);

// An agent as anyone on this computer can see it. The keys come with unlockMailbox.
export const lockedMailbox = readAbout;
export const isLocked = (mailbox) => !mailbox.vaultSecret;

// Puts the keys into the mailbox if this signature fits. An agent that is already open keeps its settings, so an old
// copy of the file can't come back while it works.
export function unlockMailbox(mailbox, signature) {
  let keys;
  try { keys = unlock(hexToBytes(keyStore.load(mailbox.address)), deviceKey(signature), keysOf(mailbox)); } catch { return false; }
  if (!isLocked(mailbox)) return true;
  const [boxSecret, authSecret, vaultSecret] = [0, 32, 64].map((start) => keys.slice(start, start + 32));
  Object.assign(mailbox, { boxSecret, authSecret, vaultSecret, code: decode(keys.slice(96)) });
  mailbox.settings = readSettings(mailbox);
  return true;
}

export function lockMailbox(mailbox) {
  for (const key of ["boxSecret", "authSecret", "vaultSecret"]) { mailbox[key]?.fill(0); delete mailbox[key]; }
  delete mailbox.code;
  delete mailbox.settings;
}

// The role and Stop, locked so that a program can't change them. When they don't open, the agent is stopped.
const writeSettings = ({ address, vaultSecret }, settings) => write(fileOf(address, "settings"), bytesToHex(lock(encode(JSON.stringify(settings)), vaultSecret, "settings")));
function readSettings({ address, vaultSecret }) {
  try { return JSON.parse(decode(unlock(hexToBytes(readFileSync(fileOf(address, "settings"), "utf8")), vaultSecret, "settings"))); } catch { return { job: "researcher", paused: true }; }
}

export function forgetMailbox(address) {
  keyStore.remove(address);
  remove(fileOf(address, "."));
}

// A payment that the server has not counted yet. Kept until it has, so closing the page never loses it.
const paymentFile = () => join(folder(), "payment");
export const unfinishedPayment = { read: () => { try { return readFileSync(paymentFile(), "utf8"); } catch { return null; } }, keep: (tx) => write(paymentFile(), tx), done: () => remove(paymentFile()) };

// Opens the owner's page in their browser, through a file that takes it there and is gone after a few seconds. The
// address carries a pass, and as an argument of the "open" command other users of this computer could read it.
export function doorTo(url) {
  const path = join(folder(), "open.html");
  write(path, `<!doctype html><meta name="referrer" content="no-referrer"><title>Valid</title><script>location.replace(${JSON.stringify(url)})</script>`);
  setTimeout(() => remove(path), 15_000).unref();
  return path;
}
export function showPage(url) {
  const [program, ...args] = { darwin: ["open"], win32: ["cmd", "/c", "start", ""] }[process.platform] ?? ["xdg-open"];
  execFile(program, [...args, doorTo(url)], () => {}); // Without a browser here, the owner uses the address in the terminal.
}

// Where the AI apps reach the Valid program. The folder is closed to other users of this computer.
export function socketPath() {
  if (process.platform === "win32") return `\\\\.\\pipe\\valid-${bytesToHex(sha256(encode(folder()))).slice(0, 16)}`;
  const path = join(folder(), "sock");
  // The system cuts off a longer one without a word, and the line would end up somewhere else.
  if (encode(path).length > 100) throw new Error(`The path of the Valid folder is too long: ${folder()}. Set VALID_HOME to a shorter one`);
  return path;
}
export const makeFolder = () => mkdirSync(folder(), { recursive: true, mode: 0o700 });

// What the owner sees and decides about one agent.
export function createDesk(mailbox) {
  const file = (name) => fileOf(mailbox.address, name);
  const here = () => existsSync(file("agent.json"));
  const change = (next) => { mailbox.settings = { ...mailbox.settings, ...next }; writeSettings(mailbox, mailbox.settings); };
  const logHead = () => { try { return readFileSync(file("log-head"), "utf8"); } catch { return null; } };
  return {
    // While locked, the role in the open file only decides which tools are listed. None of them works then.
    job: () => mailbox.settings?.job ?? mailbox.job ?? "none",
    // "at" is when the owner chose it, here or on the website, so the newer choice wins wherever it was made.
    setJob: (job, at = Date.now()) => {
      const { server, name, address, since } = mailbox; // Not from the file, which another program may have changed.
      change({ job, jobAt: at });
      mailbox.job = job;
      writeAbout({ server, name, address, job, since });
    },
    jobAt: () => mailbox.settings?.jobAt ?? 0,
    locked: () => isLocked(mailbox),
    // A hand-over to another wallet, on either side. In the locked settings, because they hold keys.
    saved: (key) => mailbox.settings?.[key],
    save: (key, value) => change({ [key]: value }),
    // A connector that still runs after its address was removed here must stop too.
    paused: () => !here() || Boolean(mailbox.settings?.paused),
    pause: (paused) => change({ paused }),
    // When an AI app last started this agent.
    met: () => { if (here()) write(file("connected"), String(Date.now())); },
    metAt: () => { try { return Number(readFileSync(file("connected"), "utf8")); } catch { return null; } },
    // Locked, because it says where the agent has accounts and who writes to it. Returns the new head of a
    // chain of keyed hashes over every line, which the hourly seal puts on Robinhood Chain. The server sees
    // only the head: without the owner's keys it says nothing, and no line can be changed or left out later.
    note(entry) {
      if (!here()) return null; // Removed from this computer, so it leaves nothing new behind.
      const line = bytesToHex(lock(encode(JSON.stringify({ time: Date.now(), ...entry })), mailbox.vaultSecret, "activity"));
      appendFileSync(file("activity"), `${line}\n`, { mode: 0o600 });
      const head = bytesToHex(hmac(sha256, mailbox.vaultSecret, encode(`valid/log/${logHead() ?? ""}/${line}`)));
      write(file("log-head"), head);
      // Known limit: two connectors trimming at the same moment can lose a line, use a database if that ever matters
      if (statSync(file("activity")).size > MAX_LOG_BYTES) {
        writeFileSync(file("activity.new"), `${readFileSync(file("activity"), "utf8").trim().split("\n").slice(-KEPT_LINES).join("\n")}\n`, { mode: 0o600 });
        renameSync(file("activity.new"), file("activity"));
      }
      return head;
    },
    logHead,
    // What the owner chose not to be asked about again. In the locked settings, so no other program can add to it.
    trusted: () => (isLocked(mailbox) ? [] : listOf(mailbox.settings?.trusted, mailbox.settings?.trustUse)),
    trust(wanted) {
      const entry = !isLocked(mailbox) && entryOf(wanted?.kind, wanted ?? {});
      if (!entry) return false;
      const next = added(mailbox.settings?.trusted, entry);
      if (next !== mailbox.settings?.trusted) change({ trusted: next });
      return true;
    },
    untrust: (key) => { if (!isLocked(mailbox)) change({ trusted: removed(mailbox.settings?.trusted, key) }); },
    // The entry that lets this step go ahead without a window, counted for today, or null to ask as usual.
    useTrust(wanted) {
      if (isLocked(mailbox) || !here()) return null;
      const entry = match(mailbox.settings?.trusted, mailbox.settings?.trustUse, wanted);
      if (entry) change({ trustUse: used(mailbox.settings?.trustUse, entry) });
      return entry;
    },
    activity(limit = 200) {
      if (!existsSync(file("activity"))) return [];
      return readFileSync(file("activity"), "utf8").trim().split("\n").slice(-limit).reverse().flatMap((line) => {
        try { return [JSON.parse(decode(unlock(hexToBytes(line), mailbox.vaultSecret, "activity")))]; } catch { return []; }
      });
    },
  };
}
