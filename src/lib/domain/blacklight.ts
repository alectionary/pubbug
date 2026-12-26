export const base="https://blacklight.science/posts/papers-report-rng-data/";
export const protocol="https://github.com/dnncha/pubbug/blob/d16ec6281129f73e23e88579fdf00ba9f478303c/public/blacklight-protocol.md";
export const replays=[
  {row:1,id:"PMC13166171",doi:"10.1099/acmi.0.001097.v3",name:"Rice straw spectra",url:"https://pmc-oa-opendata.s3.amazonaws.com/PMC13166171.1/acmi-8-01097-s001.xlsx",
    result:"59,733 of 59,744 values matched",question:"Do instrument exports show three separate readings for each day, and how were the endpoints handled?",
    paragraphs:[
      "The workbook lists three infrared readings per position. Subtracting the first from each of the others yields the same offset sequence on days 0, 3, 6, and 9.",
      "We ran NumPy’s legacy generator (seed 42, SD 0.5). We skipped the two endpoints of each day’s second reading (no draw in the recipe) and included all rows of the third; all 8 of its endpoints missed.",
      "The other 3 misses fell on day 3. Two differed by under 0.000000014, just outside our 0.000000005 tolerance, where rounding fits. In row 3, the second reading sat 0.20 below the first versus +0.248 predicted. Blacklight counts all 59,752 cells at stored precision; our rule excludes 8 cells and counts 2 extra misses.",
      "This raises a question about independent information in Figure 7. We have not recalculated Figure 7 or tested how the samples changed."
    ]},
  {row:251,id:"PMC10850548",doi:"10.1038/s41467-024-45312-0",name:"Conductance maps",url:"https://static-content.springer.com/esm/art%3A10.1038%2Fs41467-024-45312-0/MediaObjects/41467_2024_45312_MOESM3_ESM.zip",
    result:"1,248 of 1,248 values matched",question:"Which files preserve the device readouts, and which show a simulation of programming error?",
    paragraphs:[
      "The Figure 4 workbook puts a simulation above a block labelled experimental. For a 20 microsiemens target, the recipe adds 2 × uniform draw - 1 (yielding 19 to 21); at zero, it uses the draw directly.",
      "Rebuilding MATLAB’s default uniform stream in Python from zero-based draws 13,012 and 13,876 matched all 864 entries on one sheet and 384 on the other within half a unit in the fifth decimal place.",
      "A simulation could illustrate device noise, which matters if readers treat the maps as direct readouts. This check covers only those two blocks and leaves device performance open."
    ]},
  {row:500,id:"PMC12185761",doi:"10.1038/s41698-025-00972-z",name:"Tissue image features",url:"https://static-content.springer.com/esm/art%3A10.1038%2Fs41698-025-00972-z/MediaObjects/41698_2025_972_MOESM2_ESM.xlsx",
    result:"400 of 400 selected values matched",question:"Can the image processing records reproduce the selected features and explain any imputation?",
    paragraphs:[
      "Supplementary Data S8 lists tissue-image features. Blacklight checked 25 of 67 patient rows across 16 features; three features share one draw, so the 400 cells represent fewer than 400 independent comparisons.",
      "A Python normal generator over 129 rows from draw 19,921, offset by ±0.69925 using the published signs, matched every selected value within 0.000000000001.",
      "Imputation or similar processing could change how readers read these features. We did not check the remaining patients, rebuild the risk model, or assess clinical impact."
    ]}
];
