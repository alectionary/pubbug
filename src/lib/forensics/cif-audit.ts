import type { CodeAuditFinding } from "./code-audit";

export interface CifAtomSite {
  index: number;
  label: string;
  element: string;
  fx: number;
  fy: number;
  fz: number;
  occupancy: number;
}

export interface ParsedCifStructure {
  a: number;
  b: number;
  c: number;
  alpha: number;
  beta: number;
  gamma: number;
  lattice: [[number, number, number], [number, number, number], [number, number, number]];
  atoms: CifAtomSite[];
  hasPartialOccupancy: boolean;
}

export interface CifSanityReport {
  atomCount: number;
  skippedReason?: string | undefined;
  overlappingPairs: Array<{ i: number; j: number; elemI: string; elemJ: string; dist: number; limit: number }>;
  overcoordinatedH: number[];
  overcoordinatedC: number[];
  floatingAtoms: number[];
}

const COVALENT_RADII: Record<string, number> = {
  H: 0.31, He: 0.28, Li: 1.28, Be: 0.96, B: 0.84, C: 0.76, N: 0.71, O: 0.66, F: 0.57, Ne: 0.58,
  Na: 1.66, Mg: 1.41, Al: 1.21, Si: 1.11, P: 1.07, S: 1.05, Cl: 1.02, Ar: 1.06,
  K: 2.03, Ca: 1.76, Sc: 1.7, Ti: 1.6, V: 1.53, Cr: 1.39, Mn: 1.39, Fe: 1.32, Co: 1.26, Ni: 1.24,
  Cu: 1.32, Zn: 1.22, Ga: 1.22, Ge: 1.2, As: 1.19, Se: 1.2, Br: 1.2, Kr: 1.16,
  Rb: 2.2, Sr: 1.95, Y: 1.9, Zr: 1.75, Nb: 1.64, Mo: 1.54, Tc: 1.47, Ru: 1.46, Rh: 1.42, Pd: 1.39,
  Ag: 1.45, Cd: 1.44, In: 1.42, Sn: 1.39, Sb: 1.39, Te: 1.38, I: 1.39, Xe: 1.4,
  Cs: 2.44, Ba: 2.15, La: 2.07, Ce: 2.04, Pr: 2.03, Nd: 2.01, Pm: 1.99, Sm: 1.98, Eu: 1.98,
  Gd: 1.96, Tb: 1.94, Dy: 1.92, Ho: 1.92, Er: 1.89, Tm: 1.9, Yb: 1.87, Lu: 1.87,
  Hf: 1.75, Ta: 1.7, W: 1.62, Re: 1.51, Os: 1.44, Ir: 1.41, Pt: 1.36, Au: 1.36, Hg: 1.32,
  Tl: 1.45, Pb: 1.46, Bi: 1.48, Th: 2.06, U: 1.96,
};

const NON_METALS = new Set([
  "H", "He", "B", "C", "N", "O", "F", "Ne", "Si", "P", "S", "Cl", "Ar",
  "As", "Se", "Br", "Kr", "Te", "I", "Xe", "At", "Rn",
]);

const VDW_RADIUS_H = 1.2;

function parseCifFloat(raw: string): number | null {
  const cleaned = raw.trim().replace(/\([^)]*\)$/, "");
  if (!cleaned || cleaned === "." || cleaned === "?") return null;
  const val = Number(cleaned);
  return Number.isFinite(val) ? val : null;
}

function normalizeElement(raw: string): string {
  const m = raw.trim().match(/^([A-Z][a-z]?)/);
  if (m?.[1] && COVALENT_RADII[m[1]] !== undefined) return m[1];
  const m2 = raw.trim().match(/^([A-Za-z]{1,2})/);
  if (!m2?.[1]) return "";
  const sym = m2[1][0]?.toUpperCase() + (m2[1][1]?.toLowerCase() ?? "");
  if (COVALENT_RADII[sym] !== undefined) return sym;
  const one = m2[1][0]?.toUpperCase() ?? "";
  return COVALENT_RADII[one] !== undefined ? one : "";
}

function buildTriclinicLattice(
  a: number,
  b: number,
  c: number,
  alphaDeg: number,
  betaDeg: number,
  gammaDeg: number,
): [[number, number, number], [number, number, number], [number, number, number]] | null {
  const deg = Math.PI / 180;
  const alpha = alphaDeg * deg;
  const beta = betaDeg * deg;
  const gamma = gammaDeg * deg;
  const cosA = Math.cos(alpha);
  const cosB = Math.cos(beta);
  const cosG = Math.cos(gamma);
  const sinG = Math.sin(gamma);
  if (Math.abs(sinG) < 1e-8) return null;

  const cx = c * cosB;
  const cy = (c * (cosA - cosB * cosG)) / sinG;
  const czSq = c * c - cx * cx - cy * cy;
  if (czSq <= 1e-10) return null;
  const cz = Math.sqrt(czSq);

  return [
    [a, 0, 0],
    [b * cosG, b * sinG, 0],
    [cx, cy, cz],
  ];
}

function tokenizeCifLine(line: string): string[] {
  const tokens: string[] = [];
  let i = 0;
  while (i < line.length) {
    while (i < line.length && /\s/.test(line[i] ?? "")) i += 1;
    if (i >= line.length) break;
    const ch = line[i];
    if (ch === "#") break;
    if (ch === "'" || ch === '"') {
      const quote = ch;
      i += 1;
      const start = i;
      while (i < line.length && line[i] !== quote) i += 1;
      tokens.push(line.slice(start, i));
      i += 1;
    } else {
      const start = i;
      while (i < line.length && !/\s/.test(line[i] ?? "")) i += 1;
      tokens.push(line.slice(start, i));
    }
  }
  return tokens;
}

export function parseCifStructure(text: string): ParsedCifStructure | null {
  const lines = text.split(/\r?\n/);
  let a: number | null = null;
  let b: number | null = null;
  let c: number | null = null;
  let alpha = 90;
  let beta = 90;
  let gamma = 90;

  const scalarRe = /^(_cell_(?:length_[abc]|angle_(?:alpha|beta|gamma)))\s+(\S+)/i;
  for (const raw of lines) {
    const trimmed = raw.trim();
    const m = trimmed.match(scalarRe);
    if (!m?.[1] || !m[2]) continue;
    const val = parseCifFloat(m[2]);
    if (val === null) continue;
    const key = m[1].toLowerCase();
    if (key === "_cell_length_a") a = val;
    else if (key === "_cell_length_b") b = val;
    else if (key === "_cell_length_c") c = val;
    else if (key === "_cell_angle_alpha") alpha = val;
    else if (key === "_cell_angle_beta") beta = val;
    else if (key === "_cell_angle_gamma") gamma = val;
  }

  if (a === null || b === null || c === null || a <= 0 || b <= 0 || c <= 0) return null;
  const lattice = buildTriclinicLattice(a, b, c, alpha, beta, gamma);
  if (!lattice) return null;

  const atoms: CifAtomSite[] = [];
  let hasPartialOccupancy = false;

  for (let i = 0; i < lines.length; i++) {
    if ((lines[i] ?? "").trim().toLowerCase() !== "loop_") continue;
    const headers: string[] = [];
    let j = i + 1;
    while (j < lines.length) {
      const t = (lines[j] ?? "").trim();
      if (!t || t.startsWith("#")) {
        j += 1;
        continue;
      }
      if (t.startsWith("_")) {
        headers.push(t.toLowerCase());
        j += 1;
      } else {
        break;
      }
    }
    const idxX = headers.indexOf("_atom_site_fract_x");
    const idxY = headers.indexOf("_atom_site_fract_y");
    const idxZ = headers.indexOf("_atom_site_fract_z");
    if (idxX < 0 || idxY < 0 || idxZ < 0) continue;

    const idxSym = headers.indexOf("_atom_site_type_symbol");
    const idxLbl = headers.indexOf("_atom_site_label");
    const idxOcc = headers.indexOf("_atom_site_occupancy");

    while (j < lines.length) {
      const t = (lines[j] ?? "").trim();
      if (!t || t.startsWith("#")) {
        j += 1;
        continue;
      }
      if (
        t.startsWith("_") ||
        t.toLowerCase() === "loop_" ||
        t.toLowerCase().startsWith("data_")
      ) {
        break;
      }
      const toks = tokenizeCifLine(t);
      if (toks.length >= headers.length) {
        const fx = parseCifFloat(toks[idxX] ?? "");
        const fy = parseCifFloat(toks[idxY] ?? "");
        const fz = parseCifFloat(toks[idxZ] ?? "");
        const rawSym = (idxSym >= 0 ? toks[idxSym] : undefined) ?? (idxLbl >= 0 ? toks[idxLbl] : "");
        const elem = normalizeElement(rawSym ?? "");
        const occ = idxOcc >= 0 ? (parseCifFloat(toks[idxOcc] ?? "") ?? 1) : 1;
        if (occ < 0.99) hasPartialOccupancy = true;
        if (fx !== null && fy !== null && fz !== null && elem) {
          atoms.push({
            index: atoms.length,
            label: (idxLbl >= 0 ? toks[idxLbl] : `${elem}${atoms.length + 1}`) ?? elem,
            element: elem,
            fx: ((fx % 1) + 1) % 1,
            fy: ((fy % 1) + 1) % 1,
            fz: ((fz % 1) + 1) % 1,
            occupancy: occ,
          });
        }
      }
      j += 1;
    }
    if (atoms.length > 0) break;
  }

  if (atoms.length === 0) return null;
  return { a, b, c, alpha, beta, gamma, lattice, atoms, hasPartialOccupancy };
}

function minPeriodicDistanceSq(
  fx1: number,
  fy1: number,
  fz1: number,
  fx2: number,
  fy2: number,
  fz2: number,
  v00: number,
  v10: number,
  v11: number,
  v20: number,
  v21: number,
  v22: number,
): number {
  let dfx = fx2 - fx1;
  let dfy = fy2 - fy1;
  let dfz = fz2 - fz1;
  dfx -= Math.round(dfx);
  dfy -= Math.round(dfy);
  dfz -= Math.round(dfz);

  let bestSq = Infinity;
  for (let sx = -1; sx <= 1; sx++) {
    const ux = dfx + sx;
    const xBase = ux * v00;
    for (let sy = -1; sy <= 1; sy++) {
      const uy = dfy + sy;
      const x1 = xBase + uy * v10;
      const y1 = uy * v11;
      for (let sz = -1; sz <= 1; sz++) {
        const uz = dfz + sz;
        const x = x1 + uz * v20;
        const y = y1 + uz * v21;
        const z = uz * v22;
        const dSq = x * x + y * y + z * z;
        if (dSq < bestSq) bestSq = dSq;
      }
    }
  }
  return bestSq;
}

export function checkCifSanity(cifText: string): CifSanityReport | null {
  const parsed = parseCifStructure(cifText);
  if (!parsed) return null;
  const n = parsed.atoms.length;
  if (parsed.hasPartialOccupancy) {
    return {
      atomCount: n,
      skippedReason: "Partial occupancy (disordered crystal sites) skipped to avoid false positives.",
      overlappingPairs: [],
      overcoordinatedH: [],
      overcoordinatedC: [],
      floatingAtoms: [],
    };
  }
  if (n > 1200) {
    return {
      atomCount: n,
      skippedReason: `Structure has ${n} sites (> 1200 browser/TS limit).`,
      overlappingPairs: [],
      overcoordinatedH: [],
      overcoordinatedC: [],
      floatingAtoms: [],
    };
  }

  const overlappingPairs: CifSanityReport["overlappingPairs"] = [];
  const covalentNeighbors: number[][] = Array.from({ length: n }, () => []);
  const hVdwNeighbors = new Int32Array(n);
  const radii = new Float64Array(n);
  const isH = new Uint8Array(n);
  const fxs = new Float64Array(n);
  const fys = new Float64Array(n);
  const fzs = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const ai = parsed.atoms[i];
    if (!ai) continue;
    radii[i] = COVALENT_RADII[ai.element] ?? 1.0;
    isH[i] = ai.element === "H" ? 1 : 0;
    fxs[i] = ai.fx;
    fys[i] = ai.fy;
    fzs[i] = ai.fz;
  }

  const isOrthogonal =
    Math.abs(parsed.alpha - 90) < 1e-6 &&
    Math.abs(parsed.beta - 90) < 1e-6 &&
    Math.abs(parsed.gamma - 90) < 1e-6;
  const v00 = parsed.lattice[0][0];
  const v10 = parsed.lattice[1][0];
  const v11 = parsed.lattice[1][1];
  const v20 = parsed.lattice[2][0];
  const v21 = parsed.lattice[2][1];
  const v22 = parsed.lattice[2][2];
  const vdwHSq = VDW_RADIUS_H * VDW_RADIUS_H;

  for (let i = 0; i < n; i++) {
    const ai = parsed.atoms[i];
    if (!ai) continue;
    const ri = radii[i] ?? 1.0;
    const fxi = fxs[i] ?? 0;
    const fyi = fys[i] ?? 0;
    const fzi = fzs[i] ?? 0;
    const hi = isH[i] === 1;
    for (let j = i + 1; j < n; j++) {
      const aj = parsed.atoms[j];
      if (!aj) continue;
      const rj = radii[j] ?? 1.0;
      let distSq: number;
      if (isOrthogonal) {
        let dfx = (fxs[j] ?? 0) - fxi;
        let dfy = (fys[j] ?? 0) - fyi;
        let dfz = (fzs[j] ?? 0) - fzi;
        dfx -= Math.round(dfx);
        dfy -= Math.round(dfy);
        dfz -= Math.round(dfz);
        const dx = dfx * v00;
        const dy = dfy * v11;
        const dz = dfz * v22;
        distSq = dx * dx + dy * dy + dz * dz;
      } else {
        distSq = minPeriodicDistanceSq(
          fxi,
          fyi,
          fzi,
          fxs[j] ?? 0,
          fys[j] ?? 0,
          fzs[j] ?? 0,
          v00,
          v10,
          v11,
          v20,
          v21,
          v22,
        );
      }

      const overlapLimit = ri < rj ? ri : rj;
      if (distSq < overlapLimit * overlapLimit) {
        overlappingPairs.push({
          i,
          j,
          elemI: ai.element,
          elemJ: aj.element,
          dist: Math.sqrt(distSq),
          limit: overlapLimit,
        });
      }

      const bondCutoff = 1.15 * (ri + rj);
      if (distSq <= bondCutoff * bondCutoff) {
        covalentNeighbors[i]?.push(j);
        covalentNeighbors[j]?.push(i);
      }

      if (distSq <= vdwHSq) {
        if (hi) hVdwNeighbors[i] = (hVdwNeighbors[i] ?? 0) + 1;
        if (isH[j] === 1) hVdwNeighbors[j] = (hVdwNeighbors[j] ?? 0) + 1;
      }
    }
  }

  const overcoordinatedH: number[] = [];
  const overcoordinatedC: number[] = [];
  const floatingAtoms: number[] = [];

  for (let i = 0; i < n; i++) {
    const ai = parsed.atoms[i];
    if (!ai) continue;
    const nbrs = covalentNeighbors[i] ?? [];
    if (ai.element === "H" && (hVdwNeighbors[i] ?? 0) > 1) {
      overcoordinatedH.push(i);
    }
    if (ai.element === "C" && nbrs.length > 4) {
      const touchesMetal = nbrs.some((ni) => {
        const el = parsed.atoms[ni]?.element ?? "";
        return el !== "" && !NON_METALS.has(el);
      });
      if (!touchesMetal) overcoordinatedC.push(i);
    }
    if (nbrs.length === 0) {
      floatingAtoms.push(i);
    }
  }

  return {
    atomCount: n,
    overlappingPairs,
    overcoordinatedH,
    overcoordinatedC,
    floatingAtoms,
  };
}

export function auditCifFile(file: { name: string; content: string }): CodeAuditFinding[] {
  if (!file.name.toLowerCase().endsWith(".cif")) return [];
  const report = checkCifSanity(file.content);
  if (!report || report.skippedReason) return [];

  const findings: CodeAuditFinding[] = [];
  if (report.overlappingPairs.length > 0) {
    const first = report.overlappingPairs[0];
    findings.push({
      id: `cif-overlap-${file.name}`,
      file: file.name,
      line: 1,
      rule: "cif_atomic_overlap",
      severity: "CRITICAL",
      title: `Atomic overlap in CIF crystal structure (${report.overlappingPairs.length} pair(s))`,
      snippet: first
        ? `${first.elemI}(#${first.i})–${first.elemJ}(#${first.j}): d = ${first.dist.toFixed(3)} A < min r_cov (${first.limit.toFixed(2)} A)`
        : `${report.overlappingPairs.length} overlapping atom pairs`,
      explanation: `Found ${report.overlappingPairs.length} atom pair(s) closer than the smaller atom's covalent radius under periodic boundary conditions (Jablonka mofchecker overlap criterion). Verify whether the CIF contains unresolved symmetry duplicates or unphysical clashing coordinates.`,
    });
  }
  if (report.overcoordinatedH.length > 0) {
    findings.push({
      id: `cif-overh-${file.name}`,
      file: file.name,
      line: 1,
      rule: "cif_overcoordinated_hydrogen",
      severity: "CRITICAL",
      title: `Overcoordinated hydrogen in CIF structure (${report.overcoordinatedH.length} site(s))`,
      snippet: `H site indices: ${report.overcoordinatedH.slice(0, 6).join(", ")}`,
      explanation: `${report.overcoordinatedH.length} hydrogen site(s) have more than 1 neighbor within the H van der Waals radius (1.20 A), violating normal monovalent hydrogen geometry (Jablonka mofchecker).`,
    });
  }
  if (report.overcoordinatedC.length > 0) {
    findings.push({
      id: `cif-overc-${file.name}`,
      file: file.name,
      line: 1,
      rule: "cif_overcoordinated_carbon",
      severity: "HIGH",
      title: `Overcoordinated carbon (CN > 4) in CIF structure (${report.overcoordinatedC.length} site(s))`,
      snippet: `C site indices: ${report.overcoordinatedC.slice(0, 6).join(", ")}`,
      explanation: `${report.overcoordinatedC.length} non-metal-bonded carbon site(s) have coordination number > 4 (Jablonka mofchecker), indicating misplaced or duplicate atoms in the CIF.`,
    });
  }
  if (report.floatingAtoms.length > 0) {
    findings.push({
      id: `cif-float-${file.name}`,
      file: file.name,
      line: 1,
      rule: "cif_floating_atom",
      severity: "MEDIUM",
      title: `Unbonded floating atom(s) in CIF structure (${report.floatingAtoms.length} site(s))`,
      snippet: `Isolated site indices: ${report.floatingAtoms.slice(0, 6).join(", ")}`,
      explanation: `${report.floatingAtoms.length} atom site(s) have zero covalent neighbors (Jablonka mofchecker). Check for stray solvent oxygen atoms missing hydrogens or misplaced coordinates.`,
    });
  }
  return findings;
}
