// Dedicated controller persistence/input controls; the shared SDK mock stays unchanged.
export { createEditToolDefinition, createFindToolDefinition, createGrepToolDefinition,
  createLsToolDefinition, createReadToolDefinition, createWriteToolDefinition } from "./file-tool-factories.mjs";
import fs from "node:fs";
import path from "node:path";
import { createAgentSession as createBaseSession } from "./pi-sdk.mjs";
export * from "./pi-sdk.mjs";

export async function createAgentSession(options) {
  if (process.env.PI_SWARM_WORLD_TEST_CONTROL === "setup-failure" && options.tools.includes("write")) {
    throw new Error("controlled SDK worker session setup failure");
  }
  const result = await createBaseSession(options);
  const originalPrompt = result.session.prompt.bind(result.session);
  const originalText = result.session.getLastAssistantText.bind(result.session);
  let suppressText = false;
  result.session.prompt = async prompt => {
    const control = process.env.PI_SWARM_WORLD_TEST_CONTROL;
    if (control === "collision" && !prompt.includes("independent coding worker")
      && !prompt.includes("independent read-only verifier") && !prompt.includes("read-only comparative selector")) {
      const file = path.join(process.env.SWARM_TEST_OUTPUT_DIR, "trees", "T1", "world.json");
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, "existing world sentinel\n", { flag: "wx" });
    }
    await originalPrompt(prompt);
    suppressText = control === "empty-verifier-once" && prompt.includes("independent read-only verifier")
      && prompt.includes("BRANCH ID: A") && prompt.includes("REVISION ID: A1")
      && !prompt.includes("The previous call returned no assistant text.");
  };
  result.session.getLastAssistantText = () => suppressText ? "" : originalText();
  return result;
}
