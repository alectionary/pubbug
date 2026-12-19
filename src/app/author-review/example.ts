import { track, type Version } from "@/lib/author-review";
const claim =
  "Tutoring increased the proportion of pupils reaching the reading target by 14 percentage points.";
const counts = "Tutoring: 84 of 100 (84%). Control: 84 of 120 (70%).";
export const example: Version = {
  files: [
    {
      name: "Reading tutors at 12 weeks",
      coverage: "Fictional example",
      text: [
        "Abstract",
        claim,
        "Methods",
        "We randomly assigned 240 pupils in equal numbers. We calculated percentages among pupils with a recorded week 12 score.",
        "Table 2",
        counts,
        "Discussion",
        "The intervention improved reading attainment across the entire cohort.",
      ].join("\n"),
    },
    {
      name: "Attendance log",
      text: "All 20 pupils who missed the final test were assigned tutoring. Reasons were not recorded.",
      coverage: "Fictional supplement",
    },
  ],
  study: {
    question: "Does tutoring improve reading at 12 weeks?",
    design: "240 pupils randomly assigned in equal groups.",
    result: counts,
    conclusion: claim,
    assumptions: "The missing scores do not change the comparison.",
  },
  journal: "",
  focus: "",
  letter:
    "Both groups had 84 pupils reach the target. Why does one look better?",
  limitations:
    "Twenty pupils missed the final test, all in the tutoring group. We don’t know how they would have scored.",
  issues: [
    track({
      title: "Who took the final test?",
      priority: "Conclusion",
      evidence: [
        { file: 0, quote: claim },
        { file: 0, quote: counts },
        {
          file: 1,
          quote:
            "All 20 pupils who missed the final test were assigned tutoring.",
        },
      ],
      impact:
        "If none of the absent pupils reached the target, both groups would finish at 70%. The result for the whole cohort depends on those missing scores.",
      defense:
        "The percentages are correct for pupils who took the test, as defined in Methods.",
      action:
        "Check attendance records and the analysis plan. Report missing outcomes by group. Revisit the broader claim in the discussion too.",
      edit: "Among pupils tested at 12 weeks, 84/100 (84%) in the tutoring group and 84/120 (70%) in the control group reached the reading target. All 20 missing outcomes were in the tutoring group.",
    }),
  ],
  comparisons: [],
  readings: [],
  engine: "Fictional example",
};
