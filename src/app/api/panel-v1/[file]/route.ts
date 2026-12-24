import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";

const assets = new Map([
  ["embedder.onnx", "application/octet-stream"],
  ["verifier.onnx", "application/octet-stream"],
  ["ort.wasm.min.js", "text/javascript"],
  ["ort-wasm-simd-threaded.mjs", "text/javascript"],
  ["ort-wasm-simd-threaded.wasm", "application/wasm"],
  ["LICENSE", "text/plain"],
]);

export async function GET(_request: Request, context: { params: Promise<{ file: string }> }) {
  const { file } = await context.params;
  const type = assets.get(file);
  if (!type) return new Response(null, { status: 404 });
  const path = `/opt/pubbug-models/panel-v1/${file}`;
  const info = await stat(path).catch(() => null);
  if (!info?.isFile()) return new Response(null, { status: 503 });
  return new Response(Readable.toWeb(createReadStream(path)) as ReadableStream<Uint8Array>, {
    headers: {
      "Content-Type": type,
      "Content-Length": String(info.size),
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
