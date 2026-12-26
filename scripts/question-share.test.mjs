import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const { invitationText, readPassage } = require("../src/lib/domain/question-share.ts");
const note = {body:"A private question?", location:"Table 1", excerpt:"A quotation", doi:"10.1186/example"};
const source = "https://pubbug.org/library/PMC10236811.1#table-1-r2-c1";
const check = "https://pubbug.org/cases/PB-003#reply-check=" + "a".repeat(32) + ":17,2,19";

test("draft invitations keep words in the message and use clean public destinations", () => {
  for (const evidenceUrl of [source,check]) {
    const message = invitationText({...note,evidenceUrl}, "/paper/other?secret");
    assert.ok(message.includes(note.body) && message.includes(note.excerpt));
    assert.deepEqual(message.split("\n").filter(x=>x.startsWith("https:")), [evidenceUrl,"https://pubbug.org/paper/10.1186%2Fexample?via=invite#discussion"]);
  }
  assert.ok(invitationText(note,"/cases/PB-003").endsWith("/cases/PB-003?via=invite#discussion"));
  for (const evidenceUrl of ["https://example.org/?private","https://pubbug.org/library/private?token=private", check+"private"]) {
    assert.ok(!invitationText({...note,evidenceUrl},"/other").includes(evidenceUrl));
  }
});

test("a reply draft links to its parent until published, then links to its own record", () => {
  const reply = {...note,replyTo:15};
  assert.ok(invitationText(reply, "/cases/a").endsWith("/records/15?via=invite"));
  const posted = invitationText(reply, "/cases/a", 22);
  assert.ok(posted.endsWith("/records/22?via=invite"));
  assert.ok(!posted.includes(note.excerpt));
});

test("a library selection is short lived and belongs to a single paper", () => {
  const value = {...note,created:30000,source};
  const get = patch => readPassage(JSON.stringify({...value,...patch}),note.doi,40000);
  assert.deepEqual(get({doi:note.doi.toUpperCase()}),{body:"",source,excerpt:note.excerpt});
  for (const patch of [{doi:"10.1010/other"},{created:50000},{created:-400000},{source:"https://example.org"},{excerpt:"X".repeat(501)}]) {
    assert.equal(get(patch),undefined);
  }
  assert.equal(readPassage("broken",note.doi,40000),undefined);
});
