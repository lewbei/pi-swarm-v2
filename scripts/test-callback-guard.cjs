const Module = require("node:module");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { registerHooks, syncBuiltinESMExports } = Module;

const original = require("node:test");

function missingCallback(args) {
  if (args.some(value => typeof value === "function")) return false;
  const optionsIndex = args.findIndex(value => value && typeof value === "object" && !Array.isArray(value));
  if (optionsIndex < 0) return true;
  const options = args[optionsIndex];
  const skip = Boolean(options.skip);
  const todo = Boolean(options.todo);
  if (!skip && !todo) return true;
  args[optionsIndex] = skip && todo ? { skip: true, todo: true } : skip ? { skip: true } : { todo: true };
  return false;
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
guardedIt.test = guardedTest;
guardedIt.it = guardedIt;
guardedIt.only = guardedOnly;
guardedOnly.test = guardedTest;
guardedOnly.it = guardedIt;
guardedOnly.only = guardedOnly;
Object.assign(guardedTest, original);
Object.assign(guardedIt, original);
Object.assign(guardedOnly, original);
guardedTest.test = guardedTest;
guardedTest.it = guardedIt;
guardedTest.only = guardedOnly;
guardedIt.test = guardedTest;
guardedIt.it = guardedIt;
guardedIt.only = guardedOnly;
guardedOnly.test = guardedTest;
guardedOnly.it = guardedIt;
guardedOnly.only = guardedOnly;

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
