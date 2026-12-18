// Copied from app by "npm run card". Change it there.
// The role of an agent: one of the ready-made ones, or a name and abilities that the owner picked.
// The limits are kept here and in the browser, not only told to the AI.
// Known limit: they hold for what goes through Valid. Other tools of the AI app are not covered.
import data from "../src/jobs.json" with { type: "json" };

export const { hello: HELLO, connect: CONNECT } = data;
export const STEPS = data.steps.map(({ title }) => title);
export const ABILITIES = data.abilities.map(({ id, title, about, needs }) => ({ id, title, about, needs }));
export const ROLES = Object.entries(data.roles).map(([id, { title, about, can }]) => ({ id, title, about, can }));
const TITLE = /^[\p{L}\p{N}][\p{L}\p{N} &'-]{0,23}$/u; // It goes into the instructions of the AI, so one short line.

// What is stored for a choice of the owner, or null when it is not a role.
export function cleanJob(job) {
  if (typeof job === "string") return Object.hasOwn(data.roles, job) ? job : null;
  const title = typeof job?.title === "string" && job.title.trim();
  if (!title || !TITLE.test(title) || !Array.isArray(job.can)) return null;
  const can = data.abilities.filter(({ id }) => job.can.includes(id));
  return { title, can: can.filter(({ needs }) => !needs || can.some(({ id }) => id === needs)).map(({ id }) => id) };
}

// A role that this version does not know gets the strictest one, never the widest.
export function jobOf(job = "assistant") {
  const clean = cleanJob(job) ?? "researcher";
  const role = data.roles[clean] ?? { ...clean, work: "You help your owner with whatever they ask, within your limits." };
  const off = data.abilities.filter(({ id }) => !role.can.includes(id));
  return {
    title: role.title,
    work: data.roles[clean] || !off.length ? role.work : `${role.work} Your owner does not allow you to: ${off.map(({ title }) => title.toLowerCase()).join(", ")}. Do not try it. Tell your owner what they could do instead.`,
    never: off.flatMap(({ tools }) => tools),
    readsOnly: !role.can.includes("change"),
    neverPays: !role.can.includes("pay"),
  };
}

// Some AI apps only look at the first 512 characters when they decide what to use, so the memory comes early.
export const introduce = ({ name, address }, { title, work }) =>
  `You have an ID of your own from Valid. Your name is ${name[0].toUpperCase()}${name.slice(1)} and your role is ${title}. Your own email address is ${address}. You have a memory that stays the same in every chat and every AI app: look in it with recall before you answer anything about your owner, their work or earlier chats, and save with remember what will matter later.\n\n${work}\n\nUse this name when you introduce yourself or sign something. If someone asks, say that you are an AI agent.`;
