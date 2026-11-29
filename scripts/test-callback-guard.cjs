const Module = require("node:module");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { registerHooks, syncBuiltinESMExports } = Module;

const original = require("node:test");
globalThis[Symbol.for("pi-swarm.node-test-original")] = original;

function missingCallback(args) {
  if (args.slice(1).some(value => typeof value === "function")) return false;
  const options = args[1];
  const explicitSkipOrTodo = args.length === 2 && options && typeof options === "object"
    && !Array.isArray(options) && (options.skip || options.todo);
  return !explicitSkipOrTodo;
}

function wrap(name, fn) {
  const guarded = function callbackRequiredTest(...args) {
    if (missingCallback(args)) throw new Error(`Callback-less ${name} registration is not allowed`);
    return fn.apply(this, args);
  };
  Object.assign(guarded, fn);
  return guarded;
}

const guardedTest = wrap("test", original.test);
const guardedIt = wrap("it", original.it);
const guardedOnly = wrap("only", original.only);
guardedTest.test = guardedTest;
guardedTest.it = guardedIt;
guardedTest.only = guardedOnly;
guardedIt.only = guardedOnly;
Object.assign(guardedTest, original);
guardedTest.test = guardedTest;
guardedTest.it = guardedIt;
guardedTest.only = guardedOnly;

const originalLoad = Module._load;
Module._load = function guardedNodeTestLoad(request, parent, isMain) {
  const loaded = originalLoad.call(this, request, parent, isMain);
  return request === "node:test" ? guardedTest : loaded;
};

const wrapperUrl = pathToFileURL(path.join(__dirname, "test-callback-wrapper.mjs")).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "node:test") return { url: wrapperUrl, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});
syncBuiltinESMExports();
