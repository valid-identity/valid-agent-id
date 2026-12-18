// The "Today" line on the owner's page, counted from the activity log on this computer. Nothing is asked
// from the server for it. Every reply, sign-in and new account here was approved by the owner, since
// those always ask first. A step that was refused or not allowed counts as blocked. Not "stopped", which the
// page reads as the agent being stopped.
const COUNTED = { read_email: "read", reply_email: "replied", sign_up: "accounts", remember: "notes" };

// The site of a sign-in is the first part of what the log says about it ("github.com, mason").
const siteOf = (about) => String(about ?? "").split(",")[0].trim();

export function today(entries, now = Date.now()) {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const counts = { read: 0, replied: 0, sites: 0, accounts: 0, notes: 0, blocked: 0 };
  const sites = new Set();
  for (const { time, tool, ok, about } of entries) {
    if (time < midnight || time > now) continue;
    if (!ok) { counts.blocked += 1; continue; }
    if (tool === "sign_in") sites.add(siteOf(about));
    if (COUNTED[tool]) counts[COUNTED[tool]] += 1;
  }
  counts.sites = sites.size;
  return counts;
}
