import { z } from "zod";

const name = z.string().trim().min(1).max(120);
export const derivation = z.object({
  inputs: z.array(name).min(1).max(24),
  steps: z
    .array(
      z.object({
        label: name,
        formula: z.string().trim().min(1).max(180),
      }),
    )
    .min(1)
    .max(10),
});
type Work = z.infer<typeof derivation>;

export const derivationTask = `derive [printed values, in order] for a consequential calculation the other methods cannot do. Include one additional field "work":{"inputs":["short input name and unit", ...],"steps":[{"label":"quantity and unit","formula":"(x1-x2)/x3"},{"label":"percent","formula":"100*s1"}]}. Name every value and use all of them. x1, x2, ... refer to values. s1, s2, ... refer to earlier steps only. Reuse an input by referring to it again. Each step must depend on supplied evidence. Use only + - * / ( ) abs sqrt ln exp min(a,b) max(a,b) mean(x1,x2,...) count(x1,x2,...). For an unweighted mean of reported items, use mean with at least two distinct input references. To count the items, use count with those same distinct input references. Never construct item counts by adding constants. Write x1*x1 for a square. The only allowed constants are 0, 1, 2, 100, 1000 and 1.96 for identities, scaling and the normal 95% critical value. Use explicit * for multiplication. Never synthesize missing observations or scientific assumptions from constants. Up to 10 steps of 180 characters each. Check the direction, dimensions and interpretation. Do not equate reconstruction under assumptions with a demonstrated error.`;

const constants = new Set(["0", "1", "2", "100", "1000", "1.96"]);
const unary = new Map([
  ["abs", Math.abs],
  ["sqrt", Math.sqrt],
  ["ln", Math.log],
  ["exp", Math.exp],
]);

function finite(n: number) {
  if (!Number.isFinite(n)) throw Error("Undefined arithmetic");
  return n;
}

function evaluate(
  formula: string,
  variables: Map<string, number>,
  used: Set<string>,
) {
  const tokens = formula.match(/[A-Za-z]+\d*|\d+(?:\.\d+)?|\S/g) ?? [];
  let pos = 0;
  let grounded = false;
  function expect(s: string) {
    if (tokens[pos++] !== s) throw Error("Incomplete expression");
  }
  function term(): number {
    const t = tokens[pos++];
    if (!t) throw Error("Missing term");
    if (t === "-") return -term();
    if (t === "(") {
      const n = sum();
      expect(")");
      return n;
    }
    if (t === "mean" || t === "count") {
      expect("(");
      const entries = new Set<string>();
      let total = 0;
      for (;;) {
        const id = tokens[pos++];
        if (!id || !/^x\d+$/.test(id) || entries.has(id))
          throw Error("Expected distinct input values");
        const v = variables.get(id);
        if (v === undefined) throw Error("Unknown input");
        entries.add(id);
        used.add(id);
        total = finite(total + v);
        if (tokens[pos] !== ",") break;
        pos++;
      }
      expect(")");
      if (entries.size < 2) throw Error("Expected two or more inputs");
      grounded = true;
      return t === "count" ? entries.size : total / entries.size;
    }
    const value = variables.get(t);
    if (value !== undefined) {
      used.add(t);
      grounded = true;
      return finite(value);
    }
    if (constants.has(t)) return Number(t);
    const fn = unary.get(t);
    if (!fn && t !== "min" && t !== "max") throw Error("Unknown term");
    expect("(");
    const a = sum();
    if (fn) {
      expect(")");
      return finite(fn(a));
    }
    expect(",");
    const b = sum();
    expect(")");
    return t === "min" ? Math.min(a, b) : Math.max(a, b);
  }
  function product(): number {
    let n = term();
    while (tokens[pos] === "*" || tokens[pos] === "/") {
      const op = tokens[pos++];
      const factor = term();
      n = finite(op === "*" ? n * factor : n / factor);
    }
    return n;
  }
  function sum(): number {
    let n = product();
    while (tokens[pos] === "+" || tokens[pos] === "-") {
      const op = tokens[pos++];
      const addition = product();
      n = finite(op === "+" ? n + addition : n - addition);
    }
    return n;
  }
  const value = sum();
  if (pos !== tokens.length || !grounded) throw Error("Incomplete derivation");
  return value;
}

const show = (value: number) => Number(value.toPrecision(7)).toString();
export function derive(values: number[], work?: Work) {
  if (
    !work ||
    values.length !== work.inputs.length ||
    !values.every(Number.isFinite)
  )
    return;
  const variables = new Map<string, number>();
  const used = new Set<string>();
  const inputs = values.map((value, i) => {
    const id = "x" + (i + 1);
    variables.set(id, value);
    return { id, label: work.inputs[i] ?? "", value: show(value) };
  });
  try {
    const steps = work.steps.map(({ label, formula }, i) => {
      const id = "s" + (i + 1);
      const n = evaluate(formula, variables, used);
      variables.set(id, n);
      return { id, label, formula, value: show(n) };
    });
    if (inputs.some(({ id }) => !used.has(id)) || !steps.length) return;
    return {
      inputs,
      steps,
      result: [
        inputs
          .map(({ id, label, value }) => id + " " + label + " = " + value)
          .join(" · "),
        ...steps.map(
          ({ id, label, formula, value }) =>
            id + " " + label + " · " + formula + " = " + value,
        ),
      ].join("\n"),
    };
  } catch {
    return;
  }
}
