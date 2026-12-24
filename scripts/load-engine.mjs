import Module, { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const srcDir = path.resolve(import.meta.dirname, "..", "src");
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

require.extensions[".ts"] = (m, file) =>
  m._compile(
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      fileName: file,
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    file,
  );

require.extensions[".tsx"] = require.extensions[".ts"];

export { require };
