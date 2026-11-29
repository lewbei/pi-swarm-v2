import { parse } from "acorn";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

function walk(node, visit) {
  if (!node || typeof node !== "object") return;
  if (typeof node.type === "string") visit(node);
  for (const [key, value] of Object.entries(node)) {
    if (key === "loc" || key === "start" || key === "end") continue;
    if (Array.isArray(value)) {
      for (const child of value) walk(child, visit);
    } else if (value && typeof value === "object") {
      walk(value, visit);
    }
  }
}

function propertyName(node) {
  if (node?.type === "Identifier") return node.name;
  if (node?.type === "Literal" && typeof node.value === "string") return node.value;
  return null;
}

function isNodeTestRequire(node) {
  return node?.type === "CallExpression" && node.callee?.type === "Identifier"
    && node.callee.name === "require" && node.arguments?.[0]?.type === "Literal"
    && node.arguments[0].value === "node:test";
}

function collectAliases(ast) {
  const callable = new Set(["test", "it"]);
  const namespaces = new Set();
  const declarators = [];
  walk(ast, node => {
    if (node.type === "ImportDeclaration" && node.source?.value === "node:test") {
      for (const specifier of node.specifiers) {
        if (specifier.type === "ImportSpecifier" && ["test", "it"].includes(propertyName(specifier.imported))) {
          callable.add(specifier.local.name);
        } else if (specifier.type === "ImportNamespaceSpecifier") {
          namespaces.add(specifier.local.name);
        }
      }
    }
    if (node.type === "VariableDeclarator") declarators.push(node);
  });
  let changed = true;
  while (changed) {
    changed = false;
    for (const node of declarators) {
      if (node.id?.type !== "Identifier") continue;
      const init = node.init;
      if (init?.type === "Identifier" && callable.has(init.name) && !callable.has(node.id.name)) {
        callable.add(node.id.name);
        changed = true;
      } else if (init?.type === "MemberExpression" && init.object?.type === "Identifier"
        && namespaces.has(init.object.name) && ["test", "it"].includes(propertyName(init.property))
        && !callable.has(node.id.name)) {
        callable.add(node.id.name);
        changed = true;
      } else if (isNodeTestRequire(init) && !namespaces.has(node.id.name)) {
        namespaces.add(node.id.name);
        changed = true;
      } else if (isNodeTestRequire(init) && node.id.type === "ObjectPattern") {
        for (const property of node.id.properties) {
          if (property.type === "Property" && ["test", "it"].includes(propertyName(property.key))
            && property.value?.type === "Identifier") {
            callable.add(property.value.name);
            changed = true;
          }
        }
      }
    }
  }
  return { callable, namespaces };
}

function testName(node) {
  if (node?.type === "Literal" && typeof node.value === "string") return node.value;
  if (node?.type === "TemplateLiteral" && node.expressions.length === 0) return node.quasis[0]?.value?.cooked || "<unnamed>";
  return "<unnamed>";
}

export function findCallbackLessTests(source) {
  const ast = parse(source, { ecmaVersion: "latest", sourceType: "module", allowHashBang: true });
  const { callable, namespaces } = collectAliases(ast);
  const findings = [];
  walk(ast, node => {
    if (node.type !== "CallExpression") return;
    const direct = node.callee?.type === "Identifier" && callable.has(node.callee.name);
    const namespaced = node.callee?.type === "MemberExpression" && node.callee.object?.type === "Identifier"
      && namespaces.has(node.callee.object.name) && ["test", "it"].includes(propertyName(node.callee.property));
    if ((direct || namespaced) && node.arguments.length <= 1) {
      findings.push({ name: testName(node.arguments[0]), index: node.start });
    }
  });
  return findings;
}

export function checkTestCallbackFiles(testDirectory) {
  const findings = [];
  for (const file of readdirSync(testDirectory).filter(name => name.endsWith(".test.mjs")).sort()) {
    const source = readFileSync(path.join(testDirectory, file), "utf8");
    try {
      for (const finding of findCallbackLessTests(source)) findings.push({ file, ...finding });
    } catch (error) {
      findings.push({ file, name: `<parse error: ${error.message}>`, index: 0 });
    }
  }
  return findings;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const findings = checkTestCallbackFiles(path.join(repo, "tests"));
  for (const finding of findings) process.stdout.write(`${finding.file}: ${finding.name}\n`);
  process.stdout.write(`callback-less tests: ${findings.length}\n`);
  process.exitCode = findings.length ? 1 : 0;
}
