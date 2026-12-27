import Module, { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";

const srcDir = path.resolve(import.meta.dirname, "..", "src");
process.env.PUBBUG_DATA_DIR ??= path.resolve(import.meta.dirname, "..", "data");
const require = createRequire(import.meta.url);
const originalResolve = Module._resolveFilename;

Module._resolveFilename = function resolveWithAlias(
  request,
  parent,
  isMain,
  options,
) {
  const mapped = request.startsWith("@/")
    ? path.join(srcDir, request.slice(2))
    : request;
  return originalResolve.call(this, mapped, parent, isMain, options);
};

function transpile(file, source) {
  const ts = require("typescript");
  return ts.transpileModule(source, {
    fileName: file,
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
}

function compile(file) {
  const source = fs.readFileSync(file, "utf8");
  const directory = process.env.NODE_TEST_CONTEXT && process.env.PUBBUG_TEST_TRANSFORMS;
  if (!directory) return transpile(file, source);
  const key = createHash("sha256").update(file).update("\0").update(source).digest("hex");
  const cached = path.join(directory, key);
  try {
    return fs.readFileSync(cached, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const output = transpile(file, source);
  const temp = cached + "." + randomUUID();
  fs.writeFileSync(temp, output);
  fs.renameSync(temp, cached);
  return output;
}

require.extensions[".ts"] = (m, file) => m._compile(compile(file), file);
require.extensions[".tsx"] = require.extensions[".ts"];

export { require };
