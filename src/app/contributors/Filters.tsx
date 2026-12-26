import { roleLabels, type contributionFilters } from "@/lib/domain/contributor-record";
import s from "./contributors.module.css";

export function Filters({ path, options }: {
  path: string;
  options: ReturnType<typeof contributionFilters>;
}) {
  const { topics, available, topic, role, suffix } = options;
  return (
    <form className={s.filters} action={path} method="get">
      <label>Topic
        <select name="topic" defaultValue={topic}>
          <option value="">All topics</option>
          {topics.map(name => <option key={name}>{name}</option>)}
        </select>
      </label>
      <label>Contribution
        <select name="role" defaultValue={role}>
          <option value="">All contributions</option>
          {available.map(name => <option key={name} value={name}>{roleLabels[name]}</option>)}
        </select>
      </label>
      <button type="submit">Show results</button>
      {suffix && <a className="run" href={path}>Reset</a>}
    </form>
  );
}
