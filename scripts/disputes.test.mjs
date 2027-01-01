import test from "node:test"
import assert from "node:assert/strict"
import { require } from "./load-engine.mjs"
const { STATIC_CASES, unifiedCases } = require("../src/lib/ledger.ts")
const { discussion, impactTarget } = require("../src/lib/domain/disputes.ts")
const { overall } = require("../src/lib/positions.ts")
const { caseParticipation } = require("../src/lib/review-scope.ts")
const c = STATIC_CASES.find(x => x.caseId === "BSN-P-9360AE52")
const target = impactTarget(c)
const positions = {observation:"Verify",impact:"Challenge",target}
const comment = {doi:c.doi,caseId:c.caseId,claimRevisionHash:c.claimRevisionHash,positions,outcome:overall(positions)}
const row = {number:101,status:"published",anonymous:true,handle:"hidden",comment}
const data = {reviews:[],comments:[row],queue:[]}
const project = (record=c, d=data, log=[]) => discussion(record,caseParticipation(record,d),log)

test("one check can reproduce the observation and contest impact",()=>{
  assert.match(target,/Three second-survey depression rows.*dropped minus signs/)
  assert.equal(project().label,"Impact disputed")
  assert.equal(project().reports.length,1)
  assert.equal(project().questions.length,1)
  assert.doesNotMatch(JSON.stringify(project()),/hidden/)
  const found = unifiedCases(data).find(x=>x.caseId===c.caseId)
  assert.equal(found.challenges,1)
  assert.equal(found.reproductions,0)
  assert.equal(overall({...positions,impact:"Unsure"}),"Verify")
})
test("previous wording, previous revisions and replies cannot contest the current interpretation",()=>{
  const changed=project({...c,impact:{...c.impact,impactNote:"Changed"}})
  assert.equal(changed.questions.length,0)
  assert.equal(changed.reports[0].previous,true)
  assert.equal(project({...c,claimRevisionHash:"different"}).reports.length,0)
  for(const extra of [{replyTo:1},{authorDeclared:true},{caseId:"other"}])
    assert.equal(project(c,{...data,comments:[{...row,comment:{...comment,...extra}}]}).reports.length,0)
  assert.equal(project(c,{...data,comments:[{...row,comment:{...comment,positions:undefined}}]}).label,"Challenge recorded")
})
test("an editorial decision closes only the addressed question and new challenges reopen it",()=>{
  const log=[{caseId:c.caseId,revision:c.claimRevisionHash,subject:"impact",target,records:[101],editor:"editor",reason:"Checked output",sources:["/records/101"],disposition:"retained",date:"2026-12-18"}]
  assert.equal(project(c,data,log).questions[0].open,false)
  const reopened=project(c,{...data,comments:[row,{...row,number:102}]},log)
  assert.equal(reopened.questions[0].open,true)
  assert.deepEqual(reopened.questions[0].log,log)
})
