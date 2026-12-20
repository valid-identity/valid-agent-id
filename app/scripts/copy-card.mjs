// The owner's page shows the same card as the website, and the website the same steps, roles and permissions.
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

for (const [from, to] of [["drawCard.ts", "card.js"], ["agent.ts", "agent.js"]]) {
  const code = stripTypeScriptTypes(readFileSync(new URL(`../../site/src/${from}`, import.meta.url), "utf8")).replace("'./agent.ts'", "'./agent.js'").replace(/[ \t]+$/gm, "");
  writeFileSync(new URL(`../connector/page/${to}`, import.meta.url), `// Copied from site by "npm run card". Change it there.\n${code}`);
}
copyFileSync(new URL("../../site/src/card-face.webp", import.meta.url), new URL("../connector/page/card-face.webp", import.meta.url));
copyFileSync(new URL("../connector/jobs.json", import.meta.url), new URL("../../site/src/jobs.json", import.meta.url));
