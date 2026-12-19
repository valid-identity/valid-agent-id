// Where the service lives. A copy of the repository is for development: local.env there points the program at
// the local server from `npm run dev`. The published package doesn't carry that file, so `npx valid-agent-id`
// uses the live service. Settings from the shell win over both.
import { fileURLToPath } from "node:url";

export let PUBLISHED = false;
try { process.loadEnvFile(fileURLToPath(new URL("../local.env", import.meta.url))); } catch { PUBLISHED = true; }
export const SERVER = process.env.VALID_SERVER ?? "https://api.valididentity.pro";
export const DOMAIN = process.env.VALID_DOMAIN ?? "valididentity.pro";
// The website, where the phone answers questions.
export const SITE = process.env.VALID_SITE ?? "https://valididentity.pro";
