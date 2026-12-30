"use client";

import { CirclePlay, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import s from "./zotero.module.css";

const movie = "/pubbug-zotero-demo.mp4";

export function Walkthrough() {
  const dialog = useRef<HTMLDialogElement>(null);
  const player = useRef<HTMLVideoElement>(null);
  const [feedback,setFeedback] = useState("");
  useEffect(()=>{
    function sync() {
      if (location.hash==="#walkthrough") dialog.current?.showModal();
      else dialog.current?.close();
    }
    sync();
    window.addEventListener("hashchange",sync);
    return ()=>window.removeEventListener("hashchange",sync);
  },[]);
  return <>
    <a className={s.watch} href={movie} onClick={event=>{
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      history.pushState(null,"","#walkthrough");
      dialog.current?.showModal();
      void player.current?.play().catch(()=>{});
    }}><CirclePlay aria-hidden="true" size={18}/> Watch the 30-second demo</a>
    <dialog className={s.movie} ref={dialog} aria-labelledby="movie-title" onClick={e=>{
      if (e.target===dialog.current) dialog.current?.close();
    }} onClose={()=>{
      player.current?.pause();
      if (player.current) player.current.currentTime=0;
      if (location.hash==="#walkthrough") history.replaceState(null,"",location.pathname+location.search);
      setFeedback("");
    }}>
      <div>
        <div className={s.movieBar}>
          <strong id="movie-title">Which of these four papers would you cite?</strong>
          <button type="button" className="run" aria-label="Close demo" onClick={()=>dialog.current?.close()}><X size={18}/></button>
        </div>
        <video ref={player} src={movie} poster="/pubbug-zotero-demo.jpg" controls playsInline muted preload="none" aria-labelledby="movie-title"/>
        <div className={s.movieBar}>
          <a href={movie} download>Download MP4</a>
          <button type="button" className="run" onClick={async()=>{
            const url=location.origin+"/zotero#walkthrough";
            try {
              await navigator.clipboard.writeText(url);
              setFeedback("Demo link copied");
            } catch {setFeedback(url);}
          }}>Copy demo link</button>
          <span role="status">{feedback}</span>
        </div>
        <details>
          <summary>Read the walkthrough</summary>
          <p>In Zotero, select four papers, right-click and choose <b>Check references with PubBug</b>. Three papers have public records. Open each one to decide what to do next.</p>
          <p>In the interactive sample, change 51 patients to 52. The percentage jumps from 98.1% to 100%. Before quoting 99.7%, check what the study counted.</p>
          <p>Read the survey’s correction and check the comparison group. Revisit conclusions that rely on the retracted trial. The fourth paper has no match and may never have been checked.</p>
          <p>Try the sample below, or export RIS or BibTeX from Zotero and choose My references.</p>
        </details>
      </div>
    </dialog>
  </>;
}
