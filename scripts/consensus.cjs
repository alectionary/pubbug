const assert = require("node:assert/strict");
const url = process.env.PUBBUG_STORE_URL;
async function request(data, status = 200) {
  assert.equal(url, "http://127.0.0.1:3978");
  const r = await fetch(url, {
    method: "POST",
    headers: { authorization: "Bearer " + process.env.PUBBUG_STORE_KEY },
    body: JSON.stringify(data),
  });
  const answer = await r.json();
  assert.equal(r.status, status, JSON.stringify(answer.error));
  return answer;
}
async function member(handle) {
  const ip = handle + "-network";
  const { token } = await request({
    op: "register",
    handle,
    password: "isolated-examples-only",
    ip,
  });
  return (op, data = {}, status = 200) =>
    request({ op, token, ip, as: handle, ...data }, status);
}
const makeVote = (number, reason = "supported") => ({
  number,
  reason,
  independent: true, basis:"Checked source table and denominator.",
});
async function setup() {
  const [a, b, c, d, author] = await Promise.all(
    ["alice", "betty", "chris", "delta", "example"].map(member),
  );
  const vote = makeVote;
  const submit = async (finding) =>
    (
      await author("submit", {
        consent: true,
        body: {
          finding,
          action: "Verify",
          independentCalculation: "Example calculation",
          evidence: "Example evidence",
          agent: "",
        },
      })
    ).number;
  const id = await submit("PB-002");
  assert.equal((await request({ op: "public" })).entries.length, 1);
  assert.equal((await request({ op: "public" })).entries[0].reviewLabel, "Open · Unverified");
  await a("decide", vote(id), 403);
  for (const voter of [a, b, c, d, author]) {
    assert.deepEqual(await voter("desk"),{termsRequired:true});
    await voter("qualify",{confidentiality:true,scope:false},400);
    await voter("qualify",{confidentiality:true,scope:true});
  }
  await author("decide", vote(id), 409);
  await a("decide",{...vote(id),basis:"  "},400);
  await a("decide", { ...vote(id), ip: "example-network" }, 409);
  const desk = await a("desk");
  assert.equal(desk.work[0].handle, undefined);
  assert.equal(desk.work[0].votes, undefined);
  assert.deepEqual(await a("decide", vote(id)), { status: "published", reviewState: "open" });
  await a("decide", vote(id), 409);
  await b("decide", { ...vote(id), ip: "alice-network" }, 409);
  await b("decide", vote(id, "math"));
  assert.ok((await author("me")).entries[0].split);
  assert.deepEqual(await c("decide", vote(id, "math")), { status: "published", reviewState: "open" });
  assert.deepEqual(await d("decide", vote(id, "source")), { status: "declined", reviewState: "declined" });
  assert.equal((await request({ op: "public" })).entries.length, 0);
  const withdrawnId = await submit("PB-003");
  assert.equal((await author("withdraw", { number: withdrawnId })).withdrawn, withdrawnId);
  await a("decide", vote(withdrawnId), 409);
  const target = await submit("PB-001");
  return {
    target,
    finish: async () =>
      assert.equal(
        (await a("decide", vote(target, "source"))).status,
        "declined",
      ),
    publish: async (number) => {
      assert.equal(
        (await request({ op: "public" })).entries.some(
          (e) => e.number === number,
        ),
        true,
      );
      assert.deepEqual(await a("decide", vote(number)), { status: "published", reviewState: "open" });
      assert.deepEqual(await b("decide", vote(number)), { status: "published", reviewState: "verified" });
      await c("decide", vote(number), 409);
    },
  };
}
module.exports = setup;
