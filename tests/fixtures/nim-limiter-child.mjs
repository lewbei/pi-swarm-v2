import { createNimHttpLimiter, connectNimHttpLimiterBroker, readNimLimiterSettings } from "../../nim-http-limiter.mjs";

const events = [];
const limiter = createNimHttpLimiter({
  broker: connectNimHttpLimiterBroker(process.env.PI_SWARM_NIM_LIMITER_SOCKET),
  settings: readNimLimiterSettings(),
  onEvent: event => events.push(event),
  fetchImpl: async () => {
    await new Promise(resolve => setTimeout(resolve, 30));
    return new Response("offline", { status: 200 });
  },
});
const response = await limiter.runWithContext({ label: "policy evaluation child", provider: "nvidia-diffusiongemma" },
  () => limiter.fetch("https://integrate.api.nvidia.com/v1/chat/completions"));
const body = await response.text();
process.stdout.write(JSON.stringify({ body, events }));
