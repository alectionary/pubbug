import { require } from "./load-engine.mjs";
const { discover }=require("@/lib/discovery");
const probes=[
  "that study about black plastic kitchen utensils",
  "can an upfront signature make people tell the truth",
  "predicting football injuries",
  "blood sugar personalized meals",
  "harmful chemicals in cookware",
  "athlete injuries satellite tracking",
  "the paper that found flame retardants in spatulas",
  "RNA sequencing dispersion estimates",
  "brain scans dementia",
  "wind energy prediction",
  "children nutrition inequality",
  "vaccine reluctance",
  "table handwashing",
  "figure duplication",
  "corrections plastic",
  "10.1073/pnas.1209746109",
  "replications",
];
for (const query of probes) {
  const started=performance.now();
  const data=discover(query);
  console.log(JSON.stringify({query,ms:Math.round(performance.now()-started),semantic:data.semantic,related:data.related.slice(0,3).map(x=>[x.title.slice(0,50),x.score.toFixed(2)]),evidence:data.evidence.slice(0,2).map(x=>[x.kind,x.location.slice(0,32)])}));
}
