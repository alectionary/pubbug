export const guideline = "https://www.heart.org/-/media/Files/Professional/Quality-Improvement/Get-With-the-Guidelines/Get-With-The-Guidelines-AFIB/AFib-Month/joglaretal20232023areportofaccahaaccphrsguidelineforthediagnosisandmanagementofatrialfibrillation.pdf#page=47";

export function RocketComparison() {
  return (
    <section id="review" className="rocket" aria-labelledby="rocket-title">
      <h2 id="rocket-title">Bleeding inside the skull</h2>
      <p>Table 16 calls these annual rates. The figures match the percentage of patients who had a bleed over the entire ROCKET AF trial.</p>
      <table>
        <thead>
          <tr><th scope="col">Measure</th><th scope="col">Rivaroxaban</th><th scope="col">Warfarin</th></tr>
        </thead>
        <tbody>
          <tr><th scope="row">Guideline <small>Labelled per year</small></th><td>0.80%</td><td>1.20%</td></tr>
          <tr><th scope="row">Trial <small>Over the full study</small></th><td>0.8%</td><td>1.2%</td></tr>
          <tr><th scope="row">Trial <small>Per 100 patient-years</small></th><td>0.5</td><td>0.7</td></tr>
        </tbody>
      </table>
      <div className="actions">
        <a href={guideline} target="_blank" rel="noreferrer">Guideline, Table 16 ↗</a>
        <a href="https://www.stroke-manual.com/wp-content/uploads/2022/02/ROCKET-AF.pdf#page=8" target="_blank" rel="noreferrer">ROCKET AF, Table 3 ↗</a>
      </div>
    </section>
  );
}
