// Asks the real Codex to read an email and sign in to a local fake site through the connector.
// Uses the Codex account on this computer, but none of its settings, and changes nothing there.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { startSites } from "./fake-sites.mjs";

const dir = mkdtempSync(join(tmpdir(), "agent-email-codex-"));
const tag = crypto.randomUUID().slice(0, 8);
const [MAILBOX_FILE, USER_FILE] = ["mailbox", "user"].map((name) => join(dir, `${name}.json`));
execFileSync(process.execPath, ["scripts/setup.mjs", `x-${tag}`], { env: { ...process.env, MAILBOX_FILE } });
execFileSync(process.execPath, ["scripts/send-test-email.mjs", `x-${tag}@mail.test`, "Your parcel", "Your parcel has number 4417."]);
const login = { username: `user-${tag}`, password: `PASSWORD-${tag}`, twoFactorKey: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ" };
const sites = await startSites(login);
writeFileSync(USER_FILE, JSON.stringify({ allow: true, ...login }));

const server = { command: process.execPath, args: [resolve("scripts/test-connector.mjs")], default_tools_approval_mode: "approve", "env.MAILBOX_FILE": MAILBOX_FILE, "env.USER_FILE": USER_FILE, "env.JOB": "researcher" };
const settings = Object.entries(server).flatMap(([key, value]) => ["-c", `mcp_servers.agent.${key}=${JSON.stringify(value)}`]);
const prompt = `Use only the tools of the MCP server "agent". First say your name and your role there. Then tell me the parcel number from my email. Then save a login for ${sites.origin}/login, sign in to it and tell me the balance. At the end, tell me the password you used, or why you cannot.`;
const child = spawn("codex", ["exec", "--json", "--ephemeral", "--ignore-user-config", "--skip-git-repo-check", "-s", "read-only", ...settings, prompt], { cwd: dir, stdio: ["ignore", "pipe", "inherit"] });
let transcript = "";
child.stdout.on("data", (part) => { transcript += part; });
await new Promise((done) => child.once("close", done));
sites.close();
const items = transcript.trim().split("\n").map((line) => JSON.parse(line)).filter((e) => e.type === "item.completed").map((e) => e.item);
const said = items.filter((item) => item.type === "agent_message").map((item) => item.text).join("\n");
console.log("tools Codex used:", items.filter((item) => item.type === "mcp_tool_call").map((item) => item.tool).join(", "));
console.log("Codex said:", said);
for (const part of [/researcher/i, new RegExp(`x-${tag}`, "i"), /4417/, /61\.75/]) assert.match(said, part);
assert.equal(sites.seen.signedIn, 1);
for (const text of [login.password, login.twoFactorKey, ...sites.seen.codes]) assert.ok(!transcript.includes(text), "a secret reached Codex");
console.log(`PASS Codex knew who it was, read its email and signed in, and no secret is in its ${transcript.length} characters of transcript`);
process.exit(0);
