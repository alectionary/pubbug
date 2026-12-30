import { ArrowRight, Play } from "lucide-react";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  webApplicationJsonLd,
} from "@/lib/seo";
import {
  LaptopSetupSwitcher,
  WorkspacePreviewTabs,
} from "./WorkspaceShowcase";
import styles from "./dissertation-workspace.module.css";

const pageDescription =
  "Catch statistical, table, and script errors in your dissertation before your advisor or committee does. Check drafts privately in your browser with no account or DOI needed, or run locally on your laptop.";

export const metadata = buildMetadata({
  title: "Dissertation Workspace — Check Your Dissertation Before You Submit",
  description: pageDescription,
  path: "/dissertation-workspace",
  ogImage: "/api/og/page-author-review",
});

export default function Page() {
  return (
    <div className={`narrow-wide ${styles.page}`}>
      <JsonLd
        data={[
          webApplicationJsonLd({
            name: "Dissertation Workspace",
            description: pageDescription,
            path: "/dissertation-workspace",
            category: "EducationalApplication",
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Dissertation Workspace", path: "/dissertation-workspace" },
          ]),
        ]}
      />

      {/* Hero */}
      <section className={styles.hero}>
        <div className={styles.eyebrow}>
          Free &amp; Private &middot; No Account or Published DOI Needed
        </div>
        <h1 className={styles.title}>
          Catch errors in your dissertation before anyone else does.
        </h1>
        <p className={styles.lead}>
          Verify every chapter, table, and analysis script in one place before
          you share your draft with your advisor or committee. Start privately
          right in your browser with nothing to install, or run the matching
          desktop app on your laptop for full multi-hundred-page PDFs.
        </p>
        <div className={styles.heroActions}>
          <a className={styles.btnPrimary} href="/author-review?workspace=1">
            Check Your Draft in Browser
            <ArrowRight size={16} aria-hidden="true" />
          </a>
          <a className={styles.btnSecondary} href="#video">
            Watch Walkthrough Video
          </a>
          <a className={styles.btnSecondary} href="#start">
            Run on Your Laptop
          </a>
        </div>
        <div className={styles.privacyStrip}>
          <span className={styles.privacyStripItem}>
            <span className={styles.liveDot} aria-hidden="true" />
            <strong>Stays on your device</strong>
          </span>
          <span className={styles.privacyStripItem}>
            No account or DOI required
          </span>
          <span className={styles.privacyStripItem}>
            Browser workspace + desktop app
          </span>
          <span className={styles.privacyStripItem}>
            Optional one-click AI analysis
          </span>
        </div>
      </section>

      {/* Walkthrough Video */}
      <section id="video" className={styles.section}>
        <div className={`${styles.sectionHead} ${styles.sectionHeadCentered}`}>
          <div className={styles.sectionLabel}>Walkthrough Video</div>
          <h2 className={styles.sectionTitle}>
            See Dissertation Workspace in action
          </h2>
          <p className={styles.sectionSub}>
            Watch a full tour on a real 2026 dissertation &mdash; from private
            browser self-review to the desktop app, built-in statistical checks,
            optional AI review, and printable PDF reports.
          </p>
        </div>

        <div className={styles.videoShell}>
          <a
            className={styles.videoPosterLink}
            href="https://youtu.be/XN1xW56IzL4"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Watch the Dissertation Workspace walkthrough video on YouTube"
          >
            <img
              src="/dissertation-workspace/walkthrough-poster.jpg"
              alt="Dissertation Workspace walkthrough video preview showing private self-review and Okusipe (2026) checks"
              width={1280}
              height={720}
            />
            <span className={styles.videoPlayBadge}>
              <span className={styles.videoPlayCircle} aria-hidden="true">
                <Play size={22} fill="currentColor" />
              </span>
              <span>Watch Walkthrough on YouTube</span>
            </span>
          </a>
          <div className={styles.videoCaption}>
            <span>
              Covers private browser self-review, script checks, the desktop
              app, built-in statistical checks, optional AI review, and
              printable PDF certificates.
            </span>
            <a
              href="https://youtu.be/XN1xW56IzL4"
              target="_blank"
              rel="noopener noreferrer"
            >
              Open on YouTube &rarr;
            </a>
          </div>
        </div>
      </section>

      {/* Two Ways to Start */}
      <section id="start" className={styles.section}>
        <div className={`${styles.sectionHead} ${styles.sectionHeadCentered}`}>
          <div className={styles.sectionLabel}>Two Ways to Start</div>
          <h2 className={styles.sectionTitle}>
            Start privately in your browser &mdash; or run on your laptop
          </h2>
          <p className={styles.sectionSub}>
            Check unpublished chapters, scripts, and linked tables right in your
            browser with zero install, or install the matching desktop app for
            full multi-hundred-page dissertation PDFs.
          </p>
        </div>

        <div className={styles.installCard}>
          <div className={styles.browserBanner}>
            <div>
              <strong>Fastest: Check right in your browser (no install)</strong>
              <span>
                Opens directly into your private Dissertation Workspace. Leave
                the DOI blank for unpublished drafts and drop in your chapters,
                scripts, and tables.
              </span>
            </div>
            <a className={styles.btnPrimary} href="/author-review?workspace=1">
              Open Browser Workspace
              <ArrowRight size={15} aria-hidden="true" />
            </a>
          </div>

          <LaptopSetupSwitcher />

          <div className={styles.installNotes}>
            <div className={styles.installNote}>
              <strong>1. Start Privately in Your Browser</strong>
              Open the browser workspace to check unpublished drafts, scripts,
              and tables on your device with nothing to install.
            </div>
            <div className={styles.installNote}>
              <strong>2. Full Dissertation Files on Your Laptop</strong>
              Use the desktop app to drop multi-hundred-page <code>.pdf</code>,
              Word <code>.docx</code>, LaTeX <code>.tex</code>, or Markdown
              files &mdash; or paste a public PDF link or DOI.
            </div>
            <div className={styles.installNote}>
              <strong>3. Explore an Example Dissertation First</strong>
              Open the bundled Okusipe (2026) UK biodiversity dissertation example
              in one click to see reversed ANOVA &amp; correlation catches, page
              crops, and optional AI checks.
            </div>
          </div>
        </div>
      </section>

      {/* Interactive 4-Tab Workspace Preview */}
      <section id="preview" className={styles.section}>
        <div className={styles.sectionHead}>
          <div className={styles.sectionLabel}>4-Tab Workspace</div>
          <h2 className={styles.sectionTitle}>
            Built for multi-month dissertations, not one-off uploads
          </h2>
          <p className={styles.sectionSub}>
            Switch between the bundled <strong>Example Dissertation</strong> and
            the <strong>In-Progress Draft</strong> example to preview all four
            tabs.
          </p>
        </div>

        <WorkspacePreviewTabs />
      </section>

      {/* Capabilities */}
      <section id="features" className={styles.section}>
        <div className={styles.sectionHead}>
          <div className={styles.sectionLabel}>What It Helps You Do</div>
          <h2 className={styles.sectionTitle}>
            Fast automatic checks paired with one-click AI investigation
          </h2>
          <p className={styles.sectionSub}>
            Built for graduate students verifying their own thesis drafts or
            replicating published studies.
          </p>
        </div>

        <div className={styles.grid}>
          <div className={styles.card}>
            <h3>Fast Chapter-by-Chapter Checks</h3>
            <p>
              Only re-checks chapters that actually changed, so revising Chapter
              4 never forces you to re-run checks on the entire dissertation.
            </p>
          </div>
          <div className={styles.card}>
            <h3>Outdated Table Alerts</h3>
            <p>
              Links each chapter table to the data file behind it. Re-run an R
              or Python script and immediately see which tables in your text
              need updating.
            </p>
          </div>
          <div className={styles.card}>
            <h3>Fair, Two-Sided Discrepancy Checks</h3>
            <p>
              When a number doesn&rsquo;t match, tests whether our own
              assumptions or software settings explain the difference before
              assuming an error in the text.
            </p>
          </div>
          <div className={styles.card}>
            <h3>Verify Models Without Raw Data</h3>
            <p>
              Don&rsquo;t have the original raw dataset? Refit factor models
              directly from printed correlation matrices and standard deviations
              in R.
            </p>
          </div>
          <div className={styles.card}>
            <h3>You Control Every Script</h3>
            <p>
              Analysis scripts never run behind your back &mdash; you can
              preview the code, click <strong>Run</strong> when ready, and
              confirm results repeat cleanly.
            </p>
          </div>
          <div className={styles.card}>
            <h3>One-Click AI Analysis</h3>
            <p>
              Connect the AI assistant already on your computer (Gemini /
              Antigravity, Claude, or Codex) to check tables, write verification
              scripts, and update your report automatically.
            </p>
          </div>
        </div>
      </section>

      {/* Example Dissertation Walkthrough */}
      <section id="walkthrough" className={styles.section}>
        <div className={styles.sectionHead}>
          <div className={styles.sectionLabel}>
            Explore an Example Dissertation
          </div>
          <h2 className={styles.sectionTitle}>
            See how a real 2026 dissertation checks out
          </h2>
          <p className={styles.sectionSub}>
            Auditing Chapter 4 and Appendix 4 of <em>Okusipe (2026)</em> (UK
            Universities&rsquo; Biodiversity Action Plans, <code>N = 69</code>)
            shows how Dissertation Workspace separates explained one-tailed
            tests from reversed ANOVA conclusions, impossible correlation
            p-values, and hidden Excel range-selection bugs.
          </p>
        </div>

        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Check in Okusipe (2026)</th>
                <th>Printed in Dissertation</th>
                <th>Recomputed / Appendix Output</th>
                <th>Outcome</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Drivers one-tailed t-test (p. 195)</td>
                <td>
                  <code>t(10) = -1.88, p &lt; 0.05</code> (one tail)
                </td>
                <td>
                  2-tail <code>0.0895</code> &middot; 1-tail <code>0.0448</code>
                </td>
                <td>
                  <span className={`${styles.pill} ${styles.pillInfo}`}>
                    Explained (One-Tailed)
                  </span>
                </td>
              </tr>
              <tr>
                <td>Climate-action agreement ANOVA (p. 206)</td>
                <td>
                  <code>F(2, 18) = [19.92], p &gt; 0.05</code> (not significant)
                </td>
                <td>
                  Exact <code>p = 2.73e-05</code> (significant)
                </td>
                <td>
                  <span className={`${styles.pill} ${styles.pillBad}`}>
                    Needs Review (Reversed)
                  </span>
                </td>
              </tr>
              <tr>
                <td>BAP quality-score ANOVA (p. 171)</td>
                <td>
                  <code>F(2, 84) = [3.21], p = 0.05</code> (not significant)
                </td>
                <td>
                  Exact <code>p = 0.0452 &lt; 0.05</code> (significant)
                </td>
                <td>
                  <span className={`${styles.pill} ${styles.pillBad}`}>
                    Needs Review (Reversed)
                  </span>
                </td>
              </tr>
              <tr>
                <td>Biodiversity-loss correlations (p. 177)</td>
                <td>
                  <code>r(9) = .28, p = .011</code> &middot;{" "}
                  <code>r(9) = -.49, p = .041</code>
                </td>
                <td>
                  Exact <code>p = 0.404</code> &middot; <code>p = 0.126</code>{" "}
                  (NS)
                </td>
                <td>
                  <span className={`${styles.pill} ${styles.pillBad}`}>
                    Needs Review (Reversed)
                  </span>
                </td>
              </tr>
              <tr>
                <td>Motivating-factors Excel ANOVA (App. 4.10)</td>
                <td>
                  <code>Count = 11</code>, <code>Sum = 178 &amp; 220</code>,{" "}
                  <code>F = 0.1075</code>
                </td>
                <td>
                  Excl. Total row: <code>n = 10</code>, <code>F = 2.27</code>
                </td>
                <td>
                  <span className={`${styles.pill} ${styles.pillBad}`}>
                    Needs Review (Excel Bug)
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className={styles.tableActions}>
          <a
            className={`${styles.btnPrimary} ${styles.btnSmall}`}
            href="https://github.com/alectionary/thesis-workbench/blob/main/docs/okusipe-2026-walkthrough.md"
            target="_blank"
            rel="noopener noreferrer"
          >
            Explore the Full Walkthrough &rarr;
          </a>
          <a
            className={`${styles.btnSecondary} ${styles.btnSmall}`}
            href="https://github.com/alectionary/thesis-workbench/blob/main/docs/walkthrough.md"
            target="_blank"
            rel="noopener noreferrer"
          >
            In-Progress Draft Walkthrough
          </a>
          <a
            className={`${styles.btnSecondary} ${styles.btnSmall}`}
            href="/author-review?workspace=1"
          >
            Start Checking Your Draft &rarr;
          </a>
        </div>
      </section>

      {/* How It Works */}
      <section id="how-it-works" className={styles.section}>
        <div className={styles.sectionHead}>
          <div className={styles.sectionLabel}>How It Works</div>
          <h2 className={styles.sectionTitle}>
            Built-in statistical checks + a clean workspace for your dissertation
          </h2>
          <p className={styles.sectionSub}>
            Dissertation Workspace pairs automatic statistical checks (powered by{" "}
            <a href="/author-review">PubBug</a>) with a chapter-by-chapter
            workspace and optional one-click AI analysis.
          </p>
        </div>

        <div className={styles.splitGrid}>
          <div className={styles.splitCard}>
            <span className={`${styles.pill} ${styles.pillInfo}`}>
              Automatic Checker
            </span>
            <h3>Built-in Statistical Checks</h3>
            <ul>
              <li>
                Checks test statistics, p-values, percentages, and sample sizes
                across chapters
              </li>
              <li>
                Verifies spreadsheets, tables, and correlation matrices
                automatically
              </li>
              <li>
                Scans analysis scripts for common portability and
                reproducibility issues
              </li>
              <li>Runs right on your computer in seconds</li>
            </ul>
          </div>
          <div className={styles.splitCard}>
            <span className={`${styles.pill} ${styles.pillOk}`}>
              Workspace + AI
            </span>
            <h3>Dissertation Workspace</h3>
            <ul>
              <li>
                Tracks every chapter, data file, and analysis script in one
                clean dashboard
              </li>
              <li>
                Flags outdated tables automatically whenever a script produces
                new numbers
              </li>
              <li>
                Connects to your installed AI assistant (Gemini, Claude, Codex)
                in one click
              </li>
              <li>
                Exports a clean Verification Report, Printable Certificate, or
                Replication README
              </li>
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
}
