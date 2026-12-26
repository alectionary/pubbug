import assert from "node:assert/strict";
import test from "node:test";
import {
  followQuestion, markQuestionRead, parseQuestionWatches, questionActivity, questionInbox,
  questionWatchKey, readQuestionWatches, replyByline, replySummary, saveQuestionWatches, unfollowQuestion,
} from "../src/lib/domain/question-watch.ts";

function post(number, created, replyTo, extra = {}) {
  return {
    number, created, status: "published", handle: "reader",
    comment: { doi: "10.0000/foo", body: "Which table?", replyTo, ...extra },
  };
}

const root = post(1, 1);
const rows = followQuestion([], 1, 10);

test("only newly published descendants count, including moderated and self-declared replies", () => {
  const comments = [
    post(7, 17, 4, { authorDeclared: true }),
    post(6, 16, 1, { kind: "author-response" }),
    post(5, 15, 1, { doi: "10.0000/other" }),
    { ...post(4, 2, 1), publishedAt: 14 },
    post(3, 10, 1),
    post(2, 3, 1),
    root,
    post(8, 24, 1),
    post(9, 15, 999),
    post(10, 18, undefined, { kind: "author-response" }),
    { ...post(11, 19, 1), status: "pending" },
    { ...post(12, 19, 1), status: "declined" },
    post(13, 19, 11),
  ];
  const { updates } = questionActivity(rows, comments, 20);
  assert.deepEqual(updates.map(item => item.post.number), [7, 6, 4]);
  assert.equal(replySummary(updates), "1 new reply and 2 new author responses (self-declared)");
  assert.equal(questionActivity(rows, comments.filter(item => item.number !== 1), 20).updates.length, 0);
  assert.equal(questionActivity([], comments, 20).updates.length, 0);
});

test("marking a displayed batch read preserves unseen replies from the same publication time", () => {
  const batch = [root, post(2, 12, 1)];
  const first = questionActivity(rows, batch, 20);
  assert.ok(first.updates[0].unread);
  assert.ok(questionActivity(rows, batch, 20).updates[0].unread);
  const next = markQuestionRead(rows, first.updates);
  const { updates } = questionActivity(next, [...batch, post(3, 12, 1)], 20);
  assert.deepEqual(updates.filter(item => item.unread).map(item => item.post.number), [3]);
  assert.deepEqual(next, [{ number: 1, since: 10, read: [2] }]);
});

test("overlapping follows count a reply once and preserve read status when unfollowing", () => {
  const both = followQuestion(rows, 2, 11);
  const comments = [root, post(2, 5, 1), post(3, 12, 2)];
  const { updates } = questionActivity(both, comments, 20);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].question, 2);
  const next = unfollowQuestion(markQuestionRead(both, updates), 2, 11);
  assert.equal(questionActivity(next, comments, 20).updates[0].unread, false);
  assert.deepEqual(unfollowQuestion(next, 1, 9), next);
  assert.deepEqual(unfollowQuestion(next, 1, 10), []);
});

test("only record numbers, follow times and read IDs survive local parsing", () => {
  const raw = JSON.stringify([{ ...rows[0], url: "private", handle: "unpublished" }]);
  assert.deepEqual(parseQuestionWatches(raw), rows);
  assert.deepEqual(parseQuestionWatches(null), []);
  assert.throws(() => parseQuestionWatches("bad"));
  assert.throws(() => parseQuestionWatches('[{"number":-1,"since":3,"read":[]}]'));
  assert.throws(() => parseQuestionWatches('[{"number":1,"since":3,"read":["x"]}]'));
  assert.equal(followQuestion(rows, 1, 12), rows);
});

test("the inbox gives a watched record one key across paper and reference alerts, even after reading", () => {
  const comments = [root, post(2, 12, 1), post(3, 13, 1, { kind: "author-response" })];
  const { updates } = questionActivity(rows, comments, 20);
  const inbox = questionInbox(updates);
  assert.deepEqual(inbox.keys, new Set(["u:2", "u:3"]));
  assert.equal(inbox.summary, "1 new reply and 1 new author response (self-declared)");
  const marked = markQuestionRead(rows, updates);
  const readInbox = questionInbox(questionActivity(marked, comments, 20).updates);
  assert.deepEqual(readInbox.keys, inbox.keys);
  assert.equal(readInbox.summary, "");
});

test("no cross-case, cross-revision or cyclic replies can trigger a question alert", () => {
  const comments = [
    post(1, 1, undefined, { caseId: "A", claimRevisionHash: "v1" }),
    post(2, 12, 1, { caseId: "B" }),
    post(3, 13, 1, { caseId: "A", claimRevisionHash: "v2" }),
    post(4, 14, 2),
    post(5, 15, 5),
  ];
  assert.deepEqual(questionActivity(rows, comments, 20).updates, []);
});

test("failed browser storage leaves follow state intact and publishes no success event", t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const browser = new EventTarget();
  let events = 0;
  browser.addEventListener(questionWatchKey, () => { events++; });
  const storage = new Map();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key),
    },
  });
  globalThis.window = browser;
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else delete globalThis.localStorage;
    delete globalThis.window;
  });
  assert.equal(saveQuestionWatches(current => followQuestion(current, 1, 10)), true);
  assert.deepEqual(readQuestionWatches(), rows);
  assert.equal(events, 1);
  t.mock.method(globalThis.localStorage, "setItem", () => { throw new Error("quota"); });
  assert.equal(saveQuestionWatches(current => followQuestion(current, 2, 20)), false);
  assert.deepEqual(readQuestionWatches(), rows);
  assert.equal(events, 1);
  assert.equal(saveQuestionWatches(current => unfollowQuestion(current, 1, 10)), true);
  assert.equal(storage.size, 0);
  assert.equal(events, 2);
  storage.set(questionWatchKey, "{");
  assert.equal(readQuestionWatches(), null);
  assert.equal(saveQuestionWatches(() => []), false);
  assert.equal(storage.get(questionWatchKey), "{");
});

test("bylines respect anonymity and never guess authorship or tool identity", () => {
  assert.equal(replyByline({ ...root, anonymous: true, handle: "hidden" }), "Anonymous");
  assert.equal(replyByline({ ...root, handle: "" }), "Anonymous");
  assert.equal(replyByline({ ...root, agentMeta: { ownerHandle: "private" } }), "@reader · Agent account");
  assert.equal(replyByline(post(2, 12, 1, { agent: "tool" })), "@reader · Tool disclosed");
});
