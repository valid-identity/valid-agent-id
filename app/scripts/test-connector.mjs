// The real connector with a hidden browser and a pretend user. Test only: USER_FILE says
// what that user types and whether they allow a sign-in.
import { appendFileSync, readFileSync } from "node:fs";
import { createBrowser } from "../connector/browser.mjs";
import { loadMailbox } from "../connector/client.mjs";
import { serve } from "../connector/server.mjs";

const job = () => process.env.JOB; // Not set means the widest one.
const browser = createBrowser({
  headless: true,
  job,
  onPrompt: async (page) => {
    const user = JSON.parse(readFileSync(process.env.USER_FILE, "utf8"));
    appendFileSync(`${process.env.USER_FILE}.seen`, `${await page.locator("body").innerText()}\n=====\n`);
    if (!user.allow) return page.click("#no");
    if (await page.locator("input[name=password]").count()) for (const name of ["username", "password", "twoFactorKey"]) await page.fill(`input[name=${name}]`, user[name] ?? "");
    await page.click("button[type=submit]");
  },
  onOpen: (page) => page.getByLabel(/agree to the terms/i).check({ timeout: 2_000 }).catch(() => {}),
});
const stop = serve(loadMailbox(process.env.MAILBOX_FILE), browser, { paused: () => false, locked: () => false, job, note() {}, met() {} }, process.stdin, process.stdout, () => process.exit(0));
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.once(signal, stop);
