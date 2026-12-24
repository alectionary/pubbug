import {DatabaseSync} from "node:sqlite";

const db = new DatabaseSync(process.env.PUBBUG_DB || "community.sqlite",{open:true});
db.exec("PRAGMA busy_timeout=5000");
const [key,reason] = process.argv.slice(2);
if (key || reason) {
  if (!/^\d+$/.test(key) || !reason || reason.trim().length<15) throw Error("Supply a change number and a review note with supporting evidence.");
  db.exec("BEGIN IMMEDIATE");
  const row = db.prepare("UPDATE monitor_changes SET reviewed=?,evidence=? WHERE seq=? AND reviewed IS NULL RETURNING doi").get(Date.now(),reason,Number(key));
  if (!row) throw Error("This change is no longer pending.");
  db.prepare("UPDATE monitor_metadata SET pending=EXISTS(SELECT 1 FROM monitor_changes WHERE doi=? AND reviewed IS NULL) WHERE doi=?").run(row.doi,row.doi);
  db.exec("COMMIT");
}
for (const row of db.prepare("SELECT seq,doi,stamp,deposited,notices FROM monitor_changes WHERE reviewed IS NULL ORDER BY stamp").all())
  console.log(JSON.stringify({...row,notices:JSON.parse(row.notices)}));
db.close();
