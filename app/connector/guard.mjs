// Runs inside every page and every background worker of a site, before its own code. Takes away
// the ways to send that cannot be held from outside. "guard" must not use anything outside itself,
// because it is also written into the workers as text.
function guard() {
  const inWorker = typeof document === "undefined";
  for (const name of ["SharedWorker", "WebTransport", "WebSocketStream", "fetchLater", "RTCPeerConnection", "webkitRTCPeerConnection", ...(inWorker ? ["WebSocket"] : [])]) delete globalThis[name];

  const files = new Map();
  const create = URL.createObjectURL.bind(URL);
  const revoke = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = (file) => { const address = create(file); if (file instanceof Blob) files.set(address, file); return address; };
  URL.revokeObjectURL = (address) => { files.delete(address); revoke(address); };

  const own = `(${guard})();\n`;
  const first = (module) => (module ? `import "data:text/javascript,${encodeURIComponent(own)}";\n` : own);
  if (!globalThis.Worker) return;
  globalThis.Worker = new Proxy(globalThis.Worker, {
    construct(Native, [address, options], target) {
      const url = new URL(String(address), inWorker ? location.href : document.baseURI);
      const module = options?.type === "module";
      if (/^https?:$/.test(url.protocol)) {
        url.search += `${url.search ? "&" : "?"}valid-worker${module ? "-module" : ""}`; // The route below puts the guard in.
        return Reflect.construct(Native, [url.href, options], target);
      }
      let file = files.get(url.href);
      if (url.protocol === "data:") {
        const [, base64, text] = /^data:[^,]*?(;base64)?,(.*)$/s.exec(url.href);
        file = base64 ? Uint8Array.from(atob(decodeURIComponent(text)), (c) => c.charCodeAt(0)) : decodeURIComponent(text);
      }
      if (file === undefined) throw new DOMException("This worker is not allowed here", "SecurityError");
      return Reflect.construct(Native, [create(new Blob([first(module), file], { type: "text/javascript" })), options], target);
    },
  });
}

const OWN = `(${guard})();\n`;
const MARK = /[?&]valid-worker(-module)?$/;

export async function guardContext(context) {
  await context.addInitScript(OWN);
  await context.route(MARK, async (route) => {
    const address = route.request().url();
    const [, module] = MARK.exec(address);
    try {
      const response = await route.fetch({ url: address.replace(MARK, "") });
      const { "content-encoding": _, "content-length": __, ...headers } = response.headers();
      await route.fulfill({ response, headers, body: (module ? `import "data:text/javascript,${encodeURIComponent(OWN)}";\n` : OWN) + (await response.text()) });
    } catch {
      await route.abort().catch(() => {});
    }
  });
}
