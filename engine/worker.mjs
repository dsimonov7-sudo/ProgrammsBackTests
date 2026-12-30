// Рабочий поток: получает набор данных через SharedArrayBuffer и выполняет задачи оптимизации / подробного прогона.
import { parentPort } from "node:worker_threads";
import * as E from "./core.mjs";

let ds = null;

parentPort.on("message", (msg) => {
  try {
    if (msg.type === "init") {
      ds = E.makeDataset(msg.sab, msg.n, msg.baseMin, msg.funding, msg.tick);
      parentPort.postMessage({ type: "ready" });
    } else if (msg.type === "task") {
      const res = E.runSearch(ds, msg.task, (pr) => parentPort.postMessage({ type: "progress", id: msg.id, ...pr }));
      parentPort.postMessage({ type: "done", id: msg.id, res });
    } else if (msg.type === "detail") {
      const res = E.runDetail(ds, msg.params, msg.cfg);
      parentPort.postMessage({ type: "detail", id: msg.id, res });
    }
  } catch (e) {
    parentPort.postMessage({ type: "error", id: msg.id, error: String((e && e.stack) || e) });
  }
});
