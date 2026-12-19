// Plays the part of the program on the owner's computer, with sample data that stays in this tab.
import { DOMAIN } from "../src/agent.ts";
import { agents, CODE, keep } from "../src/sample.ts";
import { AREAS, cleanJob, CONNECT, HELLO, LEVELS, ROLES, SWITCHES } from "./jobs.mjs";

const COMMAND = "[the command for your computer]"; // A made-up command could be run by mistake.
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const EMAILS = [
  { id: "1", from: "Orbit Hosting <billing@orbit-hosting.example>", subject: "Your December invoice", receivedAt: ago(12), text: "Hello,\n\nYour invoice for December is $24. It is due December 20.\n\nOrbit Hosting" },
  { id: "2", from: "Lina Hart <lina@harbor.example>", subject: "Numbers for the report", receivedAt: ago(95), text: "Hi,\n\nThe numbers you asked for: 1,240 visits in November and 1,515 in December.\n\nLina" },
];
const refuse = (message) => { throw new Error(message); };

function connect({ name }) {
  const facts = { name: name[0].toUpperCase() + name.slice(1), entry: `valid-${name}`, command: COMMAND, hello: HELLO };
  return { message: CONNECT.replace(/\{(\w+)\}/g, (_, key) => facts[key]), settings: JSON.stringify({ mcpServers: { [facts.entry]: { command: COMMAND } } }, null, 2) };
}

const answers = {
  state: () => ({ domain: DOMAIN, setup: "/start/", steps: [], roles: ROLES, areas: AREAS, switches: SWITCHES, levels: LEVELS, agents: agents().map((a) => ({ ...a, connect: connect(a) })) }),
  code: () => ({ code: CODE }),
  emails: (agent, body, query) => {
    const words = (query.get("search") ?? "").toLowerCase();
    return { emails: query.get("sent") ? [] : EMAILS.filter((e) => !agent.gone.includes(e.id) && `${e.from} ${e.subject} ${e.text}`.toLowerCase().includes(words)) };
  },
  email: (agent, body, query) => ({ ...EMAILS.find(({ id }) => id === query.get("id")), to: [agent.address], attachments: [] }),
  "email/delete": (agent, { id }) => { agent.gone.push(id); return {}; },
  logins: (agent) => agent.logins,
  // Only the name of the site and the username are kept. The password goes nowhere.
  "logins/add": (agent, { address, username, twoFactorKey }) => {
    const site = URL.parse(address)?.host || refuse("Enter the full address of the sign-in page, starting with https://");
    agent.logins.push({ id: crypto.randomUUID(), site, username, has2fa: Boolean(twoFactorKey) });
    return {};
  },
  "logins/delete": (agent, { id }) => { agent.logins = agent.logins.filter((l) => l.id !== id); return {}; },
  notes: (agent) => ({ notes: agent.notes }),
  "notes/add": (agent, { text }) => { agent.notes.unshift({ id: crypto.randomUUID(), text: text.trim() || refuse("The note is empty"), savedBy: "owner", savedAt: new Date().toISOString() }); return {}; },
  "notes/delete": (agent, { id }) => { agent.notes = agent.notes.filter((n) => n.id !== id); return {}; },
  activity: () => [],
  trusted: (agent) => ({ trusted: (agent.trusted ??= [{ kind: "site", site: "github.com", key: "site|github.com|", usedToday: 3, daily: 20 }]), daily: 20 }),
  "trusted/add": (agent, { kind, site, address }) => {
    const entry = kind === "site" ? { kind, site: URL.parse(/^https?:/.test(site) ? site : `https://${site}`)?.host || refuse("That is not a website") } : { kind, address: /^[^\s@]+@[^\s@]+$/.test(address) ? address.toLowerCase() : refuse("That is not an email address") };
    (agent.trusted ??= []).push({ ...entry, key: `${kind}|${entry.site ?? entry.address}|`, usedToday: 0, daily: 20 });
    return {};
  },
  "trusted/remove": (agent, { key }) => { agent.trusted = (agent.trusted ?? []).filter((t) => t.key !== key); return {}; },
  today: () => ({ arrived: 5, read: 3, replied: 1, sites: 2, accounts: 0, notes: 2, blocked: 1, waiting: 0 }), // A sample day.
  job: (agent, { job }) => { agent.job = cleanJob(job) ?? refuse("Give the role a name of up to 24 letters and numbers"); return { job: agent.job }; },
  pause: (agent, { paused }) => { agent.paused = paused; return { paused }; },
  address: (agent) => agent.own ?? { address: null, offered: false },
  "address/set": (agent, { address }) => {
    const domain = /^[^\s@]+@([^\s@]+\.[^\s@]+)$/.exec(address)?.[1] ?? refuse("That is not an email address");
    return (agent.own = { address, domain, arrived: false, offered: false, records: [] });
  },
  "address/remove": (agent) => { delete agent.own; return {}; },
  identity: () => ({ agentId: null, open: false }),
  phone: () => ({ paired: false, courier: { on: false, connected: false } }),
  "phone/pair": () => refuse("This is a sample. Pairing a phone works in the Valid program on your computer"),
    "transfer/start": () => refuse("This is a sample. Handing an agent over works in the Valid program on your computer"),
  seal: () => ({ on: false, sealed: null }),
  forget: (agent, { address }, query, list) => { if (address !== agent.address) refuse("Type the full address to remove it"); list.splice(list.indexOf(agent), 1); return {}; },
};

const real = window.fetch;
window.fetch = async (address, options = {}) => {
  const url = new URL(address, location.href);
  if (!url.pathname.startsWith("/api/")) return real(address, options);
  const list = agents();
  const agent = list.find((a) => a.address === options.headers["x-agent"]) ?? list[0];
  try {
    const answer = answers[url.pathname.slice(5)](agent, options.body ? JSON.parse(options.body) : {}, url.searchParams, list);
    if (options.method === "POST") keep(list);
    return Response.json(answer);
  } catch (error) {
    return Response.json({ error: error.message }, { status: 400 });
  }
};
