const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", "#x27": "'", "#x3D": "=", "#61": "=" };
const decode = (text) => text.replace(/&(#?\w{1,8});/g, (all, name) => ENTITIES[name] ?? all);
const MAX_LINKS = 50;
const MAX_ADDRESS = 2_000;
const MAX_TRIES = 500; // Broken links count too.
const MAX_SCAN = 2 * 1024 * 1024;

// A stranger writes this HTML. Each piece is cut to size first, so a strange email cannot keep this busy.
function* anchors(html) {
  for (const piece of html.split(/<a(?=\s)/i).slice(1)) {
    const start = piece.slice(0, 2 * MAX_ADDRESS);
    const address = start.match(/^[^>]*?\shref\s{0,9}=\s{0,9}(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    if (!address) continue;
    const inner = piece.slice(address[0].length, address[0].length + MAX_ADDRESS);
    const label = inner.slice(inner.indexOf(">") + 1).split(/<\/a/i)[0].replace(/<[^<>]*>/g, " ");
    yield { address: decode(address[1] ?? address[2] ?? address[3]), label: decode(label).replace(/\s+/g, " ").trim() };
  }
}

function* plain(text) {
  for (const [address] of text.matchAll(/https?:\/\/[^\s<>"')\]]+/gi)) if (address.length <= MAX_ADDRESS) yield { address: withoutEnd(address), label: "" };
}
function withoutEnd(address) {
  let end = address.length;
  while (end && ".,;:!?".includes(address[end - 1])) end -= 1;
  return address.slice(0, end);
}

// The web links in an email, in order. The AI opens one by its number, so it cannot make up an address.
export function findLinks({ html, text }) {
  const links = new Map();
  let tries = 0;
  for (const source of [anchors((html ?? "").slice(0, MAX_SCAN)), plain((text ?? "").slice(0, MAX_SCAN))]) {
    for (const { address, label } of source) {
      if (links.size === MAX_LINKS || (tries += 1) > MAX_TRIES) break;
      const url = address.length <= MAX_ADDRESS && URL.parse(address);
      if (url && /^https?:$/.test(url.protocol) && !url.username && !links.has(url.href)) links.set(url.href, { url: url.href, site: url.host, label: label.slice(0, 80) });
    }
  }
  return [...links.values()].map((link, index) => ({ number: index + 1, ...link }));
}
