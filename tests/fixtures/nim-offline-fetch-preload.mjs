import { appendFile } from "node:fs/promises";

const receiptPath = process.env.SWARM_NIM_RECEIPTS;
const mode = process.env.SWARM_NIM_MODE;
if (!receiptPath || !["rate-limit", "empty", "transport-failure"].includes(mode)) {
  throw new Error("NIM offline preload requires a fixture mode and receipt path.");
}

globalThis.fetch = async (input, init = {}) => {
  const value = input instanceof Request ? input.url : String(input);
  const url = new URL(value);
  if (url.hostname !== "integrate.api.nvidia.com") {
    throw new Error("Offline NIM fixture rejected an unexpected request host: " + url.hostname);
  }
  await appendFile(receiptPath, JSON.stringify({ type: "fetch", hostname: url.hostname,
    method: init.method || (input instanceof Request ? input.method : "GET") }) + "\n");
  if (mode === "transport-failure") {
    const cause = Object.assign(new Error("offline fixture transport failure cause"), { code: "ECONNRESET" });
    throw new TypeError("offline fixture transport failure", { cause });
  }
  if (mode === "rate-limit") {
    return new Response(JSON.stringify({ title: "Too Many Requests" }), { status: 429,
      headers: { "content-type": "application/json", "retry-after": "0" } });
  }
  const chunks = [
    { id: "offline-empty", choices: [{ index: 0, delta: { content: "" }, finish_reason: "stop" }] },
    { id: "offline-empty", choices: [], usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 } },
  ];
  const body = chunks.map(chunk => "data: " + JSON.stringify(chunk) + "\n\n").join("") + "data: [DONE]\n\n";
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
};
