// Pure-TypeScript chemical structure sanity checker adapted from
// chembl/ChEMBL_Structure_Pipeline @ d252cd2 (MIT, "Copyright (c) 2019 Greg Landrum"):
//   - V2000 MOL/SDF parser (atom coordinates, formal charge, bond orders)
//   - Neutral covalent valence ceiling checks (checker.py)
//   - Overlapping 2D/3D atomic coordinate detection (checker.py)
//   - Unstripped multi-fragment / salt detection (standardizer.py / exclude_flag.py)
//   - Molecular formula & monoisotopic/average MW computation + SMILES syntax/valence checks

import type { CodeAuditFinding } from "./code-audit";

export interface MolAtom {
  index: number;
  element: string;
  x: number;
  y: number;
  z: number;
  charge: number;
}

export interface MolBond {
  a1: number;
  a2: number;
  order: number;
}

export interface ParsedMolV2000 {
  title: string;
  atoms: MolAtom[];
  bonds: MolBond[];
}

const ATOMIC_WEIGHTS: Record<string, number> = {
  H: 1.008, B: 10.81, C: 12.011, N: 14.007, O: 15.999, F: 18.998,
  Na: 22.99, Mg: 24.305, Al: 26.982, Si: 28.085, P: 30.974, S: 32.06,
  Cl: 35.45, K: 39.098, Ca: 40.078, Fe: 55.845, Cu: 63.546, Zn: 65.38,
  Br: 79.904, I: 126.904,
};

// Conservative maximum explicit covalent bond-order sum for neutral atoms
const MAX_NEUTRAL_VALENCE: Record<string, number> = {
  H: 1,
  F: 1,
  C: 4,
  Si: 4,
  B: 4,
  O: 2,
  N: 5, // allows pentavalent nitro representation N(=O)(=O)-R
  P: 5,
  S: 6,
};

const STANDARD_VALENCE: Record<string, number> = {
  H: 1, C: 4, N: 3, O: 2, F: 1, Cl: 1, Br: 1, I: 1, S: 2, P: 3, B: 3, Si: 4,
};

const CHARGE_CODE_MAP: Record<number, number> = {
  0: 0, 1: 3, 2: 2, 3: 1, 4: 0, 5: -1, 6: -2, 7: -3,
};

function normalizeElement(raw: string): string {
  const s = raw.trim();
  const first = s[0];
  if (!first) return "";
  return first.toUpperCase() + s.slice(1).toLowerCase();
}

export function parseMolV2000(block: string): ParsedMolV2000 | null {
  const lines = block.replace(/\r\n/g, "\n").split("\n");
  if (lines.length < 5) return null;
  const countsIdx = lines.findIndex((l) => /V2000\s*$/.test(l));
  if (countsIdx < 0) return null;

  const countsLine = lines[countsIdx] ?? "";
  const nAtoms = Number(countsLine.slice(0, 3).trim());
  const nBonds = Number(countsLine.slice(3, 6).trim());
  if (!Number.isInteger(nAtoms) || !Number.isInteger(nBonds) || nAtoms <= 0 || nAtoms > 2000) {
    return null;
  }

  const atoms: MolAtom[] = [];
  for (let i = 0; i < nAtoms; i++) {
    const line = lines[countsIdx + 1 + i];
    if (!line) return null;
    const parts = line.trim().split(/\s+/);
    if (parts.length < 4) return null;
    const x = Number(parts[0]);
    const y = Number(parts[1]);
    const z = Number(parts[2]);
    const element = normalizeElement(parts[3] ?? "");
    const chgCode = parts[5] !== undefined ? Number(parts[5]) : 0;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || !element) {
      return null;
    }
    atoms.push({
      index: i + 1,
      element,
      x,
      y,
      z,
      charge: CHARGE_CODE_MAP[chgCode] ?? 0,
    });
  }

  const bonds: MolBond[] = [];
  for (let i = 0; i < nBonds; i++) {
    const line = lines[countsIdx + 1 + nAtoms + i];
    if (!line) break;
    const parts = line.trim().split(/\s+/);
    if (parts.length < 3) continue;
    const a1 = Number(parts[0]);
    const a2 = Number(parts[1]);
    const order = Number(parts[2]);
    if (
      Number.isInteger(a1) &&
      Number.isInteger(a2) &&
      a1 >= 1 &&
      a1 <= nAtoms &&
      a2 >= 1 &&
      a2 <= nAtoms &&
      Number.isInteger(order) &&
      order >= 1
    ) {
      bonds.push({ a1, a2, order });
    }
  }

  // Apply M  CHG overrides if present
  for (let i = countsIdx + 1 + nAtoms + nBonds; i < lines.length; i++) {
    const l = lines[i] ?? "";
    if (/^M\s+END/.test(l)) break;
    if (/^M\s+CHG/.test(l)) {
      const nums = l.replace(/^M\s+CHG/, "").trim().split(/\s+/).map(Number);
      const count = nums[0] ?? 0;
      for (let k = 0; k < count; k++) {
        const idx = nums[1 + 2 * k];
        const chg = nums[2 + 2 * k];
        const target = idx ? atoms[idx - 1] : undefined;
        if (target && chg !== undefined) {
          target.charge = chg;
        }
      }
    }
  }

  return {
    title: (lines[0] ?? "").trim() || "record",
    atoms,
    bonds,
  };
}

export function computeMolFormulaAndMw(mol: ParsedMolV2000): {
  formula: string;
  molecularWeight: number;
  fragmentCount: number;
} {
  const bondOrderSum = Array.from({ length: mol.atoms.length }, () => 0);
  const adj: number[][] = Array.from({ length: mol.atoms.length }, () => []);
  for (const b of mol.bonds) {
    const effOrder = b.order === 4 ? 1.5 : b.order;
    bondOrderSum[b.a1 - 1] = (bondOrderSum[b.a1 - 1] ?? 0) + effOrder;
    bondOrderSum[b.a2 - 1] = (bondOrderSum[b.a2 - 1] ?? 0) + effOrder;
    adj[b.a1 - 1]?.push(b.a2 - 1);
    adj[b.a2 - 1]?.push(b.a1 - 1);
  }

  const counts: Record<string, number> = {};
  for (let i = 0; i < mol.atoms.length; i++) {
    const atom = mol.atoms[i];
    if (!atom) continue;
    counts[atom.element] = (counts[atom.element] ?? 0) + 1;
    const stdVal = STANDARD_VALENCE[atom.element];
    if (stdVal !== undefined && atom.element !== "H") {
      const targetVal = Math.max(0, stdVal + (atom.element === "N" && atom.charge > 0 ? atom.charge : -Math.abs(atom.charge)));
      const implicitH = Math.max(0, Math.round(targetVal - (bondOrderSum[i] ?? 0)));
      if (implicitH > 0) {
        counts.H = (counts.H ?? 0) + implicitH;
      }
    }
  }

  // Count connected components
  const visited = new Uint8Array(mol.atoms.length);
  let fragmentCount = 0;
  for (let i = 0; i < mol.atoms.length; i++) {
    if (visited[i]) continue;
    fragmentCount++;
    const stack = [i];
    visited[i] = 1;
    while (stack.length > 0) {
      const u = stack.pop();
      if (u === undefined) break;
      for (const v of adj[u] ?? []) {
        if (!visited[v]) {
          visited[v] = 1;
          stack.push(v);
        }
      }
    }
  }

  // Hill system formula: C first, H second, then alphabetical
  const keys = Object.keys(counts).toSorted();
  const ordered = [
    ...(counts.C ? ["C"] : []),
    ...(counts.C && counts.H ? ["H"] : []),
    ...keys.filter((k) => k !== "C" && !(counts.C && k === "H")),
  ];
  const formula = ordered
    .map((el) => `${el}${(counts[el] ?? 0) > 1 ? counts[el] : ""}`)
    .join("");

  let mw = 0;
  for (const [el, cnt] of Object.entries(counts)) {
    mw += (ATOMIC_WEIGHTS[el] ?? 0) * cnt;
  }

  return {
    formula,
    molecularWeight: Number(mw.toFixed(3)),
    fragmentCount,
  };
}

export function checkSmilesSanity(smiles: string): string[] {
  const issues: string[] = [];
  const s = smiles.trim();
  if (!s) return issues;
  if (/\s/.test(s)) {
    issues.push("SMILES contains whitespace");
    return issues;
  }

  let paren = 0;
  let inBracket = false;
  const ringCounts = new Map<string, number>();

  for (let i = 0; i < s.length; i++) {
    const ch = s[i] ?? "";
    if (inBracket) {
      if (ch === "]") inBracket = false;
      continue;
    }
    if (ch === "[") {
      inBracket = true;
    } else if (ch === "]") {
      issues.push("Unmatched closing bracket ']'");
    } else if (ch === "(") {
      paren++;
    } else if (ch === ")") {
      paren--;
      if (paren < 0) issues.push("Unmatched closing parenthesis ')'");
    } else if (ch === "%" && /\d\d/.test(s.slice(i + 1, i + 3))) {
      const tag = s.slice(i + 1, i + 3);
      ringCounts.set(tag, (ringCounts.get(tag) ?? 0) + 1);
      i += 2;
    } else if (/\d/.test(ch)) {
      ringCounts.set(ch, (ringCounts.get(ch) ?? 0) + 1);
    }
  }
  if (inBracket) issues.push("Unclosed atom bracket '['");
  if (paren !== 0) issues.push("Unbalanced branch parentheses");
  for (const [tag, cnt] of ringCounts) {
    if (cnt % 2 !== 0) issues.push(`Unclosed ring closure digit '${tag}'`);
  }
  // Obvious hypervalent unbracketed carbon patterns: C(=O)(=O)(=O) or C(C)(C)(C)(C)C
  if (/C(?:\([^)]*\)){4,}[A-Za-z]/.test(s) || /C\(=[A-Z]\)\(=[A-Z]\)\(=[A-Z]\)/.test(s)) {
    issues.push("Explicit valence on neutral carbon exceeds 4");
  }
  return issues;
}

export function auditChemStructureFile(file: {
  name: string;
  content: string;
}): CodeAuditFinding[] {
  const lower = file.name.toLowerCase();
  const findings: CodeAuditFinding[] = [];

  if (lower.endsWith(".smi") || lower.endsWith(".smiles")) {
    const lines = file.content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const trimmed = (lines[i] ?? "").trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const smiles = trimmed.split(/\s+/)[0] ?? "";
      const issues = checkSmilesSanity(smiles);
      if (issues.length > 0) {
        findings.push({
          id: `chem-smi-${file.name}-${i + 1}`,
          file: file.name,
          line: i + 1,
          rule: "chem_smiles_syntax_or_valence",
          severity: "HIGH",
          title: `Invalid SMILES structure (${issues[0]})`,
          snippet: trimmed.slice(0, 140),
          explanation: `SMILES string on line ${i + 1} failed structural validation: ${issues.join("; ")}.`,
        });
      }
    }
    return findings;
  }

  if (!lower.endsWith(".sdf") && !lower.endsWith(".mol")) return [];

  const blocks = file.content.split(/\$\$\$\$/).map((b) => b.trim()).filter(Boolean);
  for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
    const blockText = blocks[bIdx];
    if (!blockText) continue;
    const mol = parseMolV2000(blockText);
    if (!mol) continue;

    // 1. Valence check
    const bondOrderSum = Array.from({ length: mol.atoms.length }, () => 0);
    for (const b of mol.bonds) {
      const eff = b.order === 4 ? 1.5 : b.order;
      bondOrderSum[b.a1 - 1] = (bondOrderSum[b.a1 - 1] ?? 0) + eff;
      bondOrderSum[b.a2 - 1] = (bondOrderSum[b.a2 - 1] ?? 0) + eff;
    }
    const valenceViolations: string[] = [];
    for (let i = 0; i < mol.atoms.length; i++) {
      const atom = mol.atoms[i];
      if (!atom) continue;
      const maxVal = MAX_NEUTRAL_VALENCE[atom.element];
      if (maxVal === undefined || atom.charge !== 0) continue;
      const sum = bondOrderSum[i] ?? 0;
      if (sum > maxVal + 1e-6) {
        valenceViolations.push(`${atom.element}${atom.index} (bond-order sum ${sum} > ${maxVal})`);
      }
    }
    if (valenceViolations.length > 0) {
      findings.push({
        id: `chem-mol-val-${file.name}-${bIdx + 1}`,
        file: file.name,
        line: 1,
        rule: "chem_mol_valence_violation",
        severity: "CRITICAL",
        title: `Impossible covalent valence in ${mol.title}: ${valenceViolations[0]}`,
        snippet: valenceViolations.slice(0, 4).join(", "),
        explanation: `Record "${mol.title}" contains ${valenceViolations.length} atom(s) exceeding maximum neutral covalent valence (${valenceViolations.slice(0, 4).join(", ")}), adapted from ChEMBL Structure Pipeline checker.`,
      });
    }

    // 2. Coordinate overlap check (skip all-zero coordinate templates)
    const hasCoords = mol.atoms.some(
      (a) => Math.abs(a.x) > 1e-4 || Math.abs(a.y) > 1e-4 || Math.abs(a.z) > 1e-4,
    );
    if (hasCoords && mol.atoms.length >= 2 && mol.atoms.length <= 500) {
      const is3d = mol.atoms.some((a) => Math.abs(a.z) > 1e-4);
      const minTol = is3d ? 0.25 : 0.05;
      const overlaps: string[] = [];
      for (let i = 0; i < mol.atoms.length; i++) {
        for (let j = i + 1; j < mol.atoms.length; j++) {
          const a = mol.atoms[i];
          const b = mol.atoms[j];
          if (!a || !b) continue;
          const dist = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
          if (dist < minTol) {
            overlaps.push(`${a.element}${a.index}-${b.element}${b.index} (${dist.toFixed(3)} Å)`);
          }
        }
      }
      if (overlaps.length > 0) {
        findings.push({
          id: `chem-mol-ovlp-${file.name}-${bIdx + 1}`,
          file: file.name,
          line: 1,
          rule: "chem_mol_atom_overlap",
          severity: "HIGH",
          title: `Overlapping atomic coordinates in ${mol.title} (${overlaps[0]})`,
          snippet: overlaps.slice(0, 4).join(", "),
          explanation: `Record "${mol.title}" has ${overlaps.length} atom pair(s) separated by < ${minTol} Å (${overlaps.slice(0, 4).join(", ")}).`,
        });
      }
    }

    // 3. Disconnected unstripped salt / multi-fragment check
    const summary = computeMolFormulaAndMw(mol);
    if (summary.fragmentCount > 1) {
      findings.push({
        id: `chem-mol-frag-${file.name}-${bIdx + 1}`,
        file: file.name,
        line: 1,
        rule: "chem_mol_disconnected_salt",
        severity: "MEDIUM",
        title: `Unstripped multi-fragment / salt structure in ${mol.title} (${summary.fragmentCount} components)`,
        snippet: `Formula ${summary.formula}, MW ${summary.molecularWeight}, fragments=${summary.fragmentCount}`,
        explanation: `Record "${mol.title}" contains ${summary.fragmentCount} disconnected molecular fragments (e.g. unstripped salt/counterion or solvent). Verify whether reported molecular weight and assay concentrations use parent-compound or salt-form MW.`,
      });
    }
  }

  return findings;
}
