import { rocketTables } from "@/lib/domain/reading-sources";

export function RocketComparison() {
  return (
    <figure className="rocket">
      <table>
        <caption>Bleeding inside the skull</caption>
        <thead>
          <tr>
            <th scope="col">Source</th>
            <th scope="col">Rivaroxaban</th>
            <th scope="col">Warfarin</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">
              Guideline <small>Labelled per year</small>
            </th>
            <td>0.80%</td>
            <td>1.20%</td>
          </tr>
          <tr>
            <th scope="row">
              Trial <small>Whole study</small>
            </th>
            <td>0.8%</td>
            <td>1.2%</td>
          </tr>
          <tr>
            <th scope="row">
              Trial <small>Per 100 patient-years</small>
            </th>
            <td>0.5</td>
            <td>0.7</td>
          </tr>
        </tbody>
      </table>
      <figcaption>
        <p>
          As yearly rates, the guideline shows a <strong>0.4</strong> bleed gap per 100 patient-years. The
          trial shows <strong>0.2</strong>. Both favor rivaroxaban.
        </p>
        <div className="source-links">
          {rocketTables.map(({ href, label }) => (
            <a key={href} href={href} target="_blank" rel="noreferrer">
              {label} ↗
            </a>
          ))}
        </div>
      </figcaption>
    </figure>
  );
}
