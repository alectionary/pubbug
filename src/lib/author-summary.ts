const isNumber = (s: string) =>
  /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s) &&
  Number.isFinite(+s);
export function parseRows(input: string, delimiter: string) {
  const rows: string[][] = [];
  let row: string[] = [],
    field = "",
    quoted = false,
    closed = false;
  const text = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  for (let i = 0; i <= text.length; i++) {
    const char = text[i] ?? "\n";
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (char === delimiter || char === "\n") {
      row.push(field.trim());
      field = "";
      closed = false;
      if (char === "\n") {
        if (row.length > 1 || row[0]) rows.push(row);
        row = [];
      }
    } else if (char === '"' && !field && !closed) quoted = true;
    else if (closed || char === '"')
      throw Error("Check the delimiter and quoting in the file.");
    else field += char;
  }
  const columns = rows.shift();
  if (
    quoted ||
    !columns ||
    !rows.length ||
    columns.some((c) => !c) ||
    new Set(columns).size !== columns.length ||
    rows.some((r) => r.length !== columns.length)
  )
    throw Error(
      "Use a header row with distinct column names and the same number of fields on every row.",
    );
  return { columns, rows };
}
export function summarize(
  data: ReturnType<typeof parseRows>,
  column: number,
  cutoff: string,
  group: number,
) {
  const threshold = cutoff.trim();
  if (!data.columns[column] || !isNumber(threshold) || column === group)
    return "";
  const groups = new Map<string, number[]>();
  let excluded = 0;
  for (const row of data.rows) {
    const value = row[column],
      name = group < 0 ? "All rows" : row[group];
    if (!value || !name || !isNumber(value)) {
      excluded++;
      continue;
    }
    if (!groups.has(name)) groups.set(name, []);
    if (groups.size > 8) return "";
    groups.get(name)?.push(+value);
  }
  if (!groups.size) return "";
  return [
    "Author-selected summary · " +
      data.columns[column] +
      (group < 0 ? "" : " by " + data.columns[group]),
    data.rows.length +
      " rows · " +
      excluded +
      " excluded for missing groups or missing/non-numeric scores. Unweighted, one observation per row.",
    ...Array.from(groups, ([name, series]) => {
      const n = series.length;
      let mean = 0,
        m2 = 0,
        equal = 0,
        above = 0;
      series.forEach((value, i) => {
        const delta = value - mean;
        mean += delta / (i + 1);
        m2 += delta * (value - mean);
        if (value === +threshold) equal++;
        if (value > +threshold) above++;
      });
      const pct = (count: number) =>
        count + "/" + n + " (" + ((100 * count) / n).toFixed(2) + "%)";
      return [
        name +
          " · n = " +
          n +
          " · mean " +
          Number(mean.toPrecision(6)) +
          (n > 1
            ? " · sample SD " + Number(Math.sqrt(m2 / (n - 1)).toPrecision(6))
            : ""),
        "Above " + threshold + " · " + pct(above),
        "Below " + threshold + " · " + (n - above - equal),
        "Exactly " + threshold + " · " + equal,
        "At least " + threshold + " · " + pct(above + equal),
      ].join("\n");
    }),
  ].join("\n");
}
