// Walk actual value imports and re-exports, not strings in comments or type-only edges.
// A pure helper must remain runnable in a Node test without a browser or a model.
import ts from "typescript";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path/posix";

const domain = [
  "retrieval",
  "classic/relations",
  "classic/analysis",
  "anchors",
  "study",
  "research",
  "review",
  "revisit",
  "catalog",
  "cloud-analysis",
  "relation-session",
  "claims",
  "evidence-tool",
  "importing/plan",
  "storage/workspace-plan",
  "storage/protect",
  "backup/format",
  "backup/plan",
];
const forbidden = new Set([
  "window",
  "document",
  "localStorage",
  "sessionStorage",
  "indexedDB",
  "navigator",
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "EventSource",
  "process",
]);
const failures = new Set();
const cache = new Map();
function inspect(file) {
  if (cache.has(file)) return cache.get(file);
  const input = readFileSync(file, "utf8");
  const source = ts.createSourceFile(file, input, ts.ScriptTarget.Latest, true);
  const uses = new Set(),
    modules = new Set();
  function walk(node) {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      const named = clause?.namedBindings;
      if (
        clause?.isTypeOnly ||
        (!clause?.name &&
          named &&
          ts.isNamedImports(named) &&
          named.elements.length &&
          named.elements.every((e) => e.isTypeOnly))
      )
        return;
      modules.add(node.moduleSpecifier.text);
      return;
    }
    if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      const named = node.exportClause;
      if (
        !node.isTypeOnly &&
        !(named && ts.isNamedExports(named) && named.elements.every((e) => e.isTypeOnly))
      )
        modules.add(node.moduleSpecifier.text);
      return;
    }
    if (ts.isTypeNode(node)) return;
    if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        node.expression.getText(source) === "require")
    ) {
      const name = node.arguments[0];
      modules.add(name && ts.isStringLiteral(name) ? name.text : "<dynamic>");
    }
    if (ts.isIdentifier(node) && forbidden.has(node.text)) uses.add(node.text);
    ts.forEachChild(node, walk);
  }
  walk(source);
  const result = { modules, uses };
  cache.set(file, result);
  return result;
}
function localPath(file, specifier) {
  const path = specifier.startsWith("@/")
    ? specifier.slice(2)
    : specifier.startsWith(".")
      ? join(dirname(file), specifier)
      : null;
  if (!path) return null;
  return (
    [path, path + ".ts", path + ".tsx", join(path, "index.ts"), join(path, "index.tsx")]
      .find((x) => /\.tsx?$/.test(x) && existsSync(x))
      ?.replaceAll("\\", "/") ?? null
  );
}
const visited = new Set(),
  stack = [];
function visit(file) {
  if (stack.includes(file)) {
    failures.add("Runtime cycle " + [...stack, file].join(" -> "));
    return;
  }
  if (visited.has(file)) return;
  visited.add(file);
  stack.push(file);
  const { uses, modules } = inspect(file);
  for (const name of uses) failures.add(file + " uses " + name);
  for (const specifier of modules) {
    const next = localPath(file, specifier);
    if (!next?.startsWith("lib/kb/")) failures.add(file + " imports " + specifier);
    else visit(next);
  }
  stack.pop();
}
for (const name of domain) visit("lib/kb/" + name + ".ts");
const desk = "components/study/desk/";
const panels = [
  ...readdirSync(desk).map((f) => desk + f),
  ...readdirSync("components/study/reader").map((f) => "components/study/reader/" + f),
  "components/study/Evidence.tsx",
  "components/study/StudyDesk.tsx",
  "components/study/ImportSource.tsx",
  "components/study/intake/FileBatch.tsx",
  "components/study/CloudAnalysis.tsx",
  "components/study/cloud/Results.tsx",
  "components/study/ClaimPanel.tsx",
  "components/study/cloud/useClaimCheck.ts",
  "components/study/cloud/WindowPicker.tsx",
  "components/study/cloud/useCloudAnalysis.ts",
];
for (const file of panels) {
  if (!/\.tsx?$/.test(file) || file === desk + "useWorkspace.ts") continue;
  const { modules, uses } = inspect(file);
  for (const name of uses)
    if (!["window", "document", "navigator"].includes(name))
      failures.add(file + " uses " + name + " directly");
  for (const name of modules) {
    const next = localPath(file, name);
    if (
      next &&
      /^lib\/kb\/(?:store|workspace|persistence|checkpoint|study-cloud|llm)\.ts$/.test(next)
    )
      failures.add(file + " directly imports " + name);
    if (
      next === "lib/kb/cloud-client.ts" &&
      !/\/(?:useCloudAnalysis|useClaimCheck)\.ts$/.test(file)
    )
      failures.add(file + " sends model requests outside the analysis adapter");
  }
}
if (failures.size) {
  console.error([...failures].join("\n"));
  process.exitCode = 1;
} else
  console.log(
    "Verified " +
      visited.size +
      " offline domain modules and " +
      panels.length +
      " workbench modules.",
  );
