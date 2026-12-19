// How an AI app gets one agent: a message that the owner pastes into it, or the same thing as MCP settings.
// Each agent is an entry of its own, so a project can have just one of them.
import { fileURLToPath } from "node:url";
import { PUBLISHED } from "../src/place.mjs";
import { CONNECT, HELLO } from "./jobs.mjs";

// From npm, the AI app starts the same package with npx (npx keeps its copy in a cache that can be cleared, so
// no path into it). From a copy of the repository, it starts this folder's program.
const commandFor = ({ address }) => (PUBLISHED
  ? { command: "npx", args: ["-y", "valid-agent-id", address] }
  : { command: process.execPath, args: [fileURLToPath(new URL("./index.mjs", import.meta.url)), address] });
const quoted = (part) => (/^[\w@./:\\-]+$/.test(part) ? part : JSON.stringify(part));

export function connectFor(agent) {
  const { command, args } = commandFor(agent);
  const entry = `valid-${agent.name}`;
  const facts = { name: agent.name[0].toUpperCase() + agent.name.slice(1), entry, command: [command, ...args].map(quoted).join(" "), hello: HELLO };
  return { message: CONNECT.replace(/\{(\w+)\}/g, (_, key) => facts[key]), settings: JSON.stringify({ mcpServers: { [entry]: { command, args } } }, null, 2) };
}
