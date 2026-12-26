export const guideline = "https://www.heart.org/-/media/Files/Professional/Quality-Improvement/Get-With-the-Guidelines/Get-With-The-Guidelines-AFIB/AFib-Month/joglaretal20232023areportofaccahaaccphrsguidelineforthediagnosisandmanagementofatrialfibrillation.pdf#page=47";

export const trial = "https://www.stroke-manual.com/wp-content/uploads/2022/02/ROCKET-AF.pdf#page=8";

export function RocketComparison() {
  return (
    <figure className="rocket">
      <table>
        <caption>Bleeding inside the skull</caption>
        <thead>
          <tr><th scope="col">Source</th><th scope="col">Rivaroxaban</th><th scope="col">Warfarin</th></tr>
        </thead>
        <tbody>
          <tr><th scope="row">Guideline <small>Labelled per year</small></th><td>0.80%</td><td>1.20%</td></tr>
          <tr><th scope="row">Trial <small>Whole study</small></th><td>0.8%</td><td>1.2%</td></tr>
          <tr><th scope="row">Trial <small>Per 100 patient-years</small></th><td>0.5</td><td>0.7</td></tr>
        </tbody>
      </table>
      <figcaption>
        <a href={guideline} target="_blank" rel="noreferrer">Guideline, Table 16 ↗</a>
        <a href={trial} target="_blank" rel="noreferrer">ROCKET AF, Table 3 ↗</a>
      </figcaption>
    </figure>
  );
}
