const root = new URL("/api/panel-v1/", self.location.origin).href;
importScripts(root + "ort.wasm.min.js");
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = root;

async function session(file, digest) {
  const response = await fetch(root + file);
  if (!response.ok) throw new Error("Missing model");
  const bytes = await response.arrayBuffer();
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  if (Array.from(hash, x => x.toString(16).padStart(2, "0")).join("") !== digest) throw new Error("Invalid model");
  return ort.InferenceSession.create(bytes, { executionProviders: ["wasm"] });
}

function tensor(pixels) {
  const n = 224 * 224;
  const data = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    data[i] = (pixels[4*i]/255 - 0.485)/0.229;
    data[n+i] = (pixels[4*i+1]/255 - 0.456)/0.224;
    data[2*n+i] = (pixels[4*i+2]/255 - 0.406)/0.225;
  }
  return new ort.Tensor("float32", data, [1,3,224,224]);
}

function strongest(a,b) {
  let best = -Infinity;
  let cells;
  for (let i=0;i<49;i++) {
    for (let j=0;j<49;j++) {
      let dot = 0;
      for (let c=0;c<64;c++) dot += a[c*49+i]*b[c*49+j];
      if (dot>best) {
        best = dot;
        cells = [i,j];
      }
    }
  }
  if (!cells || !Number.isFinite(best)) throw new Error("Invalid features");
  return cells;
}

self.onmessage = async ({ data }) => {
  try {
    const encoder = await session("embedder.onnx","48a64b79d492ad62c6eae8b1ff8af7eb966ecb67284f990d5e61ba12708874a9");
    const verifier = await session("verifier.onnx","42fe633a230352d8b8678f4f23f19251907e0d3585b97aa87e1adbc928fa7af0");
    const a = await encoder.run({image:tensor(data[0])});
    const b = await encoder.run({image:tensor(data[1])});
    const result = await verifier.run({emb_a:a.embedding,emb_b:b.embedding,map_a:a.spatial_map,map_b:b.spatial_map});
    const score = result.prob.data[0];
    if (!Number.isFinite(score)) throw new Error("Invalid comparison");
    self.postMessage({score,cells:strongest(a.spatial_map.data,b.spatial_map.data)});
  } catch {
    self.postMessage(null);
  }
};
