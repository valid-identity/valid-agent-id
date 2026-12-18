// The owner's page shows the same card as the website. The website shows the same steps, roles and dashboard as
// the owner's page, there with sample data.
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

for (const [from, to] of [["drawCard.ts", "card.js"], ["agent.ts", "agent.js"]]) {
  const code = stripTypeScriptTypes(readFileSync(new URL(`../../site/src/${from}`, import.meta.url), "utf8")).replace("'./agent.ts'", "'./agent.js'").replace(/[ \t]+$/gm, "");
  writeFileSync(new URL(`../connector/page/${to}`, import.meta.url), `// Copied from site by "npm run card". Change it there.\n${code}`);
}
copyFileSync(new URL("../../site/src/card-face.webp", import.meta.url), new URL("../connector/page/card-face.webp", import.meta.url));
copyFileSync(new URL("../connector/jobs.json", import.meta.url), new URL("../../site/src/jobs.json", import.meta.url));
const note = 'Copied from app by "npm run card". Change it there.';
const toSite = (from, to, change) => writeFileSync(new URL(`../../site/dashboard/${to}`, import.meta.url), change(readFileSync(new URL(`../connector/${from}`, import.meta.url), "utf8")));
toSite("page/app.js", "app.js", (code) => `// ${note}\n${code.replace('"./agent.js"', '"../src/agent.ts"').replace('"./card.js"', '"../src/drawCard.ts"').replace('"logo.png"', '"/logos/valid.png"').replace('"cloudflare.svg"', '"/logos/cloudflare.svg"')}`);
toSite("page/style.css", "style.css", (css) => `/* ${note} */\n${css.replace(/^@font-face.*\n/gm, "")}`);
toSite("jobs.mjs", "jobs.mjs", (code) => `// ${note}\n${code.replace('"./jobs.json"', '"../src/jobs.json"')}`);
