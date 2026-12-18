import checks from "../../data/checks.json";

export const leads = checks.map(c => ({
  ...c,
  url: "https://pubbug.org/checks/" + c.slug,
  source: "https://doi.org/" + c.doi,
  credit: "https://bunsen.science/audits/" + c.slug + "/",
}));
