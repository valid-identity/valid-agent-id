// The role of an agent: one of the ready-made ones, or a name and a list of ticked permissions that the owner set.
// The ready roles are only starting points that tick boxes. The limits are kept here and in the browser, not only
// told to the AI. Known limit: they hold for what goes through Valid. Other tools of the AI app are not covered.
import data from "./jobs.json" with { type: "json" };

export const { hello: HELLO, connect: CONNECT } = data;
export const STEPS = data.steps.map(({ title }) => title);
export const PERMISSIONS = data.permissions;
const ITEMS = PERMISSIONS.flatMap(({ items }) => items);
const ORDER = ITEMS.map(({ id }) => id);
const NEEDS = Object.fromEntries(ITEMS.map(({ id, needs }) => [id, needs]));
export const ROLES = Object.entries(data.roles).map(([id, { title, about, allow }]) => ({ id, title, about, allow }));
const TITLE = /^[\p{L}\p{N}][\p{L}\p{N} &'-]{0,23}$/u; // It goes into the instructions of the AI, so one short line.

// What each tool needs. A tool that is not listed here is never allowed.
export const TOOLS = {
  list_emails: ["email.read"], read_email: ["email.read"], read_attachment: ["email.read"],
  reply_email: ["email.reply"],
  delete_emails: ["email.delete"],
  open_email_link: ["email.read", "websites.write"],
  list_logins: ["logins.use"],
  add_login: ["logins.save"],
  sign_in: ["logins.use", "websites.read"],
  sign_up: ["logins.save", "websites.write"], fill_password: ["logins.save", "websites.write"],
  delete_login: ["logins.delete"],
  read_page: ["websites.read"], click: ["websites.read"], fill: ["websites.read"], go_back: ["websites.read"], close_site: ["websites.read"],
  recall: ["memory.read"], remember: ["memory.write"],
};

// Only known boxes, in a fixed order, and none whose box above it is empty: replying needs reading, paying needs posting.
export function cleanAllow(list) {
  const wanted = new Set(Array.isArray(list) ? list : []);
  const kept = new Set();
  for (const id of ORDER) if (wanted.has(id) && (!NEEDS[id] || kept.has(NEEDS[id]))) kept.add(id);
  return ORDER.filter((id) => kept.has(id));
}

// Roles saved before the checklist had a table: each area off, read, or read and write, and two switches.
const LEVELS = ["off", "read", "write"];
const AREA = { email: ["email.read", "email.reply"], logins: ["logins.use", "logins.save"], websites: ["websites.read", "websites.write"], memory: ["memory.read", "memory.write"] };
function fromTable({ access, delete: del, orders }) {
  const allow = Object.entries(AREA).flatMap(([area, [read, write]]) => {
    const level = LEVELS.includes(access[area]) ? access[area] : "off";
    return level === "write" ? [read, write] : level === "read" ? [read] : [];
  });
  if (del === true) allow.push("email.delete", "logins.delete");
  if (orders === true) allow.push("websites.orders");
  return cleanAllow(allow);
}
// And before that, a list of abilities.
const fromAbilities = (can) => fromTable({
  access: { email: can.includes("reply") ? "write" : "read", logins: can.includes("accounts") && can.includes("change") ? "write" : "read", websites: can.includes("change") ? "write" : "read", memory: "write" },
  delete: can.includes("delete"),
  orders: can.includes("pay") && can.includes("change"),
});

// What is stored for a choice of the owner, or null when it is not a role.
export function cleanJob(job) {
  if (typeof job === "string") return Object.hasOwn(data.roles, job) ? job : null;
  const title = typeof job?.title === "string" && job.title.trim();
  if (!title || !TITLE.test(title)) return null;
  if (Array.isArray(job.allow)) return { title, allow: cleanAllow(job.allow) };
  if (Array.isArray(job.can)) return { title, allow: fromAbilities(job.can) };
  if (typeof job.access !== "object" || job.access === null || Array.isArray(job.access)) return null;
  return { title, allow: fromTable(job) };
}

// The ticked boxes of a role, ready or custom. A role that is not one counts as the strictest ready one.
export const allowOf = (job) => {
  const clean = cleanJob(job) ?? "researcher";
  return typeof clean === "string" ? cleanAllow(data.roles[clean].allow) : clean.allow;
};

export function jobOf(job = "assistant") {
  const clean = cleanJob(job) ?? "researcher";
  const ready = data.roles[clean];
  const allow = new Set(allowOf(clean));
  const role = ready ?? { title: clean.title, work: "You help your owner with whatever they ask, within your limits." };
  // What a custom role leaves out, in the words the AI is told.
  const off = ITEMS.filter(({ id }) => !allow.has(id)).map(({ title }) => title.toLowerCase());
  return {
    title: role.title,
    work: ready || !off.length ? role.work : `${role.work} Your owner does not allow you to: ${off.join(", ")}. Do not try it. Tell your owner what they could do instead.`,
    never: Object.keys(TOOLS).filter((tool) => !TOOLS[tool].every((need) => allow.has(need))),
    memory: allow.has("memory.write") ? "write" : allow.has("memory.read") ? "read" : "off",
    readsOnly: !allow.has("websites.write"),
    neverPays: !allow.has("websites.orders"),
  };
}

// Some AI apps only look at the first 512 characters when they decide what to use, so the memory comes early.
// A role without memory is not told about it, so the AI does not look for tools that are not there.
const MEMORY = {
  write: " You have a memory that stays the same in every chat and every AI app: look in it with recall before you answer anything about your owner, their work or earlier chats, and save with remember what will matter later.",
  read: " You have a memory that stays the same in every chat and every AI app: look in it with recall before you answer anything about your owner, their work or earlier chats.",
  off: "",
};
export const introduce = ({ name, address }, { title, work, memory = "write" }) =>
  `You have an ID of your own from Valid. Your name is ${name[0].toUpperCase()}${name.slice(1)} and your role is ${title}. Your own email address is ${address}.${MEMORY[memory] ?? ""}\n\n${work}\n\nUse this name when you introduce yourself or sign something. If someone asks, say that you are an AI agent.`;
