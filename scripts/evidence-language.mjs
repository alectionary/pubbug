import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const allegation = /\b(?:expos(?:e|es|ing) (?:a |an )?synthetic artifact|keyboard digit runs|(?:constant-factor|template) clones?|fraud(?:ulent(?:ly)?)?|misconduct|falsif(?:y|ied|ying|ication)|fabricat(?:e[ds]?|ing|ion)|fak(?:e[ds]?|ing)|forg(?:ed|ery)|cheat(?:s|ed|ing)?|deceiv\w*|decepti\w*|doctored|plagiari\w*|paper mills?|cover[- ]?up(?! the lungs\b)|cover(?:ed|ing)? (?:it|this|the \w+) up|cooked (?:the |their )?(?:books|numbers|data|results)|made (?:it all |it )?up (?:the |their )?(?:numbers|data|results|patients)|(?:data|results|patients|numbers) (?:were |are )?made up|guilty of|rigged|tampered with|caught (?:them|the (?:team|lab|authors?)|red.handed)|smoking gun|(?:authors?|researchers?|team|they|lab) (?:lied|hid|concealed|stole|invented|manipulated|copied|buried)|(?:deliberately|knowingly|intentionally) (?:changed|altered|omitted|misled|hid|buried|concealed|inflated|copied|deleted)|manipulated (?:the )?(?:data|results|images)|(?:hid(?:e[sn]?|ing)?|conceal\w*) (?:a |an |the |severe |catastrophic |statistically |significant )*(?:imbalance|harm|deaths?|adverse|baseline)|(?:real |the )?(?:harm|deaths?|adverse events?|baseline imbalance) (?:was |were |is |are )?(?:hidden|concealed|buried)|(?:made|making) (?:the |their )?(?:data|results|patients|numbers) up|(?:invented|manufactured|bogus|fictitious) (?:the |their )?(?:patients?|results?|measurements?|data|numbers)|(?:three|3) mice became (?:ten|10)|typed (?:0|1)\.\d{4,}|(?:sculpted|perfect) clones?|(?:researchers?|they|authors?|team|lab|scientists?) (?:intentionally |deliberately |knowingly )?(?:misled|covered up|fudged|massaged|silenced|harassed|made up|cherry.picked)|(?:harassment|intimidation) by (?:the )?(?:authors?|lab|researchers?)|(?:email|call|tag) (?:their|the authors?['’]?) (?:boss|employer|university)|(?:skipped counting|keyboard (?:runs?|digits?|patterns?|walks?))|genuine (?:early runs?|cohorts?|replicates?|lab repeats?)|(?:plots? hide|printed plots? hide|hide) copied|(?:spliced|sculpted|doctored) (?:together|by hand|data|curves?|scans?)|(?:fake|faked) math\.random|(?:they|the authors?|the lab) (?:recycled|reused without disclosure|silenced|bullied|intimidated)|keyboard mash\w*|typed (?:straight |directly )?(?:off|on|by hand)|hand[- ](?:typed|poked|edited)|(?:cloned|sculpted|copied|genuine) (?:detector |instrument |baseline |lab |random )?(?:noise|readings|measurements|data|output|curves|columns|spectra)|(?:test|study|paper|trial) (?:copied|copies|cloned|hides|conceals)|(?:name and shame|go after|hound|harass|pile on|flood|spam|dogpile|report) (?:the |these |their )?(?:authors?|lab|researchers?|inbox|employer|them)|why (?:won't|won’t|wouldn't) (?:they|the authors) (?:answer|respond)|silence (?:speaks volumes|proves|confirms)|what (?:are|were) (?:they|the authors) hiding)\b/giu;
const limitation = /\b(?:(?:does not|do not|cannot|can't|can’t|did not|never) (?:by itself )?(?:show|establish|infer|demonstrate|prove|imply|allege|attribute)|no (?:reason to infer|claim of(?: priority or)?|evidence of|finding of)|withdraw (?:our |the )?(?:allegation|claim|inference|implication) (?:of|about)) (?:any |deliberate |research |scientific )*$/iu;
const normalize = text => text.normalize("NFKC").replace(/[\u200b-\u200d\ufeff]/gu, "").replace(/https?:\/\/\S+/gu, " ").replace(/\s+/gu, " ").trim();

export function concern(value, attributed = []) {
  if (typeof value !== "string") return null;
  const text = normalize(value);
  for (const statement of attributed) {
    if (statement && text === normalize(statement)) return null;
  }
  for (const match of text.matchAll(allegation)) {
    const before = text.slice(0, match.index);
    const after = text.slice(match.index + match[0].length);
    if (/^fake$/iu.test(match[0]) && /^ (?:dataset|example|inputs?|arrays?|data for testing)\b/iu.test(after)) continue;
    if (limitation.test(before) && /^(?:[.,!?;:]|$| (?:or intent|or a calculation error|by|in|from|on|for|and no)\b)/iu.test(after)) continue;
    if (/^fabricat/iu.test(match[0]) && (/\b(?:device|chip|semiconductor|electrode|wafer) $/iu.test(before) || /^ (?:a |the )?(?:device|chip|electrode|wafer|film|membrane)s?\b/iu.test(after))) continue;
    if (/^fraud$/iu.test(match[0]) && /^ (?:detection|prevention|screening)\b/iu.test(after)) continue;
    return match[0];
  }
  return null;
}

export function checkLanguage(fields, path, attributed = []) {
  if (fields && typeof fields === "object") {
    for (const [key, value] of Object.entries(fields)) checkLanguage(value, path + "." + key, attributed);
    return;
  }
  const phrase = concern(fields, attributed);
  if (phrase) throw Error(path + " unsupported allegation near " + phrase + ". Describe the observation or link a verified finding.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    checkLanguage(JSON.parse(readFileSync(0, "utf8")), "copy");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
