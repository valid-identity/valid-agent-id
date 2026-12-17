#!/usr/bin/env node
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { listAgents, socketPath } from "./home.mjs";

// Starts the Valid program on its own, so that it outlives the AI app. Without --disable-sigusr1 any program of this
// user could open a debugger on it and read the keys. The settings that let a program get in at the start are left out.
function startProgram() {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(NODE_|DYLD_|LD_)/.test(key)));
  spawn(process.execPath, ["--disable-sigusr1", fileURLToPath(import.meta.url), "run"], { detached: true, stdio: "ignore", env }).unref();
}

async function reach(wish) {
  const { ask } = await import("./host.mjs");
  socketPath(); // Fails here with a clear message, because the program below has no window to say it in.
  for (let tries = 0; ; tries += 1) {
    try { return await ask(wish); } catch (error) {
      if (tries === 0) startProgram();
      if (tries === 100) throw error;
      await new Promise((next) => setTimeout(next, 100));
    }
  }
}

const command = process.argv[2];
if (command === "run") {
  const { startHost } = await import("./host.mjs");
  const host = await startHost().catch((error) => { if (["EADDRINUSE", "EEXIST"].includes(error.code)) process.exit(0); throw error; }); // One is enough.
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.once(signal, () => host.close().finally(() => process.exit(0)));
} else if (command === "open") {
  const { answer, socket } = await reach({ show: true });
  socket.destroy();
  console.log(`Your Valid page opens in your browser. You can close this window.\nIf nothing opens, use this address: ${answer.url}`);
} else if (command && !command.includes("@")) {
  console.log("valid open        your page: your agents, their email, logins and activity\nvalid <address>   the connector for one agent, started by your AI app");
} else {
  // Only passes on what the AI app and the Valid program say to each other. No key ever comes here.
  const here = listAgents();
  const address = command ?? (here.length === 1 ? here[0] : undefined);
  const fail = (message) => { console.error(message); process.exit(1); };
  if (!here.includes(address)) fail(address ? `${address} is not on this computer. Run "valid open" to bring it back.` : here.length ? `Say which agent: ${here.join(", ")}` : 'No agent on this computer yet. Run "valid open" first.');
  const { answer, socket } = await reach({ agent: address });
  if (answer.error) fail(answer.error);
  process.stdin.pipe(socket).pipe(process.stdout);
  socket.once("close", () => process.exit(0)).on("error", () => process.exit(1));
}
