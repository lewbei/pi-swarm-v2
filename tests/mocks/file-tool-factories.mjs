function definition(name, properties, required = []) {
  return {
    name,
    label: name,
    description: `Test fixture for the ${name} file tool`,
    parameters: { type: "object", properties, required, additionalProperties: false },
    async execute() {
      throw new Error("Mock SDK file tools are not executed by coordinator fixtures");
    },
  };
}

export const createReadToolDefinition = () => definition("read", { path: { type: "string" } }, ["path"]);
export const createWriteToolDefinition = () => definition("write", {
  path: { type: "string" }, content: { type: "string" },
}, ["path", "content"]);
export const createEditToolDefinition = () => definition("edit", {
  path: { type: "string" }, edits: { type: "array" },
}, ["path", "edits"]);
export const createGrepToolDefinition = () => definition("grep", {
  pattern: { type: "string" }, path: { type: "string" }, glob: { type: "string" },
}, ["pattern"]);
export const createFindToolDefinition = () => definition("find", {
  pattern: { type: "string" }, path: { type: "string" },
}, ["pattern"]);
export const createLsToolDefinition = () => definition("ls", { path: { type: "string" } });
