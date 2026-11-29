const testModule = require("node:test");
const { syncBuiltinESMExports } = require("node:module");

for (const name of ["test", "it"]) {
  const original = testModule[name];
  if (typeof original !== "function") continue;
  const guarded = function callbackRequiredTest(...args) {
    if (args.length < 2) {
      throw new Error(`Callback-less ${name} registration is not allowed`);
    }
    return original.apply(this, args);
  };
  Object.assign(guarded, original);
  testModule[name] = guarded;
}
syncBuiltinESMExports();
