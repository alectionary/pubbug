import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  computeApparentPower,
  computePowerFactor,
  computePowerEfficiencyPct,
  computeDbFromLinearPower,
  computeDbFromLinearAmplitude,
  computeLinearPowerFromDb,
  computeLinearAmplitudeFromDb,
  computeShannonCapacityBps,
  computeBatteryEnergyDensityWhKg,
  computeCoulombicEfficiencyPct,
  computeCapacityRetentionPct,
  computeRoundTripEfficiencyPct,
  computeReactorYield,
  computeExergyEfficiencyPct,
  computePeclet,
  computeLewis,
  computeReynolds,
  computeReynoldsKinematic,
  computeParallelSpeedup,
  computeParallelEfficiency,
  computeSpaceSavingsPct,
  computeLittlesLawConcurrency,
  computeMacroAverage,
  checkPassAtKMonotonic,
  scanEngEePowerRf,
  scanEngBatteryStorage,
  scanEngChemeReactorBalance,
  scanEngChemeDimensionless,
  scanEngSysPerfScaling,
  scanEngLlmEvalBenchmark,
  scanFieldEeChemeSys,
} = tsReq("../src/lib/forensics/field-ee-cheme-sys.ts");

const { runDeterministicAudit } = tsReq("../src/lib/forensics/audit.ts");

test("Pure Field 17 math helpers satisfy exact EE, Battery, ChemE, Systems, and LLM benchmark identities", () => {
  assert.ok(Math.abs(computeApparentPower(30, 40) - 50) < 1e-12);
  assert.ok(Math.abs(computePowerFactor(30, 50) - 0.6) < 1e-12);
  assert.ok(Number.isNaN(computePowerFactor(30, 0)));
  assert.ok(Math.abs(computePowerEfficiencyPct(92, 100) - 92) < 1e-12);
  assert.ok(Math.abs(computeDbFromLinearPower(100) - 20) < 1e-12);
  assert.ok(Math.abs(computeDbFromLinearAmplitude(100) - 40) < 1e-12);
  assert.ok(Math.abs(computeLinearPowerFromDb(20) - 100) < 1e-12);
  assert.ok(Math.abs(computeLinearAmplitudeFromDb(40) - 100) < 1e-12);
  assert.ok(Math.abs(computeShannonCapacityBps(10e6, 31) - 50e6) < 1e-6);

  assert.ok(Math.abs(computeBatteryEnergyDensityWhKg(200, 3.7) - 740) < 1e-12);
  assert.ok(Math.abs(computeCoulombicEfficiencyPct(180, 200) - 90) < 1e-12);
  assert.ok(Math.abs(computeCapacityRetentionPct(160, 200) - 80) < 1e-12);
  assert.ok(Math.abs(computeRoundTripEfficiencyPct(90, 95) - 85.5) < 1e-12);

  assert.ok(Math.abs(computeReactorYield(0.8, 0.75, false) - 0.6) < 1e-12);
  assert.ok(Math.abs(computeReactorYield(80, 75, true) - 60) < 1e-12);
  assert.ok(Math.abs(computeExergyEfficiencyPct(45, 60) - 75) < 1e-12);

  assert.ok(Math.abs(computePeclet(1000, 7.0) - 7000) < 1e-12);
  assert.ok(Math.abs(computeLewis(14.0, 7.0) - 2.0) < 1e-12);
  assert.ok(Math.abs(computeReynolds(1000, 2.0, 0.05, 0.001) - 100000) < 1e-9);
  assert.ok(Math.abs(computeReynoldsKinematic(2.0, 0.05, 1e-6) - 100000) < 1e-9);

  assert.ok(Math.abs(computeParallelSpeedup(120, 15) - 8) < 1e-12);
  assert.ok(Math.abs(computeParallelEfficiency(6.4, 8, false) - 0.8) < 1e-12);
  assert.ok(Math.abs(computeParallelEfficiency(6.4, 8, true) - 80) < 1e-12);
  assert.ok(Math.abs(computeSpaceSavingsPct(4) - 75) < 1e-12);
  assert.ok(Math.abs(computeLittlesLawConcurrency(200, 0.05) - 10) < 1e-12);

  assert.ok(Math.abs(computeMacroAverage([80, 70, 90, 60]) - 75) < 1e-12);
  assert.equal(checkPassAtKMonotonic([{ k: 1, score: 60 }, { k: 10, score: 80 }]).length, 0);
  assert.equal(checkPassAtKMonotonic([{ k: 1, score: 80 }, { k: 10, score: 72 }]).length, 1);
});

test("1. eng_ee_power_rf: catches AC power triangle, PF > 1, |P| > S, converter efficiency > 100% / P_out/P_in mismatch, 10 vs 20 dB factor errors, and SISO Shannon violations while passing clean harmonics, COP, MIMO, and rounding intervals", () => {
  const badEe = [
    "Table 1. Three-phase AC sinusoidal inverter load measurements.",
    "Case\tActive power (kW)\tReactive power (kvar)\tApparent power (kVA)\tPower factor",
    "L1\t80.0\t60.0\t100.0\t0.80",
    "L2\t80.0\t60.0\t135.0\t0.80",
    "L3\t95.0\t20.0\t85.0\t1.12",
    "",
    "Table 2. DC-DC buck converter efficiency measurements.",
    "Load\tP_in (W)\tP_out (W)\tEfficiency (%)",
    "C1\t100.0\t94.0\t94.0",
    "C2\t100.0\t88.0\t96.5",
    "C3\t100.0\t105.0\t105.0",
    "",
    "Table 3. RF amplifier linear vs dB gain conversion.",
    "Stage\tPower gain (linear)\tPower gain (dB)\tVoltage gain (linear)\tVoltage gain (dB)",
    "S1\t100\t20.0\t10\t20.0",
    "S2\t100\t40.0\t10\t10.0",
    "",
    "Table 4. Single-antenna SISO AWGN channel throughput.",
    "Link\tBandwidth (MHz)\tSNR (dB)\tCapacity (Mbps)",
    "AWGN-1\t10\t15.0\t45.0",
    "AWGN-2\t10\t15.0\t85.0",
  ].join("\n");

  const hits = scanEngEePowerRf(badEe);
  assert.ok(hits.some((h) => /AC power triangle S contradicts.*L2/.test(h.label)));
  assert.ok(hits.some((h) => /Power factor contradicts P \/ S.*L2/.test(h.label)));
  assert.ok(hits.some((h) => /Active power \|P\| exceeds apparent power S.*L3/.test(h.label)));
  assert.ok(hits.some((h) => /AC power factor exceeds unity.*L3/.test(h.label)));
  assert.ok(hits.some((h) => /Power efficiency contradicts P_out \/ P_in.*C2/.test(h.label)));
  assert.ok(hits.some((h) => /Power\/RF efficiency exceeds 100%.*C3/.test(h.label)));
  assert.ok(hits.some((h) => /wrong 10 vs 20 log10 factor.*S2/.test(h.label)));
  assert.ok(hits.some((h) => /Shannon-Hartley limit.*AWGN-2/.test(h.label)));
  assert.ok(hits.every((h) => h.detector === "eng_ee_power_rf"));

  const cleanEe = [
    "Table 1. Non-linear load with harmonic distortion (THD = 28%).",
    "Case\tActive power (kW)\tReactive power (kvar)\tApparent power (kVA)\tPower factor",
    "NL1\t80.0\t60.0\t110.0\t0.727",
    "",
    "Table 2. Rounding-interval check for sinusoidal AC power (1000 W = 1 kW).",
    "Case\tActive power (W)\tReactive power (var)\tApparent power (kVA)\tPF",
    "R1\t800\t600\t1.00\t0.80",
    "",
    "Table 3. Heat pump COP and 4x4 MIMO spatial multiplexing capacity.",
    "System\tCOP\tBandwidth (MHz)\tSNR (dB)\tCapacity (Mbps)",
    "HP-1\t3.85\t-\t-\t-",
    "4x4 MIMO\t-\t10\t15.0\t160.0",
    "",
    "Table 4. RF dBm power levels (not dimensionless dB ratios).",
    "Port\tPower (mW)\tPower (dBm)",
    "P1\t100\t20.0",
  ].join("\n");
  assert.equal(scanEngEePowerRf(cleanEe).length, 0);
});

test("2. eng_battery_storage: catches specific energy E != C*V, CE closure, capacity retention closure, VE*CE mismatch, and EE > 100% while passing cell-level mass dilution and anode half-cell ICE", () => {
  const badBattery = [
    "Table 1. Cathode active-material electrochemical performance of Li-ion battery.",
    "Material\tSpecific capacity (mAh/g)\tAverage voltage (V)\tSpecific energy (Wh/kg)",
    "NMC811\t200.0\t3.80\t760.0",
    "Corrupt-Over\t200.0\t3.80\t920.0",
    "Corrupt-Under\t200.0\t3.80\t540.0",
    "",
    "Table 2. First-cycle charge/discharge capacity and Coulombic efficiency.",
    "Cathode\tCharge capacity (mAh/g)\tDischarge capacity (mAh/g)\tCE (%)",
    "Cat-A\t220.0\t198.0\t90.0",
    "Cat-B\t220.0\t198.0\t78.5",
    "",
    "Table 3. Long-term cycling stability after 500 cycles.",
    "Cell\tInitial capacity (mAh/g)\tFinal capacity (mAh/g)\tCapacity retention (%)",
    "Cell-1\t180.0\t153.0\t85.0",
    "Cell-2\t180.0\t126.0\t82.0",
    "",
    "Table 4. Vanadium redox flow battery round-trip efficiency.",
    "Membrane\tVE (%)\tCE (%)\tRound-trip energy efficiency (%)",
    "Nafion\t88.0\t95.0\t83.6",
    "Bad-VECE\t88.0\t95.0\t92.5",
    "Bad-Over\t95.0\t98.0\t106.4",
  ].join("\n");

  const hits = scanEngBatteryStorage(badBattery);
  assert.ok(hits.some((h) => /energy density exceeds C × V_avg \(Corrupt-Over\)/.test(h.label)));
  assert.ok(hits.some((h) => /energy density contradicts C × V_avg \(Corrupt-Under\)/.test(h.label)));
  assert.ok(hits.some((h) => /Coulombic efficiency contradicts.*Cat-B/.test(h.label)));
  assert.ok(hits.some((h) => /Capacity retention contradicts.*Cell-2/.test(h.label)));
  assert.ok(hits.some((h) => /Energy efficiency contradicts VE × CE.*Bad-VECE/.test(h.label)));
  assert.ok(hits.some((h) => /Round-trip energy efficiency exceeds 100%.*Bad-Over/.test(h.label)));
  assert.ok(hits.every((h) => h.detector === "eng_battery_storage"));

  const cleanBattery = [
    "Table 1. Practical full-cell pouch cell energy density (based on total cell mass including anode and electrolyte).",
    "Cell\tSpecific capacity (mAh/g)\tAverage voltage (V)\tSpecific energy (Wh/kg)",
    "Pouch-1\t200.0\t3.80\t310.0",
    "",
    "Table 2. Graphite anode half-cell initial lithiation (discharge) and delithiation (charge).",
    "Anode\tCharge capacity (mAh/g)\tDischarge capacity (mAh/g)\tICE (%)",
    "Gr-1\t342.0\t380.0\t90.0",
    "",
    "Table 3. Cycling retention calculated relative to 2nd cycle after activation.",
    "Cell\tInitial capacity (mAh/g)\tFinal capacity (mAh/g)\tCapacity retention (%)",
    "Act-1\t150.0\t162.0\t94.0",
  ].join("\n");
  assert.equal(scanEngBatteryStorage(cleanBattery).length, 0);
});

test("3. eng_cheme_reactor_balance: catches Y != X*S, Y > X, composition sum errors, HX effectiveness > 1, and exergy efficiency > 100% / replay mismatch while passing clean streams and non-molar STY", () => {
  const badCheme = [
    "Table 1. Catalytic hydrogenation reactor performance (molar basis).",
    "Catalyst\tConversion (%)\tSelectivity (%)\tYield (%)",
    "Cat-1\t80.0\t75.0\t60.0",
    "Cat-2\t80.0\t75.0\t72.0",
    "Cat-3\t60.0\t90.0\t68.0",
    "",
    "Table 2. Syngas reactor effluent molar composition.",
    "Species\tFeed (mol%)\tProduct (mol%)",
    "H2\t40.0\t35.0",
    "CO\t30.0\t25.0",
    "CO2\t20.0\t20.0",
    "CH4\t10.0\t10.0",
    "Total\t100.0\t100.0",
    "",
    "Table 3. Counterflow heat exchanger and exergy analysis.",
    "Case\tEffectiveness (ε)\tExergy in (kW)\tExergy out (kW)\tExergy efficiency (%)",
    "HX-1\t0.82\t100.0\t68.0\t68.0",
    "HX-2\t1.14\t100.0\t70.0\t85.0",
    "HX-3\t0.75\t100.0\t108.0\t108.0",
  ].join("\n");

  const hits = scanEngChemeReactorBalance(badCheme);
  assert.ok(hits.some((h) => /Reactor yield contradicts X · S.*Cat-2/.test(h.label)));
  assert.ok(hits.some((h) => /Reactor yield exceeds conversion Y > X.*Cat-3/.test(h.label)));
  assert.ok(hits.some((h) => /Composition column sum contradicts printed Total.*Product/.test(h.label)));
  assert.ok(hits.some((h) => /Heat-exchanger effectiveness outside \[0, 1\].*HX-2/.test(h.label)));
  assert.ok(hits.some((h) => /Exergy efficiency contradicts Ex_out \/ Ex_in.*HX-2/.test(h.label)));
  assert.ok(hits.some((h) => /Second-law \/ exergy efficiency outside \[0, 100%\].*HX-3/.test(h.label)));
  assert.ok(hits.every((h) => h.detector === "eng_cheme_reactor_balance"));

  const cleanCheme = [
    "Table 1. Catalytic reaction using fractional conversion and percentage yield.",
    "Run\tConversion\tSelectivity\tYield (%)",
    "R1\t0.80\t0.75\t60.0",
    "R2\t0.50\t0.66\t33.0",
    "",
    "Table 2. Membrane gas separation with ideal selectivity factor.",
    "Membrane\tCO2/N2 selectivity\tSpace-time yield (g/kg/h)",
    "M1\t42.5\t185.0",
    "",
    "Table 3. Major components of pyrolysis gas (partial species list).",
    "Species\tEffluent (mol%)",
    "H2\t32.0",
    "CO\t28.0",
    "CH4\t18.0",
  ].join("\n");
  assert.equal(scanEngChemeReactorBalance(cleanCheme).length, 0);
});

test("4. eng_cheme_dimensionless: catches Pe != Re*Pr/Sc, Le != Sc/Pr, and Re != rho*v*D/mu with SI unit conversions while passing unitless-property tables, non-Newtonian Re, and clean rounding", () => {
  const badDim = [
    "Table 1. Convective heat and mass transfer dimensionless groups in pipe flow.",
    "Case\tRe\tPr\tSc\tPe_th\tPe_m\tLe",
    "C1\t1000\t7.0\t14.0\t7000\t14000\t2.00",
    "C2\t1000\t7.0\t14.0\t4500\t14000\t3.50",
    "",
    "Table 2. Pipe flow Reynolds number from fluid properties (mixed metric units).",
    "Run\tDensity (g/cm3)\tVelocity (cm/s)\tDiameter (mm)\tViscosity (mPa·s)\tRe",
    "W1\t1.00\t200\t50\t1.00\t100000",
    "W2\t1.00\t200\t50\t1.00\t15000",
    "",
    "Table 3. Kinematic viscosity pipe flow check.",
    "Run\tVelocity (m/s)\tDiameter (cm)\tKinematic viscosity (cSt)\tRe",
    "K1\t2.0\t5.0\t1.0\t100000",
    "K2\t2.0\t5.0\t1.0\t40000",
  ].join("\n");

  const hits = scanEngChemeDimensionless(badDim);
  assert.ok(hits.some((h) => /Péclet number contradicts Re · Pr \(C2\)/.test(h.label)));
  assert.ok(hits.some((h) => /Lewis number contradicts Sc \/ Pr \(C2\)/.test(h.label)));
  assert.ok(hits.some((h) => /Reynolds number contradicts ρ·v·D \/ μ \(W2\)/.test(h.label)));
  assert.ok(hits.some((h) => /Reynolds number contradicts v·D \/ ν \(K2\)/.test(h.label)));
  assert.ok(hits.every((h) => h.detector === "eng_cheme_dimensionless"));

  const cleanDim = [
    "Table 1. Non-Newtonian power-law fluid generalized Reynolds number.",
    "Run\tDensity (kg/m3)\tVelocity (m/s)\tDiameter (m)\tViscosity (Pa·s)\tRe",
    "NN1\t1000\t2.0\t0.05\t0.01\t4200",
    "",
    "Table 2. Pipe flow table with unspecified velocity/viscosity units (must skip).",
    "Run\tDensity\tVelocity\tDiameter\tViscosity\tRe",
    "U1\t1.0\t2.0\t5.0\t1.0\t9999",
    "",
    "Table 3. Rounding-interval clean Pe and Le.",
    "Case\tRe\tPr\tSc\tPe\tLe",
    "R1\t120\t7.0\t14.0\t840\t2.0",
  ].join("\n");
  assert.equal(scanEngChemeDimensionless(cleanDim).length, 0);
});

test("5. eng_sys_perf_scaling: catches Ep != Sp/P, Sp != T1/Tp, negative speedup, compression Savings% != (1 - 1/CR)*100%, and Little's Law L != lambda*W while permitting superlinear speedup, relative baseline scaling, inverse CR, and p99 tail latency", () => {
  const badSys = [
    "Table 1. Strong scaling benchmark on MPI cluster.",
    "Cores\tRuntime (s)\tSpeedup\tParallel efficiency (%)",
    "1\t100.0\t1.00\t100.0",
    "4\t25.0\t4.00\t100.0",
    "8\t12.5\t6.00\t95.0",
    "16\t8.0\t-2.00\t78.1",
    "",
    "Table 2. Lossless codec compression ratio and space savings.",
    "Codec\tCompression ratio\tSpace savings (%)",
    "Zstd\t4.0x\t75.0",
    "BadCodec\t4.0:1\t60.0",
    "OverCodec\t5.0\t105.0",
    "",
    "Table 3. Web service queueing performance (Little's Law).",
    "Service\tThroughput (req/s)\tMean latency (ms)\tConcurrency",
    "API-1\t500\t20.0\t10.0",
    "API-2\t500\t20.0\t35.0",
  ].join("\n");

  const hits = scanEngSysPerfScaling(badSys);
  assert.ok(hits.some((h) => /Parallel efficiency contradicts S_p \/ P.*8/.test(h.label)));
  assert.ok(hits.some((h) => /Parallel speedup contradicts T_1 \/ T_p.*8/.test(h.label)));
  assert.ok(hits.some((h) => /Impossible non-positive speedup.*16/.test(h.label)));
  assert.ok(hits.some((h) => /Space savings contradicts compression ratio.*BadCodec/.test(h.label)));
  assert.ok(hits.some((h) => /Compression space savings exceeds 100%.*OverCodec/.test(h.label)));
  assert.ok(hits.some((h) => /Concurrency contradicts Little's Law.*API-2/.test(h.label)));
  assert.ok(hits.every((h) => h.detector === "eng_sys_perf_scaling"));

  const cleanSys = [
    "Table 1. Superlinear cache-effect strong scaling (E_p > 100% is valid when S_p/P matches!).",
    "Cores\tRuntime (s)\tSpeedup\tParallel efficiency (%)",
    "1\t100.0\t1.00\t100.0",
    "4\t22.0\t4.55\t113.6",
    "",
    "Table 2. Strong scaling relative to P_0 = 4 baseline.",
    "Nodes\tRuntime (s)\tSpeedup\tParallel efficiency (%)",
    "4\t80.0\t1.00\t100.0",
    "8\t42.1\t1.90\t95.0",
    "",
    "Table 3. Inverse compression ratio convention (Compressed / Original).",
    "Codec\tCompression ratio\tSpace savings (%)",
    "Inv1\t0.25\t75.0",
    "Inv2\t20%\t80.0",
    "",
    "Table 4. Tail p99 latency (Little's Law does not apply to tail percentiles).",
    "Service\tThroughput (QPS)\tp99 latency (ms)\tConcurrency",
    "S1\t1000\t50.0\t12.0",
  ].join("\n");
  assert.equal(scanEngSysPerfScaling(cleanSys).length, 0);
});

test("6. eng_llm_eval_benchmark: catches macro-average mismatches, pass@k monotonicity violations, and >100% eval scores while passing weighted averages, rounding intervals, MME/MT-Bench, and separate-benchmark pass@k", () => {
  const badLlm = [
    "Table 1. Large language model evaluation across standard benchmarks (%).",
    "Model\tMMLU\tGSM8K\tHumanEval\tBBH\tARC-C\tHellaSwag\tAverage",
    "Model-A\t80.0\t70.0\t60.0\t75.0\t85.0\t90.0\t76.7",
    "Model-B\t80.0\t70.0\t60.0\t75.0\t85.0\t90.0\t82.4",
    "Model-C\t104.5\t70.0\t60.0\t75.0\t85.0\t90.0\t80.8",
    "",
    "Table 2. Code generation pass@k performance on HumanEval.",
    "Model\tpass@1\tpass@10\tpass@100",
    "Code-OK\t62.5\t78.0\t91.2",
    "Code-Bad\t74.0\t68.5\t89.0",
    "",
    "Table 3. Machine translation BLEU and ROUGE-L evaluation.",
    "System\tBLEU-4\tROUGE-L\tExact Match",
    "MT-Bad\t108.2\t54.0\t62.0",
  ].join("\n");

  const hits = scanEngLlmEvalBenchmark(badLlm);
  assert.ok(hits.some((h) => /Benchmark macro-average contradicts task mean \(Model-B\)/.test(h.label)));
  assert.ok(hits.some((h) => /Out-of-range eval score in MMLU \(Model-C\)/.test(h.label)));
  assert.ok(hits.some((h) => /pass@1 exceeds pass@10 \(Code-Bad\)/.test(h.label)));
  assert.ok(hits.some((h) => /Out-of-range eval score in BLEU-4 \(MT-Bad\)/.test(h.label)));
  assert.ok(hits.every((h) => h.detector === "eng_llm_eval_benchmark"));

  const cleanLlm = [
    "Table 1. Weighted average benchmark leaderboard (weighted by task size).",
    "Model\tMMLU\tGSM8K\tHumanEval\tARC-C\tAverage",
    "W-Model\t80.0\t70.0\t60.0\t90.0\t81.5",
    "",
    "Table 2. Separate HumanEval and MBPP pass@k columns (must not cross-compare).",
    "Model\tHumanEval pass@1\tHumanEval pass@10\tMBPP pass@1\tMBPP pass@10",
    "Coder\t78.0\t88.0\t64.0\t74.0",
    "",
    "Table 3. VLM evaluation including MME (max 2800) and MT-Bench (max 10).",
    "Model\tMME\tMT-Bench\tMMMU\tMathVista",
    "VLM-1\t2150.4\t8.6\t64.2\t61.8",
    "",
    "Table 4. Exact rounding-interval clean macro-average (76.666... rounds to 76.7).",
    "Model\tMMLU\tGSM8K\tBBH\tAvg.",
    "Rnd-1\t80.0\t75.0\t75.0\t76.7",
  ].join("\n");
  assert.equal(scanEngLlmEvalBenchmark(cleanLlm).length, 0);
});

test("Mutation recall: 0% FP on 18 clean baselines and 100% recall across 18 synthetic mutations spanning all 6 Field 17 detectors", () => {
  const pairs = [
    {
      detector: "eng_ee_power_rf",
      clean: "Sinusoidal AC power circuit.\nLoad\tActive power (kW)\tReactive power (kvar)\tApparent power (kVA)\tPF\nL1\t60.0\t80.0\t100.0\t0.60",
      mutated: "Sinusoidal AC power circuit.\nLoad\tActive power (kW)\tReactive power (kvar)\tApparent power (kVA)\tPF\nL1\t60.0\t80.0\t125.0\t0.60",
    },
    {
      detector: "eng_ee_power_rf",
      clean: "RF power amplifier measurements.\nAmp\tPower gain (linear)\tPower gain (dB)\nA1\t100\t20.0",
      mutated: "RF power amplifier measurements.\nAmp\tPower gain (linear)\tPower gain (dB)\nA1\t100\t40.0",
    },
    {
      detector: "eng_ee_power_rf",
      clean: "SISO AWGN link capacity.\nLink\tBandwidth (MHz)\tSNR (dB)\tCapacity (Mbps)\nL1\t20\t10.0\t60.0",
      mutated: "SISO AWGN link capacity.\nLink\tBandwidth (MHz)\tSNR (dB)\tCapacity (Mbps)\nL1\t20\t10.0\t110.0",
    },
    {
      detector: "eng_battery_storage",
      clean: "Li-ion battery cathode performance.\nSample\tSpecific capacity (mAh/g)\tAverage voltage (V)\tSpecific energy (Wh/kg)\nS1\t180\t3.70\t666",
      mutated: "Li-ion battery cathode performance.\nSample\tSpecific capacity (mAh/g)\tAverage voltage (V)\tSpecific energy (Wh/kg)\nS1\t180\t3.70\t840",
    },
    {
      detector: "eng_battery_storage",
      clean: "Lithium battery cycling.\nCell\tCharge capacity (mAh/g)\tDischarge capacity (mAh/g)\tCE (%)\nC1\t200\t190\t95.0",
      mutated: "Lithium battery cycling.\nCell\tCharge capacity (mAh/g)\tDischarge capacity (mAh/g)\tCE (%)\nC1\t200\t190\t84.0",
    },
    {
      detector: "eng_battery_storage",
      clean: "Energy storage battery cycling.\nCell\tInitial capacity (mAh/g)\tFinal capacity (mAh/g)\tCapacity retention (%)\nC1\t250\t200\t80.0",
      mutated: "Energy storage battery cycling.\nCell\tInitial capacity (mAh/g)\tFinal capacity (mAh/g)\tCapacity retention (%)\nC1\t250\t200\t92.0",
    },
    {
      detector: "eng_cheme_reactor_balance",
      clean: "Catalytic reactor test.\nRun\tConversion (%)\tSelectivity (%)\tYield (%)\nR1\t70.0\t80.0\t56.0",
      mutated: "Catalytic reactor test.\nRun\tConversion (%)\tSelectivity (%)\tYield (%)\nR1\t70.0\t80.0\t68.0",
    },
    {
      detector: "eng_cheme_reactor_balance",
      clean: "Syngas reactor feed composition.\nSpecies\tFeed (mol%)\nH2\t50.0\nCO\t30.0\nCO2\t20.0\nTotal\t100.0",
      mutated: "Syngas reactor feed composition.\nSpecies\tFeed (mol%)\nH2\t50.0\nCO\t30.0\nCO2\t35.0\nTotal\t100.0",
    },
    {
      detector: "eng_cheme_reactor_balance",
      clean: "Shell-and-tube heat exchanger performance.\nCase\tEffectiveness (ε)\tExergy efficiency (%)\nE1\t0.85\t62.0",
      mutated: "Shell-and-tube heat exchanger performance.\nCase\tEffectiveness (ε)\tExergy efficiency (%)\nE1\t1.18\t62.0",
    },
    {
      detector: "eng_cheme_dimensionless",
      clean: "Convective heat transfer dimensionless numbers.\nRun\tRe\tPr\tPe\nR1\t500\t6.0\t3000",
      mutated: "Convective heat transfer dimensionless numbers.\nRun\tRe\tPr\tPe\nR1\t500\t6.0\t1800",
    },
    {
      detector: "eng_cheme_dimensionless",
      clean: "Mass transfer dimensionless numbers.\nRun\tPr\tSc\tLe\nR1\t0.70\t1.40\t2.00",
      mutated: "Mass transfer dimensionless numbers.\nRun\tPr\tSc\tLe\nR1\t0.70\t1.40\t3.20",
    },
    {
      detector: "eng_cheme_dimensionless",
      clean: "Pipe flow Reynolds number verification.\nRun\tDensity (kg/m3)\tVelocity (m/s)\tDiameter (m)\tViscosity (Pa·s)\tRe\nR1\t1000\t1.5\t0.02\t0.001\t30000",
      mutated: "Pipe flow Reynolds number verification.\nRun\tDensity (kg/m3)\tVelocity (m/s)\tDiameter (m)\tViscosity (Pa·s)\tRe\nR1\t1000\t1.5\t0.02\t0.001\t12000",
    },
    {
      detector: "eng_sys_perf_scaling",
      clean: "MPI parallel strong scaling.\nCores\tRuntime (s)\tSpeedup\tParallel efficiency (%)\n1\t80.0\t1.00\t100.0\n8\t12.5\t6.40\t80.0",
      mutated: "MPI parallel strong scaling.\nCores\tRuntime (s)\tSpeedup\tParallel efficiency (%)\n1\t80.0\t1.00\t100.0\n8\t12.5\t6.40\t92.0",
    },
    {
      detector: "eng_sys_perf_scaling",
      clean: "Data compression evaluation.\nCodec\tCompression ratio\tSpace savings (%)\nC1\t5.0\t80.0",
      mutated: "Data compression evaluation.\nCodec\tCompression ratio\tSpace savings (%)\nC1\t5.0\t65.0",
    },
    {
      detector: "eng_sys_perf_scaling",
      clean: "Queueing Little's Law latency and throughput.\nRun\tThroughput (QPS)\tMean latency (ms)\tConcurrency\nQ1\t400\t25.0\t10.0",
      mutated: "Queueing Little's Law latency and throughput.\nRun\tThroughput (QPS)\tMean latency (ms)\tConcurrency\nQ1\t400\t25.0\t28.0",
    },
    {
      detector: "eng_llm_eval_benchmark",
      clean: "LLM benchmark summary.\nModel\tMMLU\tGSM8K\tHumanEval\tBBH\tAverage\nM1\t80.0\t76.0\t64.0\t72.0\t73.0",
      mutated: "LLM benchmark summary.\nModel\tMMLU\tGSM8K\tHumanEval\tBBH\tAverage\nM1\t80.0\t76.0\t64.0\t72.0\t78.5",
    },
    {
      detector: "eng_llm_eval_benchmark",
      clean: "HumanEval code generation pass@k.\nModel\tpass@1\tpass@10\nM1\t65.0\t82.0",
      mutated: "HumanEval code generation pass@k.\nModel\tpass@1\tpass@10\nM1\t82.0\t65.0",
    },
    {
      detector: "eng_llm_eval_benchmark",
      clean: "NLP benchmark evaluation.\nModel\tBLEU-4\tROUGE-L\nM1\t42.5\t58.0",
      mutated: "NLP benchmark evaluation.\nModel\tBLEU-4\tROUGE-L\nM1\t106.5\t58.0",
    },
  ];

  let detected = 0;
  for (const p of pairs) {
    const cleanHits = scanFieldEeChemeSys(p.clean);
    assert.equal(cleanHits.length, 0, `Unexpected clean FP on ${p.detector}: ${JSON.stringify(cleanHits)}`);
    const mutHits = scanFieldEeChemeSys(p.mutated);
    if (mutHits.some((h) => h.detector === p.detector)) detected++;
  }
  assert.equal(detected, pairs.length);
});

test("Inline prose, Markdown tables, vertical benchmark averages, exhaustive composition under-sum, and ±0.5 ULP rounding boundary controls", () => {
  const inlineBad = [
    "The three-phase inverter operated at a power factor of 1.15 with inverter efficiency of 104.2%.",
    "The amplifier achieved a power gain of 100 (40 dB) and a voltage gain of 10 (10 dB).",
    "The lithium-ion storage system achieved a round-trip energy efficiency of 107.8%.",
    "The catalytic reactor gave conversion of 60%, selectivity of 80%, and yield of 65%, while heat exchanger effectiveness of 1.12 and exergy efficiency of 105.0% were recorded.",
    "On HumanEval, CodeModel-X achieved pass@1 = 76.0% and pass@10 = 64.0%, with MMLU score of 103.5%.",
  ].join("\n");

  const inlineHits = scanFieldEeChemeSys(inlineBad);
  assert.ok(inlineHits.some((h) => h.detector === "eng_ee_power_rf" && /power factor exceeds unity/.test(h.label)));
  assert.ok(inlineHits.some((h) => h.detector === "eng_ee_power_rf" && /efficiency exceeds 100%/.test(h.label)));
  assert.ok(inlineHits.some((h) => h.detector === "eng_ee_power_rf" && /power linear-to-dB/.test(h.label)));
  assert.ok(inlineHits.some((h) => h.detector === "eng_ee_power_rf" && /amplitude linear-to-dB/.test(h.label)));
  assert.ok(inlineHits.some((h) => h.detector === "eng_battery_storage" && /round-trip energy efficiency/.test(h.label)));
  assert.ok(inlineHits.some((h) => h.detector === "eng_cheme_reactor_balance" && /yield contradicts X · S/.test(h.label)));
  assert.ok(inlineHits.some((h) => h.detector === "eng_cheme_reactor_balance" && /heat-exchanger effectiveness/.test(h.label)));
  assert.ok(inlineHits.some((h) => h.detector === "eng_cheme_reactor_balance" && /exergy \/ second-law efficiency/.test(h.label)));
  assert.ok(inlineHits.some((h) => h.detector === "eng_llm_eval_benchmark" && /pass@1 exceeds pass@10/.test(h.label)));
  assert.ok(inlineHits.some((h) => h.detector === "eng_llm_eval_benchmark" && /MMLU evaluation score exceeds 100%/.test(h.label)));

  const mdAndVertical = [
    "Table 1. Exhaustive product gas composition (mol%).",
    "| Species | Outlet (mol%) |",
    "| --- | --- |",
    "| H2 | 40.0 |",
    "| CO | 30.0 |",
    "| Others | 10.0 |",
    "",
    "Table 2. Transposed LLM benchmark leaderboard.",
    "Benchmark\tModel-Clean\tModel-Corrupt",
    "MMLU\t80.0\t80.0",
    "GSM8K\t70.0\t70.0",
    "HumanEval\t60.0\t60.0",
    "BBH\t70.0\t70.0",
    "Average\t70.0\t75.2",
  ].join("\n");
  const mvHits = scanFieldEeChemeSys(mdAndVertical);
  assert.ok(mvHits.some((h) => h.detector === "eng_cheme_reactor_balance" && /sum below 100%/.test(h.label)));
  assert.ok(mvHits.some((h) => h.detector === "eng_llm_eval_benchmark" && /Model-Corrupt/.test(h.label)));
  assert.equal(mvHits.some((h) => /Model-Clean/.test(h.label)), false);

  const roundingBoundaryClean = [
    "Table 1. Coarse 1-decimal rounding boundary checks across all domains.",
    "Case\tActive power (kW)\tReactive power (kvar)\tApparent power (kVA)\tPF",
    "B1\t1.0\t1.0\t1.4\t0.71",
    "",
    "Table 2. Battery retention and CE with integer rounding (±0.5 ULP).",
    "Cell\tInitial capacity (mAh/g)\tFinal capacity (mAh/g)\tCapacity retention (%)",
    "B2\t100\t80\t80",
    "",
    "Table 3. ChemE reactor conversion/selectivity/yield at coarse integer rounding.",
    "Run\tConversion (%)\tSelectivity (%)\tYield (%)",
    "B3\t33\t33\t11",
    "",
    "Table 4. Little's Law with kQPS and microseconds unit conversion.",
    "Run\tThroughput (kQPS)\tMean latency (us)\tConcurrency",
    "B4\t50\t200\t10.0",
    "",
    "Table 5. LLM benchmark with coarse 0-decimal rounding (mean of 70, 71, 71 = 70.67 -> 71).",
    "Model\tMMLU\tGSM8K\tBBH\tAverage",
    "B5\t70\t71\t71\t71",
  ].join("\n");
  assert.equal(scanFieldEeChemeSys(roundingBoundaryClean).length, 0);
});

test("End-to-end audit.ts wiring runs field_ee_cheme_sys cleanly and preserves /audit EXAMPLE_TEXT (0 new findings, 2 total leads)", async () => {
  const EXAMPLE_TEXT =
    "Example only. For the 12 students, M = 3.43, n = 12. The test gave t(28) = 1.20, p = .004.";
  const exReport = await runDeterministicAudit(EXAMPLE_TEXT);
  const newOnEx = exReport.advancedChecks.filter((f) =>
    [
      "eng_ee_power_rf",
      "eng_battery_storage",
      "eng_cheme_reactor_balance",
      "eng_cheme_dimensionless",
      "eng_sys_perf_scaling",
      "eng_llm_eval_benchmark",
    ].includes(f.detector),
  );
  assert.equal(newOnEx.length, 0);
  assert.equal(exReport.totalFlags, 2);

  const llmText = [
    "LLM evaluation results across standard benchmarks.",
    "Model\tMMLU\tGSM8K\tHumanEval\tBBH\tAverage",
    "LLM-X\t80.0\t70.0\t60.0\t70.0\t79.5",
  ].join("\n");
  const report = await runDeterministicAudit(llmText);
  assert.ok(report.advancedChecks.some((f) => f.detector === "eng_llm_eval_benchmark"));
});

test("field-ee-cheme-sys.ts: pure MIT TypeScript with zero external imports and zero inline comments", () => {
  const filePath = path.resolve(
    import.meta.dirname,
    "..",
    "src",
    "lib",
    "forensics",
    "field-ee-cheme-sys.ts",
  );
  const src = fs.readFileSync(filePath, "utf8");
  const imports = [...src.matchAll(/^\s*import\s+[\s\S]*?from\s+["']([^"']+)["']/gm)].map(
    (m) => m[1] ?? "",
  );
  assert.ok(imports.every((spec) => spec.startsWith(".")));
  const stripped = src.replace(/\/(?:\\.|[^/\n\\])+\/[gimsuy]*/g, "");
  assert.equal(/\/\//.test(stripped), false);
  assert.equal(/\/\*/.test(stripped), false);
});
