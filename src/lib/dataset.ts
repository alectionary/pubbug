import { calculate, repo, type Proof } from "./proof";

type Entry = {
  id: string;
  doi: string;
  source: string;
  corrected: boolean;
  proof: Proof;
};

export function dataset(entries: Entry[]) {
  return {
    format: "pubbug/v1",
    license: repo + "/blob/main/LICENSE",
    items: entries.map(({ id, doi, source, corrected, proof }) => ({
      id, doi, source, corrected,
      finding: "https://pubbug.org/pcve/" + id,
      proof: {
        method: proof.method,
        inputs: proof.inputs,
        operator: proof.operator,
        reported: proof.reported,
      },
    })),
  };
}

export function replay(data: ReturnType<typeof dataset>) {
  if (data?.format !== "pubbug/v1" || !Array.isArray(data.items) || !data.items.length)
    throw Error("Expected a pubbug/v1 file with at least one calculation.");
  return data.items.map(({ id, proof }) => {
    if (typeof id !== "string" || !/^PB-\d+$/.test(id))
      throw Error("Invalid finding ID.");
    return { id, ...calculate(proof) };
  });
}
