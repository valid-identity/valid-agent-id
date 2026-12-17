import terms from "./terms.json" with { type: "json" };

// Whole words only, except in scripts that write without spaces.
const finder = (words) => new RegExp(words.map((w) => (/^[\p{Script=Latin}\s]+$/u.test(w) ? `(?<!\\p{L})${w.replaceAll(" ", "\\s+")}(?!\\p{L})` : w)).join("|"), "iu");
const THINGS = finder(terms.things);
const AGREEING = finder(terms.agreeing);
const ALONE = /\b(?:i|we)\s+(?:do\s+)?(?:agree|accept|consent)\b|^\W*(?:agree|consent|setuju)\b/i;

// A box, a choice or a list that is about agreeing to something.
export const aboutTerms = (text) => THINGS.test(text) || AGREEING.test(text);
// A button that agrees. "Terms of Service" alone is only a link to read them. "around" is the dialog it is in.
export const agrees = (name, around = "") => ALONE.test(name) || (AGREEING.test(name) && (THINGS.test(name) || THINGS.test(around) || /cookies/i.test(`${name} ${around}`)));

// A second net. The first one is holding what the page sends.
export const RISKY = /\b(pay|buy|purchase|order|checkout|subscribe|unsubscribe|upgrade|delete|remove|erase|close account|deactivate|send|transfer|withdraw|publish|authorize|approve|bayar|beli|pesan|hapus|kirim|tarik|berlangganan|terbitkan|setujui)\b/i;
// Ends in an order or a payment. "Add to order" and "Checkout" only lead there, and the user is asked about those.
export const PAYS = /\b(?:pay(?:\s+now|\s+with|\s+by)?|buy\s+(?:now|it\s+now)|(?:place|submit|complete|confirm|send)\s+(?:your\s+|my\s+|the\s+)?(?:order|purchase|payment)|order\s+(?:now|and\s+pay)|complete\s+checkout|subscribe|bayar|beli\s+sekarang|buat\s+pesanan|konfirmasi\s+(?:pesanan|pembayaran)|jetzt\s+(?:kaufen|bestellen)|zahlungspflichtig|kaufen|comprar\s+ahora|pagar|realizar\s+pedido|acheter|payer|comprar\s+agora|finalizar\s+compra|paga\s+ora|acquista)\b|購入|注文を確定|支払|付款|支付|提交订单|결제|구매/i;
export const RISKY_LINK = /\b(accept|confirm|cancel|revoke|disconnect|disable|enable|leave|batalkan|konfirmasi)\b/i;
