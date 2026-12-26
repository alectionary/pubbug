import { createHash } from "node:crypto";
import type { UnifiedCase } from "../ledger";
import { calculate, methods, type Proof } from "../proof";
import { isXrayArchive } from "./finding-context";
import { worksheet } from "./worksheet";

type Dimensions = [number, number];
type ImageArchive = {
  kind: "images";
  covid: Dimensions[];
  others: [number, number, number][];
  evidence: string;
};

type Calculation = {
  kind: "calculation";
  proof: Proof;
  title: string;
  labels: string[];
  unit: string;
  original: string;
};

export type ReplyCheckSpec = {
  path: string;
  location: string;
  token: string;
} & (ImageArchive | Calculation);

const covid: Dimensions[] = [
  [1793, 1307], [1605, 1544], [1906, 1138], [1158, 1031], [1163, 1032], [1156, 1013], [1158, 1022],
  [477, 411], [508, 500], [344, 362], [405, 325], [374, 350], [380, 349], [522, 582],
  [483, 582], [516, 576], [508, 576], [541, 557], [533, 557], [568, 575], [577, 575],
  [1504, 1558], [2059, 1483], [1696, 1403], [2337, 2164], [1618, 1552], [1300, 1127], [1001, 776],
  [3902, 3219], [1538, 1364], [878, 835], [4122, 3245], [1425, 1393], [212, 208], [218, 231],
  [2226, 1842], [1161, 1261], [931, 1024], [1723, 1466], [2730, 2256], [2510, 2171], [1218, 1218],
  [1115, 993], [1992, 1285], [1281, 1652], [1522, 1323], [1249, 1243], [731, 740], [3676, 3176],
  [1451, 1194], [832, 686], [1273, 1346], [654, 605], [1420, 1448], [651, 659], [1007, 1024],
  [1168, 1064], [1979, 1564], [1989, 1463], [1826, 1363], [763, 771], [3267, 3153], [1598, 1550],
  [856, 729], [1677, 1611], [1924, 1210], [733, 916], [629, 708], [625, 707], [685, 615],
  [694, 613], [689, 512], [882, 888], [880, 891], [882, 876], [880, 874], [466, 399],
  [466, 395], [466, 397], [1127, 1163], [2386, 1835], [2567, 2190], [2724, 2979], [944, 1004],
  [1208, 1164], [1890, 1842], [3461, 3093], [2237, 1934], [981, 901], [3670, 3308], [2465, 2746],
  [450, 389], [862, 605], [756, 605], [952, 945], [1064, 913], [1064, 919], [834, 806],
  [894, 762], [972, 712], [1524, 1516], [820, 824], [1261, 982], [380, 312], [405, 303],
  [357, 326], [328, 237], [298, 294], [425, 448], [424, 437], [1401, 1402], [1404, 1412],
  [697, 572], [1261, 1248], [1438, 1201], [958, 826], [960, 779], [1800, 1439], [1107, 841],
  [1300, 1343], [3342, 4095], [1695, 1570], [1114, 1234], [1170, 1251], [1184, 1263],
];

export function replyCheckFor(c: UnifiedCase): ReplyCheckSpec | null {
  if (
    c.impactWithdrawn ||
    [c.status, c.sourceStatus, c.baseStatus].some(s => s === "overturned" || s === "withdrawn" || s === "retracted") ||
    !/^\/cases\/[a-zA-Z0-9_-]+$/.test(c.canonicalPath) ||
    (!isXrayArchive(c) && !c.proof)
  ) return null;

  const token = createHash("sha256").update(JSON.stringify([
    "reply-v1", c.caseId, c.doi, c.canonicalPath, c.location, c.claimRevisionHash,
    c.proof?.method, c.proof?.inputs, c.proof?.operator, c.proof?.reported,
  ])).digest("hex").slice(0, 32);
  const base = { path: c.canonicalPath, location: c.location.slice(0, 120), token };
  if (isXrayArchive(c)) return {
    ...base,
    kind: "images",
    covid,
    others: [[1024, 1024, 500], [1024, 1024, 500]],
    evidence: "/proof/" + c.caseId + "/" + c.claimRevisionHash + "/evidence.json",
  };
  if (!c.proof) return null;
  try {
    const { method } = c.proof;
    const sheet = c.pbId ? worksheet(c.pbId, c.proof) : null;
    const [title, ...labels] = methods[method];
    return {
      ...base,
      kind: "calculation",
      proof: c.proof,
      title: sheet?.title ?? title,
      labels: labels.map((label, index) => sheet?.rows[index]?.label ?? label),
      unit: sheet?.unit ?? (method === "percent" || method === "frequency" || method === "veFromRatio" ? "%" : ""),
      original: calculate(c.proof).result,
    };
  } catch {
    return null;
  }
}
