// What stays on the owner's computer: who the agent is, its keys, what it did, and whether it may work.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { bytesToHex, hexToBytes, lock, unlock } from "../src/crypto.mjs";

const MAC = process.platform === "darwin";
const MAX_LOG_BYTES = 2 * 1024 * 1024;
const KEPT_LINES = 2_000;

const folder = () => process.env.VALID_HOME ?? (MAC ? join(homedir(), "Library/Application Support/Valid") : join(homedir(), ".valid"));
const ADDRESS = /^[a-z0-9][a-z0-9.-]*@[a-z0-9][a-z0-9.-]*$/; // Also the name of its folder, so no slashes.
const agents = () => join(folder(), "agents");
const fileOf = (address, name) => { if (!ADDRESS.test(address)) throw new Error("Unexpected address"); return join(agents(), address, name); };
const write = (path, text) => { mkdirSync(dirname(path), { recursive: true, mode: 0o700 }); writeFileSync(path, text, { mode: 0o600 }); };
const remove = (path) => rmSync(path, { force: true, recursive: true });

// On a Mac the keys are in the Keychain, so they are not in a file that an app or a backup can
// pick up. Elsewhere they are in a file that only this user can read.
// Known limit: another program running as this user can still ask the Keychain for them.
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

export function saveMailbox({ server, name, address, job, code, boxSecret, authSecret, vaultSecret }) {
  const path = fileOf(address, "agent.json"); // Checks the address before it goes into a command.
  if (existsSync(path)) throw new Error("This agent is already here");
  keyStore.save(address, [boxSecret, authSecret, vaultSecret, new TextEncoder().encode(code)].map(bytesToHex).join(""));
  writeAbout({ server, name, address, job, since: Date.now() });
}

export const listAgents = () => (existsSync(agents()) ? readdirSync(agents()).filter((a) => ADDRESS.test(a)).map(readAbout).filter(Boolean).sort((a, b) => a.since - b.since).map(({ address }) => address) : []);

export function readMailbox(address) {
  const saved = readAbout(address);
  if (!saved) return null;
  const keys = keyStore.load(address);
  const [boxSecret, authSecret, vaultSecret] = [0, 64, 128].map((start) => hexToBytes(keys.slice(start, start + 64)));
  return { ...saved, boxSecret, authSecret, vaultSecret, code: new TextDecoder().decode(hexToBytes(keys.slice(192))) };
}

export function forgetMailbox(address) {
  keyStore.remove(address);
  remove(fileOf(address, "."));
}

// A payment that the server has not counted yet. Kept until it has, so closing the page never loses it.
const paymentFile = () => join(folder(), "payment");
export const unfinishedPayment = { read: () => { try { return readFileSync(paymentFile(), "utf8"); } catch { return null; } }, keep: (tx) => write(paymentFile(), tx), done: () => remove(paymentFile()) };

// A page that takes the browser to the given address, and is gone after a few seconds. The address
// carries a pass, and as an argument of the "open" command other users of this computer could read it.
export function doorTo(url) {
  const path = join(folder(), "open.html");
  write(path, `<!doctype html><meta name="referrer" content="no-referrer"><title>Valid</title><script>location.replace(${JSON.stringify(url)})</script>`);
  setTimeout(() => remove(path), 15_000).unref();
  return path;
}

// The connector and the owner's page are separate programs. They meet in these files.
export function createDesk(mailbox) {
  const file = (name) => fileOf(mailbox.address, name);
  const here = () => existsSync(file("agent.json"));
  return {
    job: () => readAbout(mailbox.address)?.job ?? "none",
    setJob: (job) => writeAbout({ ...readAbout(mailbox.address), job }),
    // A connector that still runs after its address was removed here must stop too.
    paused: () => existsSync(file("paused")) || !here(),
    pause: (yes) => (yes ? write(file("paused"), "") : remove(file("paused"))),
    // When an AI app last started this agent.
    met: () => { if (here()) write(file("connected"), String(Date.now())); },
    metAt: () => { try { return Number(readFileSync(file("connected"), "utf8")); } catch { return null; } },
    // Locked, because it says where the agent has accounts and who writes to it.
    note(entry) {
      if (!here()) return; // Removed from this computer, so it leaves nothing new behind.
      const line = bytesToHex(lock(new TextEncoder().encode(JSON.stringify({ time: Date.now(), ...entry })), mailbox.vaultSecret, "activity"));
      appendFileSync(file("activity"), `${line}\n`, { mode: 0o600 });
      // Known limit: two connectors trimming at the same moment can lose a line, use a database if that ever matters
      if (statSync(file("activity")).size > MAX_LOG_BYTES) {
        writeFileSync(file("activity.new"), `${readFileSync(file("activity"), "utf8").trim().split("\n").slice(-KEPT_LINES).join("\n")}\n`, { mode: 0o600 });
        renameSync(file("activity.new"), file("activity"));
      }
    },
    activity(limit = 200) {
      if (!existsSync(file("activity"))) return [];
      return readFileSync(file("activity"), "utf8").trim().split("\n").slice(-limit).reverse().flatMap((line) => {
        try { return [JSON.parse(new TextDecoder().decode(unlock(hexToBytes(line), mailbox.vaultSecret, "activity")))]; } catch { return []; }
      });
    },
  };
}
