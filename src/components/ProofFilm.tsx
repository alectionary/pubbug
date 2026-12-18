import type { Film } from "@/lib/domain/films";
import styles from "./ProofFilm.module.css";

export function ProofFilm({film}:{film:Film}) {
  const path = "/films/" + film.slug + "/comparison";
  return <figure className={styles.film} data-wide={film.aspect==="1280 / 720"} id="film">
    <video style={{aspectRatio:film.aspect}} controls playsInline preload="none" poster={path+".jpg"} src={path+".mp4"} aria-label="Watch the comparison" aria-describedby="film-summary">
      <track kind="captions" src={path+".vtt"} srcLang="en" label="English"/>
      <a href={path+".mp4"}>Download the comparison</a>
    </video>
    <figcaption id="film-summary">{film.caption}</figcaption>
  </figure>;
}
