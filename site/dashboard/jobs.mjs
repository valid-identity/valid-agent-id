// Copied from app by "npm run card". Change it there.
// The role of an agent: one of the ready-made ones, or a name and an access table that the owner set.
// The table has four areas (email, logins, websites, memory), each off, read, or read and write, and two
// switches (delete, orders). The limits are kept here and in the browser, not only told to the AI.
// Known limit: they hold for what goes through Valid. Other tools of the AI app are not covered.
import data from "../src/jobs.json" with { type: "json" };

export const { hello: HELLO, connect: CONNECT } = data;
export const STEPS = data.steps.map(({ title }) => title);
export const LEVELS = ["off", "read", "write"];
export const AREAS = data.areas;
export const SWITCHES = data.switches;
export const ROLES = Object.entries(data.roles).map(([id, { title, about, access, delete: del, orders }]) => ({ id, title, about, access, delete: del, orders }));
const TITLE = /^[\p{L}\p{N}][\p{L}\p{N} &'-]{0,23}$/u; // It goes into the instructions of the AI, so one short line.

// What each tool needs. A tool that is not listed here is never allowed.
export const TOOLS = {
  list_emails: { email: "read" }, read_email: { email: "read" }, read_attachment: { email: "read" },
  reply_email: { email: "write" },
  delete_emails: { email: "read", delete: true },
  open_email_link: { email: "read", websites: "write" },
  list_logins: { logins: "read" },
  add_login: { logins: "write" },
  sign_in: { logins: "read", websites: "read" },
  sign_up: { logins: "write", websites: "write" }, fill_password: { logins: "write", websites: "write" },
  delete_login: { logins: "read", delete: true },
  read_page: { websites: "read" }, click: { websites: "read" }, fill: { websites: "read" }, go_back: { websites: "read" }, close_site: { websites: "read" },
  recall: { memory: "read" }, remember: { memory: "write" },
};

const atLeast = (have, need) => LEVELS.indexOf(have) >= LEVELS.indexOf(need);
const allows = (role, needs) => Object.entries(needs).every(([key, need]) => (typeof need === "boolean" ? role[key] === need : atLeast(role.access[key], need)));

// Roles saved before the table existed listed abilities instead. They are read the way they were meant.
const fromAbilities = (can) => ({
  access: { email: can.includes("reply") ? "write" : "read", logins: can.includes("accounts") && can.includes("change") ? "write" : "read", websites: can.includes("change") ? "write" : "read", memory: "write" },
  delete: can.includes("delete"),
  orders: can.includes("pay") && can.includes("change"),
});

// What is stored for a choice of the owner, or null when it is not a role.
export function cleanJob(job) {
  if (typeof job === "string") return Object.hasOwn(data.roles, job) ? job : null;
  const title = typeof job?.title === "string" && job.title.trim();
  if (!title || !TITLE.test(title)) return null;
  if (Array.isArray(job.can)) return { title, ...fromAbilities(job.can) };
  if (typeof job.access !== "object" || job.access === null || Array.isArray(job.access)) return null;
  const access = Object.fromEntries(AREAS.map(({ id }) => [id, LEVELS.includes(job.access[id]) ? job.access[id] : "off"]));
  // Paying happens on a website, so it needs websites read and write.
  return { title, access, delete: job.delete === true, orders: job.orders === true && access.websites === "write" };
}

// What a custom role leaves out, in the words the AI is told.
const NOT_ALLOWED = {
  email: { off: "use email", read: "reply to email" },
  logins: { off: "use saved logins", read: "save logins or open new accounts" },
  websites: { off: "open websites", read: "send or change anything on websites" },
  memory: { off: "use your memory", read: "save notes" },
};

// A role that this version does not know gets the strictest one, never the widest.
export function jobOf(job = "assistant") {
  const clean = cleanJob(job) ?? "researcher";
  const ready = data.roles[clean];
  const role = ready ?? { ...clean, work: "You help your owner with whatever they ask, within your limits." };
  const off = [
    ...AREAS.map(({ id }) => NOT_ALLOWED[id][role.access[id]]).filter(Boolean),
    ...SWITCHES.filter(({ id }) => !role[id]).map(({ title }) => title.toLowerCase()),
  ];
  return {
    title: role.title,
    work: ready || !off.length ? role.work : `${role.work} Your owner does not allow you to: ${off.join(", ")}. Do not try it. Tell your owner what they could do instead.`,
    never: Object.keys(TOOLS).filter((tool) => !allows(role, TOOLS[tool])),
    memory: role.access.memory,
    readsOnly: role.access.websites !== "write",
    neverPays: !role.orders,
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
