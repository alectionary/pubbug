import checks from "../../data/checks.json";

function buildLead(c: (typeof checks)[number]) {
  return {
    ...c,
    url: "https://pubbug.org/checks/" + c.slug,
    source: "https://doi.org/" + c.doi,
    credit: "https://bunsen.science/audits/" + c.slug + "/",
  };
}

export const leads = checks.map(buildLead);
