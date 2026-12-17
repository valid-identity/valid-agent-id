// Runs apart from the connector, so a broken or hostile PDF can be stopped from outside.
import { parentPort, workerData } from "node:worker_threads";
import { extractText, getDocumentProxy } from "unpdf";

try {
  const pdf = await getDocumentProxy(workerData, { isEvalSupported: false });
  const { text, totalPages } = await extractText(pdf, { mergePages: true });
  parentPort.postMessage({ text, pages: totalPages });
} catch (error) {
  parentPort.postMessage({ error: error?.name === "PasswordException" ? "password" : "broken" });
}
