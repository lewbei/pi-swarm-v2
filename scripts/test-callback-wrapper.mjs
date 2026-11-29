const original = process.getBuiltinModule("node:test");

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

const test = wrap("test", original.test);
const it = wrap("it", original.it);
const only = wrap("only", original.only);
test.test = test;
test.it = it;
test.only = only;
it.test = test;
it.it = it;
it.only = only;
only.test = test;
only.it = it;
only.only = only;
Object.assign(test, original);
Object.assign(it, original);
Object.assign(only, original);
test.test = test;
test.it = it;
test.only = only;
it.test = test;
it.it = it;
it.only = only;
only.test = test;
only.it = it;
only.only = only;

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
