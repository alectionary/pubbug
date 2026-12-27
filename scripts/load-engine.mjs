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

const COMPILER_OPTION_SPEC = {
  jsx: "ReactJSX",
  module: "CommonJS",
  esModuleInterop: true,
  target: "ES2022",
};
const tsVersion = require("typescript/package.json").version;
const cacheKeyPrefix = `${tsVersion}\0${JSON.stringify(COMPILER_OPTION_SPEC)}\0`;
let cachedCompiler = null;

function getCompiler() {
  if (!cachedCompiler) {
    const ts = require("typescript");
    cachedCompiler = {
      ts,
      compilerOptions: {
        jsx: ts.JsxEmit[COMPILER_OPTION_SPEC.jsx],
        module: ts.ModuleKind[COMPILER_OPTION_SPEC.module],
        esModuleInterop: COMPILER_OPTION_SPEC.esModuleInterop,
        target: ts.ScriptTarget[COMPILER_OPTION_SPEC.target],
      },
    };
  }
  return cachedCompiler;
}

function transpile(file, source) {
  const { ts, compilerOptions } = getCompiler();
  return ts.transpileModule(source, {
    fileName: file,
    compilerOptions,
  }).outputText;
}

function compile(file) {
  const source = fs.readFileSync(file, "utf8");
  const directory = process.env.NODE_TEST_CONTEXT && process.env.PUBBUG_TEST_TRANSFORMS;
  if (!directory) return transpile(file, source);
  const key = createHash("sha256")
    .update(cacheKeyPrefix)
    .update(file)
    .update("\0")
    .update(source)
    .digest("hex");
  const cached = path.join(directory, key);
  try {
    return fs.readFileSync(cached, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const output = transpile(file, source);
  const temp = cached + "." + randomUUID();
  try {
    fs.writeFileSync(temp, output);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(temp, output);
  }
  fs.renameSync(temp, cached);
  return output;
}

require.extensions[".ts"] = (m, file) => m._compile(compile(file), file);
require.extensions[".tsx"] = require.extensions[".ts"];

export { require };
