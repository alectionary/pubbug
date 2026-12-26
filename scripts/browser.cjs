const accountPage = require("./account-page.cjs");
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const base = process.env.PUBBUG_API_URL || "https://pubbug.org";
async function main() {
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    const local = base === "http://127.0.0.1:3973" && process.env.PUBBUG_DB;
    const consensus = local ? await require("./consensus.cjs")() : null;
    for (const width of [390, 1280]) {
      const errors = [];
      async function openJourney(name, storageState) {
        console.log("Starting", name, width);
        const tab = await browser.newPage({ storageState, viewport: { width, height: 860 } });
        tab.setDefaultTimeout(12000);
        tab.setDefaultNavigationTimeout(45000);
        tab.on("pageerror", (e) => errors.push(tab.url() + " " + e.message));
        tab.on("requestfinished", (request) => {
          const duration = request.timing().responseEnd;
          if (duration > 3000) console.log("Slow request", Math.round(duration), new URL(request.url()).pathname);
        });
        return tab;
      }
      let page = await openJourney(local ? "source review" : "case search");
      const fit = async () =>
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
          page.url(),
        );
      if (local) {
        await page
          .context()
          .grantPermissions(["clipboard-read", "clipboard-write"]);
        await page.goto(base + "/challenge?via=invite", {
          waitUntil: "networkidle",
        });
        await fit();
        await page.getByRole("button",{name:"Check the data",exact:true}).click();
        await page.getByText("501 of 501 energy gaps").waitFor();
        await page.getByText("Overlay with the intensity offset applied").click();
        await page.getByText(/aligns 501 of 501 intensities by row/).waitFor();
        await page.getByText("Add a source check").click();
        await page.waitForLoadState("networkidle");
        await fit();
        await page.getByText("I got the same result", { exact: true }).click();
        await page
          .getByLabel("Source values or exact passage")
          .fill("Figure 1G rows 2–502");
        await page
          .getByLabel("Your reasoning")
          .fill(
            "Subtracting F from D gives a constant offset across rows. Test " +
              width,
          );
        await page.getByLabel("PubBug name").fill("checker-" + width);
        await page
          .getByLabel("Password", { exact: true })
          .fill("only-for-isolated-test");
        await page.getByRole("button", { name: "Create account" }).click();
        await page.getByLabel("Publish anonymously").check();
        await page.getByRole("button", { name: "Submit comment" }).click();
        const n = Number(
          (await page.getByText(/Published #\d+/).innerText()).match(
            /#(\d+)/,
          )[1],
        );
        const metrics = async () =>
          await (await page.request.get(base + "/api/challenge")).json();
        assert.ok((await metrics()).completed >= 1);
        assert.equal(
          (await page.request.get(base + "/records/" + n)).status(),
          200,
        );
        await consensus.publish(n);
        assert.ok((await metrics()).completed >= 1);
        assert.ok((await metrics()).viaInvite30d >= 1);
        await accountPage(page, base + "/records/" + n);
        assert.ok(!(await (await page.request.get(base+"/api/community")).text()).includes("checker-"+width));
        await page.getByText(/By Anonymous/).first().waitFor();
        await page.getByRole("heading", { name: "Paper under discussion" }).waitFor();
        await page.getByText("Contributor’s record", { exact: true }).waitFor();
        const download = await page.locator('a[download="pubbug-' + n + '.json"]').getAttribute("href");
        const saved = JSON.parse(decodeURIComponent(download.slice(download.indexOf(",") + 1)));
        assert.equal(saved.entry.number, n);
        assert.equal(saved.entry.handle, "");
        assert.ok((await page.locator("main").innerText()).includes(saved.entry.comment.body));
        await page.getByText("Copy citation").click();
        assert.ok(
          (await page.evaluate(() => navigator.clipboard.readText())).includes(
            "/records/" + n,
          ),
        );
        await fit();
        assert.equal(
          (await page.request.get(base + "/api/og/record-" + n)).status(),
          200,
        );
        const task = await (
          await page.request.get(base + "/api/next?topic=statistics")
        ).json();
        assert.equal(task.task.replies, 0);
        assert.equal(
          (
            await page.request
              .get(base + "/api/next?topic=49308-8")
              .then((r) => r.json())
          ).task,
          null,
        );
        const peer = await browser.newPage({extraHTTPHeaders:{"x-real-ip":"192.0.2.77"}});
        await peer.goto(base + "/journal-club", { waitUntil: "networkidle" });
        const post = async (data) => {
          const response = await peer.request.post(base + "/api/account", {
            headers: { origin: base },
            data,
          });
          assert.ok(response.ok(), await response.text());
          return response.json();
        };
        const peerHandle = "reader-" + width;
        await post({
          op: "register",
          handle: peerHandle,
          password: "only-for-isolated-test",
        });
        const reply = await post({
          op: "submit",
          consent: true,
          as: peerHandle,
          body: {
            comment: {
              doi: "10.1038/s41467-024-49308-8",
              location: "Figure 1G",
              kind: "data",
              body: "Independent reply on the energy axis, check " + width,
              replyTo: n,
              agent: "",
            },
          },
        });
        await consensus.publish(reply.number);
        await peer.close();
        async function reloadBallot() {
          await Promise.all([
            page.waitForResponse(response => response.url().endsWith("/api/account") &&
              response.request().method() === "POST" && response.request().postDataJSON().op === "ballot" && response.ok()),
            page.reload({waitUntil:"domcontentloaded"}),
          ]);
        }
        await reloadBallot();
        const comment = page.locator("#comment-"+reply.number);
        await comment.getByRole("button",{name:"Downvote"}).click();
        await comment.getByText("-1",{exact:true}).waitFor();
        await reloadBallot();
        await comment.locator('[aria-label="Downvote"][aria-pressed="true"]').waitFor();
        await comment.getByText(/Independent reply/).waitFor();
        await comment.getByRole("button",{name:"Upvote"}).click();
        await comment.getByText("1",{exact:true}).waitFor();
        await comment.getByRole("button",{name:"Upvote"}).click();
        await comment.getByText("0",{exact:true}).waitFor();
        await page.goto(base + "/challenge", { waitUntil: "domcontentloaded" });
        await page.waitForURL(base + "/start", { waitUntil: "domcontentloaded" });
        await page.getByText("1 new update on your work or watched papers").click();
        await page
          .getByText("@" + peerHandle + " replied to your comment")
          .waitFor();
        await page.getByRole("button", { name: "Mark updates as read" }).click();
        await page.waitForFunction(
          key => Number(localStorage.getItem(key)) > 0,
          "pubbug_seen_checker-" + width,
        );
        await page.goto(base + "/journal-club", { waitUntil: "domcontentloaded" });
        await page.getByLabel("Unread updates").waitFor({ state: "attached" });
        assert.equal(await page.locator(".inbox-alert").count(), 0);
        await fit();
        console.log(
          "Published, attributed, notified and cited source review at",
          width,
        );
        await page.close();
        page = await openJourney("discussion");
        await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
        await page.goto(base + "/checks", { waitUntil: "networkidle" });
        await fit();
        await page.getByRole("button", { name: "Data" }).click();
        await page.getByLabel("Search checks").fill("52161-4");
        assert.equal(await page.locator(".check-row").count(), 1);
        await page.locator(".check-row h3 a").click();
        await page.waitForLoadState("networkidle");
        await fit();
        await page.locator('.case-primary-actions a[href="#case-evidence"]').click();
        await page.getByRole("button", { name: "Invite a reviewer" }).click();
        const invite = await page.evaluate(() =>
          navigator.clipboard.readText(),
        );
        assert.ok(
          invite.includes(
            "https://pubbug.org/cases/liu-2024-bivo4-esr-lsv-scaling",
          ),
        );
        const discussionLink = page.locator(".case-primary-actions a[href='#discussion']");
        await discussionLink.click();
        const previousLabel = await discussionLink.innerText();
        const discussion = page.locator("#discussion");
        await page.locator("#investigation").getByText("Connected research").click();
        await fit();
        await discussion.getByRole("combobox", {name:"Contribution", exact:true}).selectOption("explanation");
        await discussion.getByLabel("Paper location").waitFor();
        await discussion.getByText("Hide details").click();
        const editor = discussion.getByLabel("Add a comment");
        await editor.fill("Isolated check of aligned rows for browser test " + width);
        assert.equal(await discussion.getByLabel("Paper location").count(), 0);
        await discussion.getByText("Add source or details").click();
        assert.match(await discussion.getByLabel("Paper location").inputValue(), /Figure 3 ESR and Supplementary Figure 16 current/);
        await discussion.getByText("Hide details").click();
        await page.getByLabel("PubBug name").fill("researcher-" + width);
        await page
          .getByLabel("Password", { exact: true })
          .fill("only-for-isolated-test");
        await page.getByRole("button", { name: "Create account" }).click();
        await page.getByLabel("Publish anonymously").check();
        await discussion.getByRole("button", { name: "Comment", exact: true }).click();
        await discussion.getByText("Isolated check of aligned rows for browser test " + width).waitFor();
        const receipt = await page.getByText(/Published #\d+/).innerText();
        await consensus.publish(Number(receipt.match(/#(\d+)/)[1]));
        await page.waitForFunction(label => {
          const link = document.querySelector(".case-primary-actions a[href='#discussion']");
          return link && link.innerText !== label;
        }, previousLabel);
        assert.equal(new URL(page.url()).hash, "#discussion");
        await accountPage(page);
        await discussion
          .getByText("Isolated check of aligned rows for browser test " + width)
          .waitFor();
        await page.locator("#investigation").getByText("Isolated check of aligned rows for browser test " + width).waitFor();
        console.log("Published proposed explanation at", width);
        const wang = "/cases/wang-2020-mask-coefficients";
        await accountPage(page, base + wang + "#verify");
        await page.getByText("I got the same result", {exact:true}).click();
        const interpretation = page.getByLabel("Does the evidence support this interpretation?");
        await interpretation.selectOption("Challenge");
        await page.getByLabel("Source values or exact passage").fill("Table 4, second survey");
        await page.getByLabel("Your reasoning").fill("The printed signs conflict but cannot establish a reversal. " + width);
        await accountPage(page);
        assert.equal(await interpretation.inputValue(),"Challenge");
        await page.locator("#verify").getByLabel("Publish anonymously").check();
        await page.locator("#verify").getByRole("button",{name:"Submit comment"}).click();
        await page.locator("#verify").getByText(/Published #/).waitFor();
        await accountPage(page, base + wang + "?check=" + width + "#discussion");
        await discussion.getByText(/Impact disputed/).first().waitFor();
        await fit();
        const packet = await (await page.request.get(base+"/api/v1"+wang+"/packet")).json();
        const report = packet.investigation.discussion.reports.at(-1);
        assert.equal(report.positions.observation,"Verify");
        assert.equal(report.positions.impact,"Challenge");
        assert.equal(report.action,"Challenge");
        assert.equal(packet.investigation.discussion.reports.filter(r=>r.number===report.number).length,1);
        await page.getByRole("link", {name:"All cases", exact:true}).click();
        await page.waitForURL(/\/cases$/, {waitUntil:"domcontentloaded"});
        await page.locator('.inbox-alert, output[aria-label="Unread updates"]').first().waitFor({ state: "attached" });
        await page.getByRole("button", { name: "Filter and sort", exact: true }).click();
        await page.getByRole("combobox", { name: "Sort findings" }).waitFor();
        await fit();
        await page.close();
        assert.deepEqual(errors, []);
        if (process.env.PUBBUG_CHECKS_ONLY === "1") continue;
        page = await openJourney("case search");
      }
      await page.goto(base, { waitUntil: "networkidle" });
      await fit();
      await page.getByRole("link", { name: "Browse cases", exact: true }).click();
      await page.waitForURL(base + "/cases");
      await page.getByRole("button",{name:"Filter and sort",exact:true}).click();
      const typeGroup = page.getByRole("group", { name: "Filter by finding type" });
      await typeGroup.getByRole("button", { name: /RNG & synthetic/ }).click();
      await page.waitForURL(/cases\?.*type=rng/);
      await page.reload({ waitUntil: "networkidle" });
      assert.equal(
        await typeGroup.getByRole("button", { name: /RNG & synthetic/ }).getAttribute("aria-pressed"),
        "true",
      );
      assert.ok((await page.locator(".tracker-row").count()) >= 20);
      await fit();
      await typeGroup.getByRole("button", { name: /Images & blots/ }).click();
      await page.waitForURL(/cases\?.*type=images/);
      assert.ok((await page.locator(".tracker-row").count()) >= 10);
      await fit();
      await page.getByRole("button", { name: "Clear filters", exact: true }).click();
      await page.waitForURL(/\/cases$/);
      const caseSearch = page.getByLabel("Search cases and discussions");
      await caseSearch.fill("PB-003");
      await page.waitForURL(/cases.*q=PB-003/);
      await page.reload({ waitUntil: "networkidle" });
      assert.equal(await caseSearch.inputValue(), "PB-003");
      await fit();
      const comfort = page.locator('article:has(h3 a[href="/cases/PB-003"])');
      await comfort.locator(".case-source-link").click();
      await page.waitForURL(/\/paper\//);
      await page.goBack({ waitUntil: "networkidle" });
      await comfort.locator("h3 a").click();
      await page.getByText("Run the calculation",{exact:true}).first().click();
      await page.locator(".math-check").getByText("98.1 or 100.0", { exact: true }).waitFor();
      await fit();
      await page.locator('.case-primary-actions a[href="#verify"]').click();
      await page.getByLabel("Independent calculation").waitFor();
      assert.equal(await page.getByLabel("What did you find?").inputValue(), "");
      await page.getByLabel("What did you find?").selectOption("Verify");
      await page.waitForLoadState("networkidle");
      await page
        .getByLabel("Independent calculation")
        .fill("51 divided by 52 gives 98.1%");
      await page
        .getByLabel("Source and assumptions")
        .fill("Results, unweighted groups");

      const handle = "finch-" + width;
      const password = "example-long-passphrase";
      const button = (name) => page.getByRole("button", { name, exact: true });
      const auth = async (name) => {
        await page.getByLabel("PubBug name").fill(handle);
        await page.getByLabel("Password", { exact: true }).fill(password);
        await button(name).click();
      };
      const publish = async () => {
        const entry = await page.getByText(/Published #\d+/).innerText();
        const number = entry.match(/#(\d+)/)[1];
        const visible = async () =>
          await (await page.request.get(base + "/api/community")).json();
        assert.ok(
          JSON.stringify(await visible()).includes('"number":' + number + ","),
        );
        await consensus.publish(Number(number));
        assert.ok((await visible()).people.some((p) => p.handle === handle));
      };
      if (local) {
        await auth("Create account");
        await button("Submit verification").click();
        await publish();
      }
      await fit();
      await page.getByText("Change inputs").click();
      if (local) {
        await button("Submit report").click();
        await page.getByText(/Already listed/).waitFor();
        await page
          .getByLabel("Paper DOI or PMID")
          .fill("10.1234/fixture-" + width);
        await button("Submit report").click();
        await publish();
        await page.getByRole("link", { name: "See replies & watched papers" }).click();
        await page.getByText("Public profile",{exact:true}).waitFor();
        await button("Sign out").click();
        await auth("Sign in");
        await page.getByText("Public profile",{exact:true}).waitFor();
        await accountPage(page, base + "/contribute?example=PB-003");
      }
      await fit();
      await page.getByLabel("Reported value").fill("100.0");
      assert.match(await page.locator('.output[role="status"]').innerText(), /Consistent/);
      await page.getByText("Complete report to submit").waitFor();
      await accountPage(page, base + "/audit");
      await page.getByText("Try example text").click();
      await page.getByText("2 leads to review").waitFor();
      await page.getByText("Inspect calculation").first().click();
      await page.getByText("Build a reproducible report").waitFor();
      await fit();
      await accountPage(page, base + "/community");
      await fit();
      if (local) {
        const report = page
          .locator("article")
          .filter({ hasText: "fixture-390" })
          .first();
        await report.getByText("Verify or challenge").click();
        await page.getByLabel("What did you find?").selectOption("Challenge");
        await page
          .getByLabel("Independent calculation")
          .fill("Independent calculation with weighting");
        await page
          .getByLabel("Source and assumptions")
          .fill("Table 1, weighted percentages");
        await page.getByText("Submit challenge").click();
        if (width === 390)
          await page.getByText(/Choose another contributor/).waitFor();
        else {
          await publish();
          await accountPage(page, base + "/people/" + handle);
          await page.getByRole("heading",{name:"Published contributions"}).waitFor();
          await fit();
        }
      }
      if (local && width === 390) {
        await accountPage(page, base + "/review");
        await page.locator("input[name=confidentiality]").check();
        await page.locator("input[name=scope]").check();
        await button("Open moderation queue").click();
        await page.locator("textarea[name=basis]").fill("The report did not locate the denominator in the source.");
        await page.locator("select[name=reason]").selectOption("source");
        await page.locator('input[type="checkbox"][required]').check();
        await button("Record decision").click();
        await page.getByText(/Vote recorded/).waitFor();
        await consensus.finish();
        await fit();
      }
      const accountState = await page.context().storageState();
      await page.close();
      page = await openJourney("calculators", accountState);
      await accountPage(page, base + "/tools");
      await page.locator('main a[href="/tools/grim-test"]').click();
      const output = page.locator(".calculator .output");
      assert.match(await output.innerText(), /3.42 or 3.50/);
      await page.getByLabel("Reported mean").fill("3.42");
      await page.getByText("Compatible with this check").waitFor();
      await fit();
      await page.getByLabel("Reported mean").fill("3.44");
      await page
        .context()
        .grantPermissions(["clipboard-read", "clipboard-write"]);
      await button("Copy calculation link").click();
      const share = await page.evaluate(() => navigator.clipboard.readText());
      assert.ok(share.startsWith("https://pubbug.org/tools/grim-test#check="));
      await accountPage(page, base + "/tools/percentage-checker");
      assert.match(await output.innerText(), /98.1 or 100.0/);
      await accountPage(page, share.replace("https://pubbug.org", base));
      await page.getByRole("alert").filter({ hasText: "Shared inputs loaded" }).waitFor();
      assert.equal(await page.getByLabel("Reported mean").inputValue(), "3.44");
      await button("Build a report").click();
      assert.equal(
        await page.getByLabel("Reported value").inputValue(),
        "3.44",
      );
      await fit();
      for (const path of [
        "p-value-checker",
        "f1-score-checker",
        "accuracy-checker",
      ]) {
        await accountPage(page, base + "/tools/" + path);
        assert.match(await output.innerText(), /Discrepancy/);
        await fit();
      }
      await accountPage(page, base + "/agents");
      await fit();
      await accountPage(page, base + "/supplements");
      await page.getByText("Try NumPy seed(42) demo").waitFor();
      await fit();
      await page.getByText("Try NumPy seed(42) demo").click();
      await page.getByText(/PRNG sequence match/).waitFor();
      await page.getByText("Try Figure 1G offset demo").click();
      await page.getByText(/Constant offset of 255000/).waitFor();
      await fit();
      assert.equal(
        (await page.request.get(base + "/skill.md")).status(),
        200,
      );
      assert.deepEqual(errors, []);
      console.log("Passed browser checks at", width);
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
