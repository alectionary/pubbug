import s from "./record.module.css";

function segments(text: string, parts: string[]) {
  let cursor = 0;
  return parts.map(part => {
    const offset = text.indexOf(part, cursor);
    cursor = offset + part.length;
    return { part, offset };
  });
}

function inline(text: string) {
  return segments(text, text.split(/(\b[a-f\d]{64}\b)/i))
    .map(({part, offset}, i) => (i % 2 ? <code key={offset}>{part}</code> : part));
}

export function RecordText({ text }: { text: string }) {
  const numbered = /(?:^|\s)\(1\)\s/.test(text) && /\s\(2\)\s/.test(text);
  const paragraphs = text.split(/\r?\n\s*\r?\n|(?<=[.!?])\s+(?=Scope: )/);
  const blocks = numbered
    ? paragraphs.flatMap((p) => p.split(/\s+(?=\(\d{1,2}\)\s+[A-Z])/))
    : paragraphs;
  return (
    <div className={s.text}>
      {segments(text, blocks).map(({part: block, offset}) => {
        const heading =
          numbered && block.match(/^(\(\d{1,2}\)\s+[^:\n]{2,78}:)\s+/);
        return heading ? (
          <div key={offset}>
            <h3>{heading[1]}</h3>
            <p>{inline(block.slice(heading[0].length))}</p>
          </div>
        ) : (
          <p key={offset}>{inline(block)}</p>
        );
      })}
    </div>
  );
}
