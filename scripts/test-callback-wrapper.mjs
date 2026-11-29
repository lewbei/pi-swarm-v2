const original = globalThis[Symbol.for("pi-swarm.node-test-original")];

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

const test = wrap("test", original.test);
const it = wrap("it", original.it);
const only = wrap("only", original.only);
test.test = test;
test.it = it;
test.only = only;
it.only = only;
Object.assign(test, original);
test.test = test;
test.it = it;
test.only = only;

export default test;
export { test, it, only };
export const after = original.after;
export const afterEach = original.afterEach;
export const assert = original.assert;
export const before = original.before;
export const beforeEach = original.beforeEach;
export const describe = original.describe;
export const expectFailure = original.expectFailure;
export const getTestContext = original.getTestContext;
export const mock = original.mock;
export const run = original.run;
export const skip = original.skip;
export const snapshot = original.snapshot;
export const suite = original.suite;
export const todo = original.todo;
