import { DatabaseSync } from "node:sqlite";

const [receipt, action] = process.argv.slice(2);
const db = new DatabaseSync(process.env.PUBBUG_DB || "community.sqlite", {
  readOnly: action !== "reviewed",
});
const since = Date.now() - 30 * 86400000;
if (!receipt) {
  const rows = db
    .prepare(
      "SELECT receipt, datetime(created/1000,'unixepoch') as utc, case_id FROM private_replies WHERE created>? AND reviewed IS NULL ORDER BY created",
    )
    .all(since);
  console.table(rows);
} else {
  if (!/^[a-f0-9]{24}$/.test(receipt)) throw Error("Invalid receipt.");
  if (action === "reviewed") {
    const result = db
      .prepare(
        "UPDATE private_replies SET reviewed=? WHERE receipt=? AND created>?",
      )
      .run(Date.now(), receipt, since);
    if (!result.changes) throw Error("Reply not found.");
    console.log("Marked reviewed.");
  } else {
    const row = db
      .prepare("SELECT * FROM private_replies WHERE receipt=? AND created>?")
      .get(receipt, since);
    if (!row) throw Error("Reply not found.");
    console.log(
      JSON.stringify(row, null, 2).replace(
        /[\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,
        "",
      ),
    );
  }
}
db.close();
