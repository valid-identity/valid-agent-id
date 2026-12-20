// The Valid program. One runs on a computer, apart from the AI apps. It holds the keys, shows the owner's page, opens
// the sign-in windows and does the work. An AI app only gets a line to it, so it has nothing to steal.
// Known limit: after an update the old one keeps running until the computer restarts.
import { rmSync } from "node:fs";
import { connect, createServer } from "node:net";
import { createBrowser } from "./browser.mjs";
import { ownAddress, phoneQuestions, seal, settings } from "./client.mjs";
import { cleanJob } from "./jobs.mjs";
import { askPhone } from "./phone.mjs";
import { createDesk, isLocked, makeFolder, showPage, socketPath } from "./home.mjs";
import { allAgents, startPage } from "./page.mjs";
import { serve } from "./server.mjs";
import { describe } from "./trusted.mjs";

const ASK_AGAIN_MS = 60_000;
const MAX_LINE = 1_000;

// An address on the owner's domain counts only once email to it has arrived and the agent can answer from there.
const findOwnEmail = (mailbox) => ownAddress.read(mailbox).then((own) => { mailbox.ownEmail = own.canReply && own.arrived ? own.address : undefined; }, () => {});

// The role may have been changed on the website or on another computer, and the newer choice wins. Only a record that
// opens with this agent's keys counts, and an older copy that the server could send back again is ignored.
async function followRole(mailbox) {
  const saved = await settings.read(mailbox).catch(() => null);
  const job = cleanJob(saved?.job);
  const desk = createDesk(mailbox);
  if (job && Number.isInteger(saved.at) && saved.at > desk.jobAt()) desk.setJob(job, saved.at);
}
const catchUp = (mailbox) => Promise.all([findOwnEmail(mailbox), followRole(mailbox)]);

// Everything after this line stays in the connection, for whoever reads on.
function firstLine(socket) {
  return new Promise((resolve, reject) => {
    let start = Buffer.alloc(0);
    const read = (part) => {
      start = Buffer.concat([start, part]);
      const end = start.indexOf("\n");
      if (end < 0) return start.length > MAX_LINE ? reject(new Error("The first line is too long")) : undefined;
      socket.off("data", read).pause();
      if (start.length > end + 1) socket.unshift(start.subarray(end + 1));
      resolve(start.subarray(0, end).toString());
    };
    socket.on("data", read).once("error", reject).once("close", () => reject(new Error("The connection was closed")));
  });
}

// Listens, unless another Valid program already does. A line left behind by one that crashed is taken over.
async function listen(server, path) {
  const tryIt = () => new Promise((resolve, reject) => server.once("error", reject).listen(path, resolve));
  await tryIt().catch(async (error) => {
    if (error.code !== "EADDRINUSE") throw error;
    const running = await new Promise((done) => { const line = connect(path, () => { line.destroy(); done(true); }).once("error", () => done(false)); });
    if (running) throw error;
    rmSync(path, { force: true });
    await tryIt();
  });
}

export async function startHost({ open = showPage, browserFor = createBrowser } = {}) {
  makeFolder();
  const mailboxes = allAgents();
  const working = new Set();
  const waiting = new Map(); // How many question windows each agent has open right now.
  const onWaiting = (address) => (change) => waiting.set(address, (waiting.get(address) ?? 0) + change);
  let page;
  let askedAt = 0;
  const askToUnlock = () => { if (Date.now() - askedAt > ASK_AGAIN_MS) { askedAt = Date.now(); open(page.url); } };

  async function welcome(socket) {
    const { agent, show } = JSON.parse(await firstLine(socket)) ?? {};
    if (show) { open(page.url); return socket.end(`${JSON.stringify({ url: page.url })}\n`); }
    const mailbox = mailboxes.get(agent);
    if (!mailbox) return socket.end(`${JSON.stringify({ error: `${agent} is not on this computer. Run "valid open" to bring it back.` })}\n`);
    // A slow server must not hold up the AI app.
    if (!isLocked(mailbox)) await Promise.race([catchUp(mailbox), new Promise((late) => setTimeout(late, 3_000))]);
    if (socket.destroyed) return; // The AI app did not wait for the answer.
    const base = createDesk(mailbox);
    // Each new line of the activity log goes to the server as one hash, for the hourly seal.
    const note = (entry) => { const head = base.note(entry); if (head) seal.report(mailbox, head).catch(() => {}); };
    const desk = { ...base, note, askToUnlock };
    // A step on the trusted list goes ahead without a window, and gets a line of its own in the sealed log.
    const trust = {
      check(wanted) {
        const entry = desk.useTrust(wanted);
        if (entry) note({ tool: "trusted", ok: true, about: describe(entry) });
        return Boolean(entry);
      },
      add: (wanted) => desk.trust(wanted),
    };
    // Only once the owner paired a phone. Looked up for each question, so pairing later works at once.
    const phone = (title, text) => {
      const paired = desk.saved("phone");
      return paired ? askPhone({ name: mailbox.name, key: paired.key, wallet: paired.wallet, put: (id, sealed) => phoneQuestions.put(mailbox, id, sealed), get: (id) => phoneQuestions.get(mailbox, id) }, title, text) : null;
    };
    const stop = serve(mailbox, browserFor({ name: mailbox.name[0].toUpperCase() + mailbox.name.slice(1), job: desk.job, onWaiting: onWaiting(mailbox.address), trust, phone }), desk, socket, socket, () => working.delete(stop));
    working.add(stop);
    socket.write("{}\n");
  }

  const server = createServer((socket) => {
    socket.on("error", () => socket.destroy());
    welcome(socket).catch(() => socket.destroy());
  });
  await listen(server, socketPath());
  page = await startPage({ mailboxes, onUnlock: catchUp, waitingFor: (mailbox) => waiting.get(mailbox.address) ?? 0 });
  return { page, close: async () => { page.close(); server.close(); await Promise.all([...working].map((stop) => stop())); } };
}

// Reaches the Valid program, and gives back what it says first and the connection.
export async function ask(wish) {
  const socket = connect(socketPath());
  socket.write(`${JSON.stringify(wish)}\n`);
  return { answer: JSON.parse(await firstLine(socket)), socket };
}
