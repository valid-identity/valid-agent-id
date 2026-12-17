// How an AI app gets one agent: a message that the owner pastes into it, or the same thing as MCP settings.
// Each agent is an entry of its own, so a project can have just one of them.
import { fileURLToPath } from "node:url";
import { CONNECT, HELLO } from "./jobs.mjs";

// Runs from this folder for now. Once it is on npm, the command becomes npx with the package name.
const commandFor = ({ address }) => ({ command: process.execPath, args: [fileURLToPath(new URL("./index.mjs", import.meta.url)), address] });
const quoted = (part) => (/^[\w@./:\\-]+$/.test(part) ? part : JSON.stringify(part));

export function connectFor(agent) {
  const { command, args } = commandFor(agent);
  const entry = `valid-${agent.name}`;
  const facts = { name: agent.name[0].toUpperCase() + agent.name.slice(1), entry, command: [command, ...args].map(quoted).join(" "), hello: HELLO };
  return { message: CONNECT.replace(/\{(\w+)\}/g, (_, key) => facts[key]), settings: JSON.stringify({ mcpServers: { [entry]: { command, args } } }, null, 2) };
}
