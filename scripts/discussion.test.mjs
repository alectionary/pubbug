import { test } from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";

const {discussionTree, sourceHost} = require("../src/lib/domain/discussion.ts");

const rows = [
  {number: 2, score: 2, comment: {body:"Which measurement?"}},
  {number: 3, score: 5, comment: {body:"Another finding"}},
  {number: 4, comment: {replyTo:2, body:"See Table 3"}},
  {number: 5, anonymous:true, handle:"private", comment:{replyTo:4, body:"Methods", location:"Appendix", authorDeclared:true}},
  {number: 6, comment:{replyTo:2, body:"Source", evidenceUrl:"https://doi.org/10.1000/a"}},
  {number: 7, comment:{replyTo:99, body:"Detached"}}
];

test("recent activity includes deep replies, counts descendants and never drops detached notes",()=>{
  const tree = discussionTree(rows,"all","","Newest");
  assert.deepEqual(tree.roots.map(c=>c.number),[7,2,3]);
  assert.deepEqual(tree.children.get(2).map(c=>c.number),[4,6]);
  assert.equal(tree.descendants.get(2),3);
  assert.equal(discussionTree(rows,"all","","Top").roots[0].number,3);
  assert.equal(discussionTree(rows,"all","","Oldest").roots[0].number,2);
});
test("search and filters preserve the path to each result without matching private names",()=>{
  const tree = discussionTree(rows,"authors","appendix METHODS","Newest");
  assert.deepEqual([...tree.hits],[5]);
  assert.deepEqual(tree.roots.map(c=>c.number),[2]);
  assert.deepEqual(tree.children.get(2).map(c=>c.number),[4]);
  assert.equal(tree.children.get(4)[0].number,5);
  assert.equal(discussionTree(rows,"all","private","Newest").roots.length,0);
  assert.deepEqual([...discussionTree(rows,"sources","doi.org","Newest").hits],[6]);
  assert.equal(sourceHost("javascript:alert()"),"");
  assert.equal(sourceHost("https://name:password@doi.org/"),"");
});
