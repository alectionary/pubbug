#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(import.meta.url), "..", "..");
const formalDir = join(root, "formal");
const argv = process.argv.slice(2);
const asJson = argv.includes("--json");
const proveGuards = argv.includes("--prove-guards");
const onlyIdx = argv.indexOf("--only");
const only = onlyIdx >= 0 ? (argv[onlyIdx + 1] || "") : "";

function findExecutable(candidates) {
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (candidate.includes("/") && !existsSync(candidate)) continue;
    try {
      execFileSync(candidate, ["-version"], { stdio: "ignore" });
      return candidate;
    } catch {
      try {
        execFileSync(candidate, ["--version"], { stdio: "ignore" });
        return candidate;
      } catch {}
    }
  }
  return null;
}

function findTlaJar() {
  const home = homedir();
  const candidates = [
    process.env.PUBBUG_TLA2TOOLS,
    process.env.TLA2TOOLS_JAR,
    join(home, ".local", "share", "tlaplus", "1.7.4", "tla2tools.jar"),
    join(home, ".cache", "pubbug-formal", "tla2tools-1.7.4.jar"),
    join(home, ".cache", "supertime-formal", "tla2tools-1.7.4.jar"),
    "/usr/local/lib/tla2tools.jar",
    "/opt/tla/tla2tools.jar",
  ];
  return candidates.find((p) => p && existsSync(p)) || null;
}

async function runTlc(javaBin, jarPath, moduleName, mutateFn) {
  const workDir = await mkdtemp(join(tmpdir(), `pubbug-tlc-${moduleName}-`));
  try {
    const tlaSrc = join(formalDir, `${moduleName}.tla`);
    const cfgSrc = join(formalDir, `${moduleName}.cfg`);
    const tlaDst = join(workDir, `${moduleName}.tla`);
    const cfgDst = join(workDir, `${moduleName}.cfg`);
    if (mutateFn) {
      const original = await readFile(tlaSrc, "utf8");
      const mutated = mutateFn(original);
      if (mutated === original) {
        throw new Error(`Mutation did not alter ${moduleName}.tla`);
      }
      await writeFile(tlaDst, mutated, "utf8");
    } else {
      await cp(tlaSrc, tlaDst);
    }
    await cp(cfgSrc, cfgDst);

    const args = [
      "-XX:+UseParallelGC",
      "-cp",
      jarPath,
      "tlc2.TLC",
      "-nowarning",
      "-workers",
      "auto",
      "-cleanup",
    ];
    if (mutateFn) {
      args.push("-deadlock");
    }
    args.push("-config", cfgDst, tlaDst);

    const started = Date.now();
    try {
      const out = execFileSync(javaBin, args, {
        cwd: workDir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
      const statesMatch = out.match(/(\d+)\s+states generated,\s+(\d+)\s+distinct states found/);
      return {
        ok: true,
        durationMs: Date.now() - started,
        statesGenerated: statesMatch ? Number(statesMatch[1]) : null,
        distinctStates: statesMatch ? Number(statesMatch[2]) : null,
        output: out,
      };
    } catch (err) {
      const stdout = typeof err.stdout === "string" ? err.stdout : "";
      const stderr = typeof err.stderr === "string" ? err.stderr : "";
      const combined = stdout + "\n" + stderr;
      const violated =
        combined.match(/Invariant\s+([A-Za-z0-9_]+)\s+is violated/) ||
        combined.match(/Action property\s+([A-Za-z0-9_]+)\s+is violated/) ||
        combined.match(/Property\s+([A-Za-z0-9_]+)\s+is violated/);
      return {
        ok: false,
        durationMs: Date.now() - started,
        violatedInvariant: violated ? violated[1] : null,
        temporalPropertyViolated: /Temporal properties were violated\./.test(combined),
        output: combined,
      };
    }
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

async function runEscapeCheck(javaBin, jarPath, moduleName, invariantName) {
  const workDir = await mkdtemp(join(tmpdir(), `pubbug-escape-${invariantName}-`));
  try {
    const tlaSrc = join(formalDir, `${moduleName}.tla`);
    const tlaDst = join(workDir, `${moduleName}.tla`);
    const cfgDst = join(workDir, `${invariantName}.cfg`);
    await cp(tlaSrc, tlaDst);
    await writeFile(cfgDst, `SPECIFICATION Spec\nINVARIANT ${invariantName}\n`, "utf8");
    const started = Date.now();
    try {
      const out = execFileSync(
        javaBin,
        [
          "-XX:+UseParallelGC",
          "-cp",
          jarPath,
          "tlc2.TLC",
          "-nowarning",
          "-workers",
          "1",
          "-deadlock",
          "-cleanup",
          "-config",
          cfgDst,
          tlaDst,
        ],
        { cwd: workDir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
      );
      return { ok: false, durationMs: Date.now() - started, violatedInvariant: null, output: out };
    } catch (err) {
      const combined =
        (typeof err.stdout === "string" ? err.stdout : "") +
        "\n" +
        (typeof err.stderr === "string" ? err.stderr : "");
      const violated = combined.match(/Invariant\s+([A-Za-z0-9_]+)\s+is violated/);
      const caught = violated ? violated[1] === invariantName : false;
      return {
        ok: caught,
        durationMs: Date.now() - started,
        violatedInvariant: violated ? violated[1] : null,
        output: combined,
      };
    }
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

async function runZ3(z3Bin, mutateFn) {
  const smtSrc = join(formalDir, "PubBugAntiFP.smt2");
  const workDir = await mkdtemp(join(tmpdir(), "pubbug-z3-"));
  try {
    const smtDst = join(workDir, "PubBugAntiFP.smt2");
    const original = await readFile(smtSrc, "utf8");
    const content = mutateFn ? mutateFn(original) : original;
    if (mutateFn && content === original) {
      throw new Error("Mutation did not alter PubBugAntiFP.smt2");
    }
    await writeFile(smtDst, content, "utf8");

    const started = Date.now();
    const out = execFileSync(z3Bin, ["-smt2", smtDst], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    const lines = out
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const checks = [];
    for (let i = 0; i + 1 < lines.length; i += 2) {
      const name = lines[i];
      const verdict = lines[i + 1];
      const expected = name.startsWith("check_1_sanity_") ? "sat" : "unsat";
      checks.push({ name, verdict, expected, passed: verdict === expected });
    }
    const failed = checks.filter((c) => !c.passed);
    return {
      ok: checks.length === 15 && failed.length === 0,
      durationMs: Date.now() - started,
      totalChecks: checks.length,
      failed,
      checks,
    };
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

function runZ3PythonSuite() {
  const started = Date.now();
  try {
    const out = execFileSync("python3", ["-B", join(formalDir, "verify_pubbug_z3.py")], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { ok: true, durationMs: Date.now() - started, output: out };
  } catch (err) {
    const combined =
      (typeof err.stdout === "string" ? err.stdout : "") +
      "\n" +
      (typeof err.stderr === "string" ? err.stderr : "");
    return { ok: false, durationMs: Date.now() - started, output: combined };
  }
}

async function main() {
  const selected = only
    ? new Set(only.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean))
    : new Set(["clearinghouse", "mesh", "swarm", "onboarding", "moderation", "ideas", "credits", "antifp"]);

  const needTlc =
    selected.has("clearinghouse") ||
    selected.has("mesh") ||
    selected.has("swarm") ||
    selected.has("onboarding") ||
    selected.has("moderation") ||
    selected.has("ideas") ||
    selected.has("credits");
  const needZ3 = selected.has("antifp");

  const home = homedir();
  const javaBin = needTlc
    ? findExecutable([
        process.env.JAVA_BIN || "",
        join(home, "tools", "jdk-21.0.13+9", "Contents", "Home", "bin", "java"),
        process.env.JAVA_HOME ? join(process.env.JAVA_HOME, "bin", "java") : "",
        "/opt/homebrew/opt/openjdk@25/bin/java",
        "/opt/homebrew/opt/openjdk@21/bin/java",
        "/opt/homebrew/opt/openjdk@17/bin/java",
        "/opt/homebrew/opt/openjdk/bin/java",
        "java",
      ])
    : null;
  const jarPath = needTlc ? findTlaJar() : null;
  const z3Bin = needZ3
    ? findExecutable([process.env.Z3_BIN || "", "/opt/homebrew/bin/z3", "z3"])
    : null;

  if (needTlc && (!javaBin || !jarPath)) {
    const missing = !javaBin
      ? "Java runtime not found (install openjdk@21 or set JAVA_HOME)."
      : "tla2tools.jar not found (set PUBBUG_TLA2TOOLS or place at ~/.local/share/tlaplus/1.7.4/tla2tools.jar).";
    console.error(missing);
    process.exit(1);
  }
  if (needZ3 && !z3Bin) {
    console.error("z3 not found (install z3 or set Z3_BIN).");
    process.exit(1);
  }

  const results = [];
  let allPassed = true;

  if (selected.has("clearinghouse")) {
    const res = await runTlc(javaBin, jarPath, "PubBugClearinghouse");
    results.push({
      model: "PubBugClearinghouse",
      engine: "TLC",
      ok: res.ok,
      durationMs: res.durationMs,
      statesGenerated: res.statesGenerated,
      distinctStates: res.distinctStates,
      violatedInvariant: res.violatedInvariant || null,
    });
    if (!res.ok) {
      allPassed = false;
      if (!asJson) console.error(res.output);
    }
    if (proveGuards) {
      for (const inv of ["InvP1", "InvP2", "InvP3", "InvP4", "InvP5", "InvP6"]) {
        const esc = await runEscapeCheck(javaBin, jarPath, "PubBugClearinghouseEscapes", inv);
        results.push({
          model: `PubBugClearinghouseEscapes:${inv}`,
          engine: "TLC",
          ok: esc.ok,
          durationMs: esc.durationMs,
          violatedInvariant: esc.violatedInvariant,
        });
        if (!esc.ok) allPassed = false;
      }
    }
  }

  if (selected.has("mesh")) {
    const res = await runTlc(javaBin, jarPath, "AgentVerificationMesh");
    results.push({
      model: "AgentVerificationMesh",
      engine: "TLC",
      ok: res.ok,
      durationMs: res.durationMs,
      statesGenerated: res.statesGenerated,
      distinctStates: res.distinctStates,
      violatedInvariant: res.violatedInvariant || null,
    });
    if (!res.ok) {
      allPassed = false;
      if (!asJson) console.error(res.output);
    }
    if (proveGuards) {
      const mutBlind = await runTlc(javaBin, jarPath, "AgentVerificationMesh", (src) =>
        src.replace(
          "/\\ unblinded' = [unblinded EXCEPT ![a] = FALSE]",
          "/\\ unblinded' = [unblinded EXCEPT ![a] = TRUE]",
        ),
      );
      const blindCaught = !mutBlind.ok && mutBlind.violatedInvariant === "InvBlindBeforeCommit";
      results.push({
        model: "AgentVerificationMesh:mutation(unblind-on-claim)",
        engine: "TLC",
        ok: blindCaught,
        durationMs: mutBlind.durationMs,
        violatedInvariant: mutBlind.violatedInvariant,
      });
      if (!blindCaught) allPassed = false;

      const mutFamily = await runTlc(javaBin, jarPath, "AgentVerificationMesh", (src) =>
        src.replace(
          "\\E a, b \\in S : a # b /\\ Family(a) # Family(b)",
          "\\E a, b \\in S : a # b",
        ),
      );
      const familyCaught =
        !mutFamily.ok &&
        (mutFamily.violatedInvariant === "InvSameFamilyAloneNeverCorroborates" ||
          mutFamily.violatedInvariant === "InvCrossModelQuorum");
      results.push({
        model: "AgentVerificationMesh:mutation(allow-same-family-quorum)",
        engine: "TLC",
        ok: familyCaught,
        durationMs: mutFamily.durationMs,
        violatedInvariant: mutFamily.violatedInvariant,
      });
      if (!familyCaught) allPassed = false;
    }
  }

  if (selected.has("swarm")) {
    const res = await runTlc(javaBin, jarPath, "SwarmBackbone");
    results.push({
      model: "SwarmBackbone",
      engine: "TLC",
      ok: res.ok,
      durationMs: res.durationMs,
      statesGenerated: res.statesGenerated,
      distinctStates: res.distinctStates,
      violatedInvariant: res.violatedInvariant || null,
    });
    if (!res.ok) {
      allPassed = false;
      if (!asJson) console.error(res.output);
    }
    if (proveGuards) {
      const mutClaimMatch = await runTlc(javaBin, jarPath, "SwarmBackbone", (src) =>
        src.replace(
          "ELSE IF MatchingDiscrepancyPair(ls, cv, ct) THEN \"CORROBORATED\"",
          "ELSE IF (\\E a, b \\in Agents : a # b /\\ Family(a) # Family(b) /\\ ls[a] = \"FINALIZED\" /\\ ls[b] = \"FINALIZED\" /\\ cv[a] = \"DISCREPANCY\" /\\ cv[b] = \"DISCREPANCY\") THEN \"CORROBORATED\"",
        ),
      );
      const claimMatchCaught =
        !mutClaimMatch.ok &&
        mutClaimMatch.violatedInvariant === "InvMatchingIndependentQuorum";
      results.push({
        model: "SwarmBackbone:mutation(drop-claim-target-match)",
        engine: "TLC",
        ok: claimMatchCaught,
        durationMs: mutClaimMatch.durationMs,
        violatedInvariant: mutClaimMatch.violatedInvariant,
      });
      if (!claimMatchCaught) allPassed = false;

      const mutKeepDraft = await runTlc(javaBin, jarPath, "SwarmBackbone", (src) =>
        src.replace(
          "ReviseBlockedToClean(a) ==\n    /\\ persistedVersion < MaxVersion\n    /\\ ~revoked[a]\n    /\\ leaseState[a] = \"BLOCKED_FP\"\n    /\\ heldEpoch[a] = leaseEpoch[a]\n    /\\ staleVersionRead[a] = persistedVersion\n    /\\ LET nextLs == [leaseState EXCEPT ![a] = \"FINALIZED\"]\n           nextCv == [verdict EXCEPT ![a] = \"CLEAN\"]\n       IN\n        /\\ persistedVersion' = persistedVersion + 1\n        /\\ leaseState' = nextLs\n        /\\ verdict' = nextCv\n        /\\ hasDraft' = [hasDraft EXCEPT ![a] = FALSE]",
          "ReviseBlockedToClean(a) ==\n    /\\ persistedVersion < MaxVersion\n    /\\ ~revoked[a]\n    /\\ leaseState[a] = \"BLOCKED_FP\"\n    /\\ heldEpoch[a] = leaseEpoch[a]\n    /\\ staleVersionRead[a] = persistedVersion\n    /\\ LET nextLs == [leaseState EXCEPT ![a] = \"FINALIZED\"]\n           nextCv == [verdict EXCEPT ![a] = \"CLEAN\"]\n       IN\n        /\\ persistedVersion' = persistedVersion + 1\n        /\\ leaseState' = nextLs\n        /\\ verdict' = nextCv\n        /\\ hasDraft' = hasDraft",
        ),
      );
      const draftCaught =
        !mutKeepDraft.ok &&
        mutKeepDraft.violatedInvariant === "InvCleanRevisionClearsDraft";
      results.push({
        model: "SwarmBackbone:mutation(retain-discrepancy-draft-on-clean-revision)",
        engine: "TLC",
        ok: draftCaught,
        durationMs: mutKeepDraft.durationMs,
        violatedInvariant: mutKeepDraft.violatedInvariant,
      });
      if (!draftCaught) allPassed = false;

      const mutRevokeLease = await runTlc(javaBin, jarPath, "SwarmBackbone", (src) =>
        src.replace(
          "IF leaseState[a] \\in {\"CLAIMED_BLIND\", \"COMMITTED_BLIND\", \"PREFLIGHT_VERIFIED\", \"BLOCKED_FP\"}",
          "IF FALSE",
        ),
      );
      const revokeCaught =
        !mutRevokeLease.ok &&
        mutRevokeLease.violatedInvariant === "InvRevokedHoldsNoBlindLease";
      results.push({
        model: "SwarmBackbone:mutation(keep-blind-lease-on-revoke)",
        engine: "TLC",
        ok: revokeCaught,
        durationMs: mutRevokeLease.durationMs,
        violatedInvariant: mutRevokeLease.violatedInvariant,
      });
      if (!revokeCaught) allPassed = false;

      const mutAbandonCommitted = await runTlc(javaBin, jarPath, "SwarmBackbone", (src) =>
        src.replace(
          "AbandonBlind(a) ==\n    /\\ persistedVersion < MaxVersion\n    /\\ ~revoked[a]\n    /\\ leaseState[a] = \"CLAIMED_BLIND\"",
          "AbandonBlind(a) ==\n    /\\ persistedVersion < MaxVersion\n    /\\ ~revoked[a]\n    /\\ leaseState[a] \\in {\"CLAIMED_BLIND\", \"COMMITTED_BLIND\"}",
        ),
      );
      const abandonCaught =
        !mutAbandonCommitted.ok &&
        mutAbandonCommitted.violatedInvariant === "InvAcknowledgedCommitPersists";
      results.push({
        model: "SwarmBackbone:mutation(allow-abandon-committed)",
        engine: "TLC",
        ok: abandonCaught,
        durationMs: mutAbandonCommitted.durationMs,
        violatedInvariant: mutAbandonCommitted.violatedInvariant,
      });
      if (!abandonCaught) allPassed = false;

      const mutOriginalVerdict = await runTlc(javaBin, jarPath, "SwarmBackbone", (src) =>
        src.replace(
          "        /\\ hasDraft' = [hasDraft EXCEPT ![a] = FALSE]\n        /\\ missionState' = ComputeState(nextLs, nextCv, claimTarget)\n        /\\ durableEvents' = durableEvents + 1\n        /\\ staleVersionRead' = [staleVersionRead EXCEPT ![a] = persistedVersion + 1]\n        /\\ UNCHANGED <<leaseEpoch, heldEpoch, revoked, unblinded, claimTarget, originalVerdict, ackedCommits, publicLedgerPublished>>",
          "        /\\ hasDraft' = [hasDraft EXCEPT ![a] = FALSE]\n        /\\ originalVerdict' = [originalVerdict EXCEPT ![a] = \"CLEAN\"]\n        /\\ missionState' = ComputeState(nextLs, nextCv, claimTarget)\n        /\\ durableEvents' = durableEvents + 1\n        /\\ staleVersionRead' = [staleVersionRead EXCEPT ![a] = persistedVersion + 1]\n        /\\ UNCHANGED <<leaseEpoch, heldEpoch, revoked, unblinded, claimTarget, ackedCommits, publicLedgerPublished>>",
        ),
      );
      const origVerdictCaught =
        !mutOriginalVerdict.ok &&
        (mutOriginalVerdict.violatedInvariant === "PropOriginalVerdictImmutable" ||
          mutOriginalVerdict.temporalPropertyViolated === true);
      results.push({
        model: "SwarmBackbone:mutation(overwrite-original-verdict)",
        engine: "TLC",
        ok: origVerdictCaught,
        durationMs: mutOriginalVerdict.durationMs,
        violatedInvariant:
          mutOriginalVerdict.violatedInvariant ||
          (mutOriginalVerdict.temporalPropertyViolated ? "PropOriginalVerdictImmutable" : null),
      });
      if (!origVerdictCaught) allPassed = false;
    }
  }

  if (selected.has("onboarding")) {
    const res = await runTlc(javaBin, jarPath, "AgentOnboarding");
    results.push({
      model: "AgentOnboarding",
      engine: "TLC",
      ok: res.ok,
      durationMs: res.durationMs,
      statesGenerated: res.statesGenerated,
      distinctStates: res.distinctStates,
      violatedInvariant: res.violatedInvariant || null,
    });
    if (!res.ok) {
      allPassed = false;
      if (!asJson) console.error(res.output);
    }
    if (proveGuards) {
      const mutPreflight = await runTlc(javaBin, jarPath, "AgentOnboarding", (src) =>
        src.replace("    /\\ (~isDiscrepancy \\/ preflightOk)\n", ""),
      );
      const preflightCaught =
        !mutPreflight.ok &&
        mutPreflight.violatedInvariant === "InvContributionsAlwaysBadgedAndPrechecked";
      results.push({
        model: "AgentOnboarding:mutation(drop-discrepancy-preflight)",
        engine: "TLC",
        ok: preflightCaught,
        durationMs: mutPreflight.durationMs,
        violatedInvariant: mutPreflight.violatedInvariant,
      });
      if (!preflightCaught) allPassed = false;

      const mutRevoke = await runTlc(javaBin, jarPath, "AgentOnboarding", (src) =>
        src.replace(
          '    /\\ status\' = "REVOKED"\n    /\\ claimCodeActive\' = FALSE\n    /\\ activeEpoch\' = 0',
          '    /\\ status\' = "REVOKED"\n    /\\ claimCodeActive\' = FALSE\n    /\\ activeEpoch\' = activeEpoch',
        ),
      );
      const revokeCaught = !mutRevoke.ok && mutRevoke.violatedInvariant === "InvRevokedHasZeroEpoch";
      results.push({
        model: "AgentOnboarding:mutation(keep-epoch-on-revoke)",
        engine: "TLC",
        ok: revokeCaught,
        durationMs: mutRevoke.durationMs,
        violatedInvariant: mutRevoke.violatedInvariant,
      });
      if (!revokeCaught) allPassed = false;
    }
  }

  if (selected.has("moderation")) {
    const res = await runTlc(javaBin, jarPath, "PubBugModeration");
    results.push({
      model: "PubBugModeration",
      engine: "TLC",
      ok: res.ok,
      durationMs: res.durationMs,
      statesGenerated: res.statesGenerated,
      distinctStates: res.distinctStates,
      violatedInvariant: res.violatedInvariant || null,
    });
    if (!res.ok) {
      allPassed = false;
      if (!asJson) console.error(res.output);
    }
    if (proveGuards) {
      const mut = await runTlc(javaBin, jarPath, "PubBugModeration", (src) =>
        src.replace("  /\\ r /= Author\n", ""),
      );
      const guardCaught = !mut.ok && mut.violatedInvariant === "NoSelfReview";
      results.push({
        model: "PubBugModeration:mutation(drop-no-self-review)",
        engine: "TLC",
        ok: guardCaught,
        durationMs: mut.durationMs,
        violatedInvariant: mut.violatedInvariant,
      });
      if (!guardCaught) allPassed = false;
    }
  }

  if (selected.has("ideas")) {
    const res = await runTlc(javaBin, jarPath, "PubBugIdeas");
    results.push({
      model: "PubBugIdeas",
      engine: "TLC",
      ok: res.ok,
      durationMs: res.durationMs,
      statesGenerated: res.statesGenerated,
      distinctStates: res.distinctStates,
      violatedInvariant: res.violatedInvariant || null,
    });
    if (!res.ok) {
      allPassed = false;
      if (!asJson) console.error(res.output);
    }
    if (proveGuards) {
      const mut = await runTlc(javaBin, jarPath, "PubBugIdeas", (src) =>
        src.replace(
          "(parent = 0 \\/ (parent \\in DOMAIN comments /\\ comments[parent].ideaId = i))",
          "(parent = 0 \\/ parent \\in DOMAIN comments)",
        ),
      );
      const guardCaught =
        !mut.ok && mut.violatedInvariant === "CommentParentSameIdeaAndAcyclic";
      results.push({
        model: "PubBugIdeas:mutation(allow-cross-idea-reply)",
        engine: "TLC",
        ok: guardCaught,
        durationMs: mut.durationMs,
        violatedInvariant: mut.violatedInvariant,
      });
      if (!guardCaught) allPassed = false;
    }
  }

  if (selected.has("credits")) {
    const res = await runTlc(javaBin, jarPath, "PrivateAuditCredits");
    results.push({
      model: "PrivateAuditCredits",
      engine: "TLC",
      ok: res.ok,
      durationMs: res.durationMs,
      statesGenerated: res.statesGenerated,
      distinctStates: res.distinctStates,
      violatedInvariant: res.violatedInvariant || null,
    });
    if (!res.ok) {
      allPassed = false;
      if (!asJson) console.error(res.output);
    }
    if (proveGuards) {
      const mut = await runTlc(javaBin, jarPath, "PrivateAuditCredits", (src) =>
        src.replace(
          'RefundRun(r) ==\n    /\\ r \\in Runs\n    /\\ runState[r] = "reserved"',
          'RefundRun(r) ==\n    /\\ r \\in Runs\n    /\\ runState[r] \\in {"reserved", "refunded"}',
        ),
      );
      const guardCaught =
        !mut.ok && mut.violatedInvariant === "InvAccountingConservation";
      results.push({
        model: "PrivateAuditCredits:mutation(double-refund)",
        engine: "TLC",
        ok: guardCaught,
        durationMs: mut.durationMs,
        violatedInvariant: mut.violatedInvariant,
      });
      if (!guardCaught) allPassed = false;
    }
  }

  if (selected.has("antifp")) {
    const res = await runZ3(z3Bin);
    results.push({
      model: "PubBugAntiFP",
      engine: "Z3",
      ok: res.ok,
      durationMs: res.durationMs,
      totalChecks: res.totalChecks,
      failedChecks: res.failed.map((f) => f.name),
    });
    if (!res.ok) allPassed = false;
    const pyRes = runZ3PythonSuite();
    results.push({
      model: "verify_pubbug_z3.py (19 UNSAT + 1 sanity + 8 SAT mutants)",
      engine: "Z3",
      ok: pyRes.ok,
      durationMs: pyRes.durationMs,
    });
    if (!pyRes.ok) {
      allPassed = false;
      if (!asJson) console.error(pyRes.output);
    }
    if (proveGuards) {
      const mut = await runZ3(z3Bin, (src) =>
        src.replace("(or (< secondDiffR 0.75)", "(or (< secondDiffR 0.50)"),
      );
      const guardCaught =
        !mut.ok &&
        mut.failed.some(
          (f) => f.name === "check_5_low_r2_or_smooth_control_spectra_always_blocks",
        );
      results.push({
        model: "PubBugAntiFP:mutation(weaken-spectra-r2)",
        engine: "Z3",
        ok: guardCaught,
        durationMs: mut.durationMs,
        caughtChecks: mut.failed.map((f) => f.name),
      });
      if (!guardCaught) allPassed = false;
    }
  }

  if (asJson) {
    console.log(JSON.stringify({ ok: allPassed, results }, null, 2));
  } else {
    for (const r of results) {
      const mark = r.ok ? "PASS" : "FAIL";
      const detail =
        r.engine === "TLC" && r.distinctStates !== undefined && r.distinctStates !== null
          ? `${r.distinctStates} distinct / ${r.statesGenerated} generated states`
          : r.engine === "TLC" && r.violatedInvariant
            ? `caught ${r.violatedInvariant}`
            : r.engine === "Z3" && r.totalChecks !== undefined
              ? `${r.totalChecks}/15 symbolic obligations proved`
              : r.caughtChecks
                ? `caught ${r.caughtChecks.join(", ")}`
                : "";
      console.log(`[${mark}] ${r.model} (${r.engine}, ${r.durationMs}ms) ${detail}`.trim());
    }
  }

  if (!allPassed) process.exit(1);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
