#!/usr/bin/env node
import { execFile } from "node:child_process";
import { createBrowser } from "./browser.mjs";
import { ownAddress } from "./client.mjs";
import { createDesk, doorTo, listAgents, readMailbox } from "./home.mjs";
import { startPage } from "./page.mjs";
import { serve } from "./server.mjs";

const command = process.argv[2];
if (command === "open") {
  const { url } = await startPage();
  const [program, ...args] = { darwin: ["open"], win32: ["cmd", "/c", "start", ""] }[process.platform] ?? ["xdg-open"];
  execFile(program, [...args, doorTo(url)], (error) => { if (error) console.log(`Open this address in your browser:\n${url}`); });
  console.log("Your Valid page is open in the browser. Keep this window open while you use it, and press Ctrl+C to close it.");
} else if (command && !command.includes("@")) {
  console.log("valid open        your page: your agents, their email, logins and activity\nvalid <address>   the connector for one agent, started by your AI app");
} else {
  const here = listAgents();
  const address = command ?? (here.length === 1 ? here[0] : undefined);
  const mailbox = here.includes(address) && readMailbox(address);
  if (!mailbox) {
    console.error(address ? `${address} is not on this computer. Run "valid open" to bring it back.` : here.length ? `Say which agent: ${here.join(", ")}` : 'No agent on this computer yet. Run "valid open" first.');
    process.exit(1);
  }
  const desk = createDesk(mailbox);
  // Only once email to it has arrived and it can answer from there. A slow server must not hold up the AI app.
  const own = await Promise.race([ownAddress.read(mailbox).catch(() => ({})), new Promise((late) => setTimeout(() => late({}), 3_000))]);
  if (own.canReply && own.arrived) mailbox.ownEmail = own.address;
  serve(mailbox, createBrowser({ name: mailbox.name[0].toUpperCase() + mailbox.name.slice(1), job: desk.job }), desk);
}
