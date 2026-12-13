import { validate, type Draft } from "./proof";
export type Credit = {
  id: string;
  handle: string;
  role: "report" | "verify" | "correct";
  issue: number;
};
export function leaderboard(rows: Credit[]) {
  const points = { report: 10, verify: 4, correct: 8 };
  const seen = new Set<string>();
  const scores = new Map<
    string,
    { handle: string; points: number; work: Credit[] }
  >();
  for (const r of [...rows].sort((a, b) => points[b.role] - points[a.role])) {
    if (
      r.role === "verify" &&
      rows.some(
        (x) =>
          x.id === r.id &&
          x.role === "report" &&
          x.handle.toLowerCase() === r.handle.toLowerCase(),
      )
    )
      continue;
    const handle = r.handle.toLowerCase(),
      key = handle + "/" + r.id;
    if (
      seen.has(key) ||
      !Object.hasOwn(points, r.role) ||
      !/^[-a-z0-9]{1,39}$/.test(handle) ||
      !Number.isSafeInteger(r.issue) ||
      r.issue < 1
    )
      continue;
    seen.add(key);
    const user = scores.get(handle) ?? {
      handle,
      points: 0,
      work: [] as Credit[],
    };
    user.points += points[r.role];
    user.work.push(r);
    scores.set(handle, user);
  }
  return [...scores.values()].sort(
    (a, b) => b.points - a.points || a.handle.localeCompare(b.handle),
  );
}
export type Ticket = {
  number: number;
  user: { login: string };
  body: string;
  comments: number;
  pull_request?: unknown;
};
export function proposals(tickets: Ticket[]) {
  return tickets.flatMap((t) => {
    try {
      if (t.pull_request || !t.body || t.body.length > 8000) return [];
      const obj = JSON.parse(
        t.body
          .trim()
          .replace(/^~~~json\s*/, "")
          .replace(/\s*~~~$/, ""),
      );
      const { doi, location, excerpt, assumption, agent, proof } = obj as Draft;
      const { inputs, operator, reported, method } = proof;
      const draft = {
        doi,
        location,
        excerpt,
        assumption,
        agent,
        proof: { inputs, operator, reported, method },
      };
      const run = validate(draft);
      return [
        {
          number: t.number,
          handle: t.user.login,
          comments: t.comments,
          draft,
          run,
        },
      ];
    } catch {
      return [];
    }
  });
}
export function reviews(tickets: Ticket[]) {
  return tickets.flatMap((t) => {
    if (t.pull_request || !t.body || t.body.length > 8000) return [];
    try {
      const { finding, action, independentCalculation, evidence } = JSON.parse(
        t.body
          .trim()
          .replace(/^~~~json\s*/, "")
          .replace(/\s*~~~$/, ""),
      );
      if (
        typeof finding !== "string" ||
        !/^PB-\d+$/.test(finding) ||
        !["Verify", "Challenge"].includes(action) ||
        [independentCalculation, evidence].some(
          (f) => typeof f !== "string" || f.trim().length < 8 || f.length > 500,
        )
      )
        return [];
      return [{ number: t.number, handle: t.user.login, finding, action }];
    } catch {
      return [];
    }
  });
}
