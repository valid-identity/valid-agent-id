// Where the service lives. Both change once, when the real domain is bought.
export const SERVER = process.env.VALID_SERVER ?? "http://localhost:8799";
export const DOMAIN = process.env.VALID_DOMAIN ?? "mail.test";
// The website, where the phone answers questions.
export const SITE = process.env.VALID_SITE ?? "http://localhost:4360";
