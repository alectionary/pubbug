import styles from "./ImageAudits.module.css";

export function LungFeature({ home = false }: { home?: boolean }) {
  return <section className={styles.feature} aria-label="Featured image audit">
    <figure>
      <a className={styles.split} href="/image-audits/lung-cancer" aria-label="Compare the lung cancer photographs">
        <picture>
          <source type="image/webp" srcSet="/image-audits/a549/liu.webp"/>
          <img src="/image-audits/a549/liu.png" width="274" height="217" alt="Liu Figure 4B, pCDNA-HOTAIR" decoding="async"/>
        </picture>
        <picture>
          <source type="image/webp" srcSet="/image-audits/a549/sun.webp"/>
          <img src="/image-audits/a549/sun.png" width="274" height="217" alt="Sun Figure 4D, Empty vector" decoding="async"/>
        </picture>
      </a>
      <figcaption>Aligned crops · <a href="https://doi.org/10.1186/1471-2407-13-464">Liu et al.</a> and <a href="https://doi.org/10.1186/1476-4598-13-68">Sun et al.</a> · <a href="https://creativecommons.org/licenses/by/2.0/">CC BY 2.0</a></figcaption>
    </figure>
    <div>
      <div className={styles.kicker}>Bunsen image audit · Figures 4B and 4D</div>
      <strong>Two lung cancer papers give the same cell image different labels</strong>
      <div className={styles.links}>
        <a href="/image-audits/lung-cancer">Compare both pairs</a>
        {home && <><a href="/image-audits">All image audits</a><a href="/image-audits#numbers">Eight table checks</a></>}
      </div>
    </div>
  </section>;
}
