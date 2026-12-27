import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const version = "bf8b056651a2c21b8d2565580b8569da283cab23";
const width = 256;
const stop = new Set("a about an and are as at by did does do find for from had has have how i in into is it me of on or paper papers research show studies study that the their this to using was were what when where which who with".split(" "));

export function loadEncoder(directory: string) {
  function read(file: string, digest: string) {
    const bytes = readFileSync(directory + "/" + version + "/" + file);
    if (createHash("sha256").update(bytes).digest("hex") !== digest) throw Error("Unexpected search model version");
    return bytes;
  }
  const vocab = read("vocab.txt", "1394523a67ddd404a825428018c0582a6998bcfa044ecbcbf1f4d71adb94c61c");
  const words = new Map(vocab.toString("utf8").split("\n").map((word,i) => [word,i]));
  const model = read("model.safetensors", "f65d0f325faadc1e121c319e2faa41170d3fa07d8c89abd48ca5358d9a223de2");
  const offset = model.byteOffset + 8 + Number(model.readBigUInt64LE(0));
  const table = new Float32Array(model.buffer,offset,29528 * width);
  return (text: string) => {
    const out = new Float32Array(width);
    const tokens = text.normalize("NFKD").toLowerCase().replace(/\p{M}/gu,"").match(/[a-z0-9]+/g) ?? [];
    for (const token of tokens) {
      if (stop.has(token) || token.length > 50) continue;
      const ids = [];
      let start = 0;
      while (start < token.length) {
        let end = token.length;
        while (end > start) {
          const id = words.get((start ? "##" : "") + token.slice(start,end));
          if (id !== undefined) {
            ids.push(id);
            break;
          }
          end--;
        }
        if (end === start) break;
        start = end;
      }
      if (start !== token.length) continue;
      for (const id of ids) {
        const base = id * width;
        for (let k=0;k<width;k++) out[k] = (out[k] ?? 0) + (table[base+k] ?? 0);
      }
    }
    const length = Math.sqrt(similarity(out,out));
    if (length) for (let k=0;k<width;k++) out[k] = (out[k] ?? 0) / length;
    return out;
  };
}

export function similarity(left: Float32Array, right: Float32Array) {
  let score = 0;
  for (let k=0;k<width;k++) score += (left[k] ?? 0) * (right[k] ?? 0);
  return score;
}
