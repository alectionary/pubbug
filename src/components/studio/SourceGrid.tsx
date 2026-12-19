import type {SourceTable} from "@/lib/studio-tables";
import styles from "./SourceGrid.module.css";

function observeOverflow(target: HTMLDivElement | null) {
  if (!target) return;
  const observer = new ResizeObserver(()=>{
    if (target.scrollWidth > target.clientWidth) target.tabIndex = 0;
    else target.removeAttribute("tabindex");
  });
  observer.observe(target);
  if (target.firstElementChild) observer.observe(target.firstElementChild);
  return () => observer.disconnect();
}

export function SourceGrid({table, compact = false}: {table:SourceTable; compact?:boolean}) {
  const {labels,rows,active,unit} = table;
  const columns = labels.map((label,i)=>({name:label || "Column " + (i+1), id:label + "/" + i}));
  const row = rows[active];
  if (!row) return null;
  const location = (unit === "row" ? "Spreadsheet row " : "Source line ") + row.line;
  if (compact) return (
    <dl className={styles.values} aria-label={location} aria-live="polite">
      {columns.map(({name,id},i)=><div key={id}>
        <dt>{!i && row.above ? "Group above" : name}</dt><dd>{row.cells[i] || (!i && row.above) || "—"}</dd>
      </div>)}
    </dl>
  );
  const first = Math.max(0,Math.min(active-2,rows.length-5));
  const slice = rows.slice(first,first+5);
  return (
    <div className={styles.source}>
      <div className={styles.wrap} role="region" aria-label="Source values" ref={observeOverflow}>
        <table aria-label={location + " and nearby values"}>
          <thead><tr>
            <th scope="col">{unit === "row" ? "Row" : "Line"}</th>
            {columns.map(({name,id})=><th scope="col" key={id}>{name}</th>)}
          </tr></thead>
          <tbody>{slice.map(item=><tr key={item.line} aria-current={row === item}>
            <th scope="row">{item.line}</th>
            {columns.map(({id},i)=><td key={id}>{item.cells[i] || "—"}</td>)}
          </tr>)}</tbody>
        </table>
      </div>
      <p>{location} · {rows.length === slice.length ? "All rows shown" : "Showing " + slice.length + " of " + rows.length + " rows"}</p>
    </div>
  );
}
