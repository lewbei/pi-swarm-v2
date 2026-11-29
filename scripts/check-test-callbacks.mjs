import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const identStart = char => /[A-Za-z_$]/.test(char || "");
const identPart = char => /[A-Za-z0-9_$]/.test(char || "");

function skipTrivia(source, index) {
  let i = index;
  while (i < source.length) {
    if (/\s/.test(source[i])) { i++; continue; }
    if (source.startsWith("//", i)) {
      const end = source.indexOf("\n", i + 2);
      i = end < 0 ? source.length : end + 1;
      continue;
    }
    if (source.startsWith("/*", i)) {
      const end = source.indexOf("*/", i + 2);
      i = end < 0 ? source.length : end + 2;
      continue;
    }
    break;
  }
  return i;
}

function readString(source, index) {
  const quote = source[index];
  let i = index + 1;
  let value = "";
  while (i < source.length) {
    const char = source[i];
    if (char === "\\") {
      value += source[i + 1] || "";
      i += 2;
      continue;
    }
    if (char === quote) return { end: i + 1, value };
    value += char;
    i++;
  }
  return { end: i, value };
}

function parseCall(source, open) {
  let i = open + 1;
  let depth = 0;
  let argumentCount = 0;
  let argumentHasToken = false;
  let name = null;
  while (i < source.length) {
    i = skipTrivia(source, i);
    if (i >= source.length) return null;
    const char = source[i];
    if (depth === 0 && char === ")") {
      if (argumentHasToken) argumentCount++;
      return { end: i + 1, argumentCount, name };
    }
    if (depth === 0 && char === ",") {
      if (argumentHasToken) argumentCount++;
      argumentHasToken = false;
      i++;
      continue;
    }
    if (char === "'" || char === '"' || char === "`") {
      const string = readString(source, i);
      if (depth === 0 && argumentCount === 0 && name === null) name = string.value;
      argumentHasToken = true;
      i = string.end;
      continue;
    }
    if (char === "(" || char === "[" || char === "{") depth++;
    else if (char === ")" || char === "]" || char === "}") depth--;
    argumentHasToken = true;
    i++;
  }
  return null;
}

export function findCallbackLessTests(source) {
  const findings = [];
  let i = 0;
  while (i < source.length) {
    i = skipTrivia(source, i);
    if (i >= source.length) break;
    const char = source[i];
    if (char === "'" || char === '"' || char === "`") {
      i = readString(source, i).end;
      continue;
    }
    if (!identStart(char)) { i++; continue; }
    let end = i + 1;
    while (end < source.length && identPart(source[end])) end++;
    const word = source.slice(i, end);
    const previous = source.slice(0, i).trimEnd().slice(-1);
    const propertyAccess = previous === "." || source.slice(Math.max(0, i - 2), i) === "?.";
    if (!propertyAccess && (word === "test" || word === "it")) {
      const open = skipTrivia(source, end);
      if (source[open] === "(") {
        const call = parseCall(source, open);
        if (call && call.argumentCount <= 1) findings.push({ name: call.name || "<unnamed>", index: i });
        if (call) { i = call.end; continue; }
      }
    }
    i = end;
  }
  return findings;
}

export function checkTestCallbackFiles(testDirectory) {
  const findings = [];
  for (const file of readdirSync(testDirectory).filter(name => name.endsWith(".test.mjs")).sort()) {
    const source = readFileSync(path.join(testDirectory, file), "utf8");
    for (const finding of findCallbackLessTests(source)) findings.push({ file, ...finding });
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
