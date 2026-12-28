import { RefreshReview } from "./RefreshReview";
import { CircleCheck, CircleAlert, CircleDashed, Clock3, MinusCircle } from "lucide-react";
import type { Paper } from "@/lib/preprint";
import type { validation } from "@/lib/preprint-validation";
import s from "./Preprint.module.css";

type Run=ReturnType<typeof validation>;
const labels={pass:"Passed",question:"Review",incomplete:"Incomplete",waiting:"Waiting",excluded:"No figures"};
const icons={pass:CircleCheck,question:CircleAlert,incomplete:CircleDashed,waiting:Clock3,excluded:MinusCircle};

export function ValidationSummary({run}:{run:Run}) {
  const Icon=run.green?CircleCheck:run.questions?CircleAlert:CircleDashed;
  return <div className={s.results}>
    <a href="#validation" className={run.green?s.ok:run.questions?s.warn:s.neutral}>
      <Icon size={20} aria-hidden="true"/><strong>{run.status}</strong>
    </a>
    <div>{run.passed} of {run.steps.length-run.excluded} checks passed{run.questions?" · "+run.questions+" need review":""}{run.excluded?" · No figures":""}</div>
    <a href="#validation">Inspect this version’s checks</a>
  </div>;
}

export function PreprintValidation({paper,run,download}:{paper:Paper;run:Run;download:string}) {
  const m=paper.manuscript;
  return <section id="validation" className={s.validation}>
    <h2>Validation · v{paper.version}</h2>
    <p>{run.green?"Every applicable check passed for this version. The checks cannot establish whether the observations are genuine.":"A matching calculation alone earns no paper checkmark. Both AI reviews and every applicable check must pass."} PubBug checks unweighted counts. The report covers automated checks. Peer review is separate.</p>
    {(paper.state==="queued" || paper.state==="running") && <RefreshReview/>}
    {paper.review?.policy && <p className={s.small}>{paper.review.model} · {new Date(paper.review.at).toISOString().slice(0,10)} · {paper.review.partial?"Partial manuscript":"Full submitted text"} · Independent runs at the same provider</p>}
    {run.steps.map(step=>{
      const Icon=icons[step.status];
      return <details key={step.name} className={s.step} open={step.status==="question"}>
        <summary>
          <Icon size={18} aria-hidden="true" className={step.status==="pass"?s.ok:step.status==="question"?s.warn:s.neutral}/>
          <span>{step.name}</span><small>{labels[step.status]}</small>
        </summary>
        <p>{step.detail}</p>
        {step.name==="Calculations" && <a href="#checks">View the arithmetic</a>}
        {step.name==="Data and analysis replay" && m.replay && <pre>{m.replay}</pre>}
        {step.name==="Figure and image screening" && paper.pdf && <p className={s.small}>The screen looks for repeated raster images. It cannot authenticate images, detect all edits or compare vector drawings. AI sees the screen report and text only.</p>}
        {step.proof.map(entry=><div className={s.proof} key={entry.who+"-"+(entry.doi||"")}>
          <strong>{entry.who}</strong>
          {entry.doi && <div><a href={"https://doi.org/"+entry.doi} rel="noreferrer">{entry.doi}</a></div>}
          {entry.claim && <><p>Manuscript</p><blockquote>{entry.claim}</blockquote></>}
          {entry.quote && <>{entry.doi && <p>Source abstract</p>}<blockquote>{entry.quote}</blockquote></>}
          <p>{entry.reason}</p>
        </div>)}
      </details>;
    })}
    <p className={s.small}>Rules · {run.policy} · AI findings can be wrong. Check the quotes against the sources. A revision starts a new run.</p>
    <a href={download+"&format=validation"}>Download validation report (JSON)</a>
  </section>;
}
