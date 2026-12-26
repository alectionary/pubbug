import { calculate } from "../proof";
import type { ReplyCheckSpec } from "./reply-check";

export const replyFragment = "#reply-check=";

export function isReplyCheckUrl(url?: string) {
  if (!url || url.length > 300) return false;
  const payload = /^https:\/\/pubbug\.org\/cases\/[a-zA-Z0-9_-]+#reply-check=[a-f0-9]{32}:(shape|size|[-.0-9e,]+)$/.exec(url)?.[1];
  if (!payload) return false;
  if (payload === "shape" || payload === "size") return true;
  const inputs = payload.split(",");
  return inputs.length <= 6 && inputs.every(n => String(Number(n)) === n && Math.abs(Number(n)) <= 1e12);
}

export function initialInputs(spec: ReplyCheckSpec) {
  return spec.kind === "images" ? ["shape"] : spec.proof.inputs.map(String);
}

function withUnit(result: string, unit: string) {
  return unit && !result.endsWith(unit) && /\d$/.test(result)
    ? result + (unit === "%" ? "" : " ") + unit
    : result;
}

function readNumber(raw: string) {
  if (raw.length > 32 || !/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/i.test(raw)) {
    throw new Error("Enter a number in every field.");
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || (value === 0 && /[1-9]/.test(raw.split(/e/i)[0] ?? ""))) {
    throw new Error("Use a number within the calculator’s range.");
  }
  return value;
}

function checkLink(spec: ReplyCheckSpec, values: string[]) {
  const url = "https://pubbug.org" + spec.path + replyFragment + spec.token + ":" + values.join(",");
  if (!isReplyCheckUrl(url)) throw new Error("These inputs cannot be shared. Try fewer decimal places.");
  return url;
}

export function runReplyCheck(spec: ReplyCheckSpec, values: string[]) {
  if (spec.kind === "images") {
    const rule = values[0];
    if (values.length !== 1 || (rule !== "shape" && rule !== "size")) throw new Error("Choose a rule.");
    const select = (w: number, h: number) => rule === "shape" ? w !== h : w !== 1024 || h !== 1024;
    const dots = spec.covid.map(([w, h]) => select(w, h));
    const selected = dots.filter(Boolean).length;
    const otherHits = spec.others.reduce((sum, [w, h, count]) => sum + (select(w, h) ? count : 0), 0);
    const total = spec.others.reduce((sum, row) => sum + row[2], 0);
    const selectedText = selected + " of " + dots.length;
    const otherText = otherHits + " of " + total.toLocaleString("en-US") + " other files";
    const action = rule === "shape" ? "Selecting non-square images" : "Excluding only 1,024 × 1,024 images";
    const body = action + " picks out " + selectedText + " COVID-labelled files and " + otherText +
      " in this archive. The labels were already known. The training code resizes images, so this cannot tell us what the model learned.";
    return {
      kind: spec.kind, dots, selectedText, otherText,
      attachment: { body, location: spec.location, evidenceUrl: checkLink(spec, values) },
    };
  }
  const { proof, labels, unit } = spec;
  const inputs = values.map(readNumber);
  const result = calculate({ ...proof, inputs });
  const changed = inputs.some((n, i) => n !== proof.inputs[i]);
  const reported = (proof.operator === "=" ? "" : proof.operator + " ") + withUnit(proof.reported, unit);
  const computed = withUnit(result.result, unit);
  const original = withUnit(spec.original, unit);
  const inputsText = inputs.map((n, i) => labels[i] + " = " + n).join(", ");
  const body = spec.title + " · " + (changed ? "alternative inputs" : "case inputs") +
    " (" + inputsText + "). Reported " + reported + ". " +
    (changed ? "Case calculation " + original + ". Alternative calculation " : "Case calculation ") +
    computed + "." + (result.inconclusive && computed !== "Inconclusive" ? " This comparison is inconclusive." : "");
  return {
    kind: spec.kind, changed, reported, original, computed, formula: result.formula,
    attachment: { body, location: spec.location, evidenceUrl: checkLink(spec, inputs.map(String)) },
  };
}

export function readSharedInputs(spec: ReplyCheckSpec, url: string) {
  const prefix = "https://pubbug.org" + spec.path + replyFragment + spec.token + ":";
  if (!isReplyCheckUrl(url) || !url.startsWith(prefix)) return null;
  const values = url.slice(prefix.length).split(",");
  try {
    return runReplyCheck(spec, values).attachment.evidenceUrl === url ? values : null;
  } catch {
    return null;
  }
}
