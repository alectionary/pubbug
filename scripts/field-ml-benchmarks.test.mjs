import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { require as tsReq } from "./load-engine.mjs";

const {
  computeDiceFromIou,
  computeIouFromDice,
  computeMccFromRates,
  computeGMean,
  computeFBeta,
  computeBalancedAccuracy,
  computeMseFromRmse,
  computeRmseFromMse,
  computePsnrFromMse,
  computePerplexityFromNll,
  computeFpsFromLatencyMs,
  computeBinaryConfusionMetrics,
  computeMulticlassConfusionMetrics,
  scanMlSegmentationOverlap,
  scanMlMccGmeanFbeta,
  scanMlMulticlassAveraging,
  scanMlRegressionMetrics,
  scanMlVisionLmBenchmarks,
  scanMlConfusionMatrix,
  scanFieldMlBenchmarks,
} = tsReq("../src/lib/forensics/field-ml-benchmarks.ts");
const {
  scanMlMetrics,
  scanSymmetricCiMidpoint,
  scanRegressionCi,
} = tsReq("../src/lib/forensics/advanced.ts");
const { runDeterministicAudit } = tsReq("../src/lib/forensics/audit.ts");

test("Pure ML benchmark math helpers satisfy Powers, Chicco, Flach, Hand, and CV/NLP identities", () => {
  assert.ok(Math.abs(computeDiceFromIou(0.75) - 1.5 / 1.75) < 1e-9);
  assert.ok(Math.abs(computeIouFromDice(computeDiceFromIou(0.68)) - 0.68) < 1e-9);

  const cm = computeBinaryConfusionMetrics(80, 10, 90, 20);
  assert.equal(cm.n, 200);
  assert.ok(Math.abs(cm.accuracy - 0.85) < 1e-9);
  assert.ok(Math.abs(cm.sensitivity - 0.8) < 1e-9);
  assert.ok(Math.abs(cm.specificity - 0.9) < 1e-9);
  assert.ok(Math.abs(cm.precision - 80 / 90) < 1e-9);
  assert.ok(Math.abs(cm.npv - 90 / 110) < 1e-9);
  const mccFromRates = computeMccFromRates(
    cm.sensitivity,
    cm.specificity,
    cm.precision,
    cm.npv,
  );
  assert.ok(Math.abs(mccFromRates - cm.mcc) < 1e-9);

  assert.ok(Math.abs(computeGMean(0.81, 0.64) - 0.72) < 1e-9);
  assert.ok(Math.abs(computeFBeta(0.8, 0.6, 2) - (5 * 0.48) / (4 * 0.8 + 0.6)) < 1e-9);
  assert.ok(Math.abs(computeBalancedAccuracy(0.82, 0.94) - 0.88) < 1e-9);
  assert.ok(Math.abs(computeMseFromRmse(2.5) - 6.25) < 1e-9);
  assert.ok(Math.abs(computeRmseFromMse(6.25) - 2.5) < 1e-9);
  assert.ok(Math.abs(computePsnrFromMse(255 * 255 / 1000, 255) - 30) < 1e-9);
  assert.ok(Math.abs(computePerplexityFromNll(Math.log(15), "e") - 15) < 1e-9);
  assert.ok(Math.abs(computePerplexityFromNll(4, "2") - 16) < 1e-9);
  assert.ok(Math.abs(computeFpsFromLatencyMs(20) - 50) < 1e-9);

  const mc = computeMulticlassConfusionMetrics([
    [40, 5, 5],
    [3, 42, 5],
    [2, 8, 40],
  ]);
  assert.equal(mc.n, 150);
  assert.ok(Math.abs(mc.accuracy - 122 / 150) < 1e-9);
});

test("ml_segmentation_overlap: catches IoU > Dice and Dice > 2*IoU/(1+IoU) while allowing valid Jensen-averaged mDice/mIoU", () => {
  const badSeg = [
    "Table 2. Medical image segmentation benchmark",
    "Model\tDice\tIoU",
    "UNet-A\t0.810\t0.860",
    "UNet-B\t0.920\t0.780",
  ].join("\n");
  const hits = scanMlSegmentationOverlap(badSeg);
  assert.equal(hits.length, 2);
  assert.ok(hits.every((h) => h.detector === "ml_segmentation_overlap"));
  assert.ok(hits.some((h) => /IoU exceeds Dice/.test(h.label)));
  assert.ok(hits.some((h) => /Jensen upper bound/.test(h.label)));

  const cleanSeg = [
    "Table 2. Multi-class segmentation averages (mDice and mIoU)",
    "Model\tmDice (%)\tmIoU (%)",
    "ExactBinary\t80.00\t66.67",
    "JensenAveraged\t70.00\t57.58",
  ].join("\n");
  assert.equal(scanMlSegmentationOverlap(cleanSeg).length, 0);
});

test("ml_mcc_gmean_fbeta: catches out-of-bounds MCC, 4-rate MCC closure contradiction, G-Mean > sqrt(Sens*Spec), F2 bound, and prose balanced accuracy", () => {
  const badTbl = [
    "Table 3. Binary classification performance on held-out test set",
    "Model\tSensitivity\tSpecificity\tPPV\tNPV\tMCC\tG-Mean\tF2-score",
    "BadMccOob\t0.80\t0.90\t0.89\t0.82\t1.24\t0.85\t0.82",
    "BadMcc4Rate\t0.80\t0.90\t0.89\t0.82\t0.32\t0.85\t0.82",
    "BadGMean\t0.70\t0.80\t0.78\t0.73\t0.50\t0.86\t0.71",
    "BadF2\t0.60\t0.85\t0.80\t0.68\t0.46\t0.71\t0.79",
  ].join("\n");
  const hits = scanMlMccGmeanFbeta(badTbl);
  assert.ok(hits.some((h) => /outside \[-1, 1\]/.test(h.label)));
  assert.ok(hits.some((h) => /contradicts Sens\/Spec\/PPV\/NPV/.test(h.label)));
  assert.ok(hits.some((h) => /G-Mean exceeds/.test(h.label)));
  assert.ok(hits.some((h) => /F2 exceeds/.test(h.label)));

  const badProse =
    "On the binary test cohort, the classifier achieved sensitivity of 82.0%, specificity of 90.0%, and balanced accuracy of 92.5%.";
  const proseHits = scanMlMccGmeanFbeta(badProse);
  assert.equal(proseHits.length, 1);
  assert.ok(/balanced accuracy/i.test(proseHits[0].label));

  const cleanTbl = [
    "Table 3. Binary classification performance",
    "Model\tSensitivity\tSpecificity\tPPV\tNPV\tMCC\tG-Mean\tF2-score",
    "Clean\t0.800\t0.900\t0.889\t0.818\t0.704\t0.849\t0.816",
  ].join("\n");
  assert.equal(scanMlMccGmeanFbeta(cleanTbl).length, 0);
});

test("ml_multiclass_averaging: catches macro/weighted avg replay errors, support sum mismatch, and single-label micro mismatch", () => {
  const badReport = [
    "Table 4. Multi-class classification report",
    "Class\tPrecision\tRecall\tF1-score\tSupport",
    "Normal\t0.90\t0.80\t0.85\t100",
    "Mild\t0.70\t0.80\t0.75\t50",
    "Severe\t0.80\t0.80\t0.80\t50",
    "Macro avg\t0.92\t0.80\t0.80\t200",
    "Weighted avg\t0.83\t0.80\t0.65\t210",
  ].join("\n");
  const hits = scanMlMulticlassAveraging(badReport);
  assert.ok(hits.some((h) => /Macro Precision/.test(h.label)));
  assert.ok(hits.some((h) => /total support contradicts/.test(h.label)));

  const badMicro = [
    "Table 5. Single-label multi-class evaluation",
    "Model\tMicro-Precision\tMicro-Recall\tMicro-F1",
    "CNN\t0.850\t0.710\t0.900",
  ].join("\n");
  const microHits = scanMlMulticlassAveraging(badMicro);
  assert.ok(microHits.some((h) => /Micro-F1 contradicts/.test(h.label)));
  assert.ok(microHits.some((h) => /Single-label Micro-Precision/.test(h.label)));

  const cleanReport = [
    "Table 4. Multi-class classification report",
    "Class\tPrecision\tRecall\tF1-score\tSupport",
    "Normal\t0.90\t0.80\t0.85\t100",
    "Mild\t0.70\t0.80\t0.75\t50",
    "Severe\t0.80\t0.80\t0.80\t50",
    "Accuracy\t\t\t0.80\t200",
    "Macro avg\t0.80\t0.80\t0.80\t200",
    "Weighted avg\t0.83\t0.80\t0.81\t200",
  ].join("\n");
  assert.equal(scanMlMulticlassAveraging(cleanReport).length, 0);
});

test("ml_regression_metrics: catches RMSE < MAE, MSE < RMSE^2, and R^2 > 1 while skipping PLS-SEM and relative errors", () => {
  const badReg = [
    "Table 2. Deep learning regression error metrics",
    "Model\tMSE\tRMSE\tMAE\tR2",
    "XGBoost\t4.00\t2.00\t2.60\t0.88",
    "LSTM\t1.50\t2.00\t1.40\t1.15",
  ].join("\n");
  const hits = scanMlRegressionMetrics(badReg);
  assert.ok(hits.some((h) => /RMSE < MAE/.test(h.label)));
  assert.ok(hits.some((h) => /MSE < RMSE/.test(h.label)));
  assert.ok(hits.some((h) => /R² exceeds/.test(h.label)));

  const cleanReg = [
    "Table 2. Regression error metrics",
    "Model\tMSE\tRMSE\tMAE\tR2",
    "RF\t6.25\t2.50\t1.95\t0.89",
  ].join("\n");
  assert.equal(scanMlRegressionMetrics(cleanReg).length, 0);
});

test("ml_vision_lm_benchmarks: catches impossible SSIM, PSNR/MSE, Perplexity/NLL, and FPS/latency mismatches", () => {
  const badVis = [
    "Table 3. 8-bit image denoising reconstruction benchmark (MAX = 255)",
    "Method\tMSE\tPSNR (dB)\tSSIM",
    "DnCNN\t100.0\t21.00\t1.14",
  ].join("\n");
  const vHits = scanMlVisionLmBenchmarks(badVis);
  assert.ok(vHits.some((h) => /SSIM outside/.test(h.label)));
  assert.ok(vHits.some((h) => /PSNR/.test(h.label)));

  const badLm = [
    "Table 4. Language model perplexity on WikiText-103",
    "Model\tNLL\tPerplexity",
    "SmallLM\t3.00\t6.50",
    "TinyLM\t0.40\t0.75",
  ].join("\n");
  const lmHits = scanMlVisionLmBenchmarks(badLm);
  assert.ok(lmHits.some((h) => /Perplexity contradicts/.test(h.label)));
  assert.ok(lmHits.some((h) => /perplexity < 1\.0/.test(h.label)));

  const badFps = [
    "Table 5. Single-image inference speed benchmark",
    "Detector\tLatency (ms)\tFPS",
    "YOLOv8-n\t25.0\t85.0",
  ].join("\n");
  const fHits = scanMlVisionLmBenchmarks(badFps);
  assert.ok(fHits.some((h) => /FPS contradicts/.test(h.label)));

  const cleanAll = [
    "Table 3. 8-bit image denoising (MAX = 255)",
    "Method\tMSE\tPSNR (dB)\tSSIM\tLatency (ms)\tFPS",
    "CleanNet\t65.025\t30.00\t0.942\t20.0\t50.0",
  ].join("\n");
  assert.equal(scanMlVisionLmBenchmarks(cleanAll).length, 0);
});

test("ml_confusion_matrix: replays binary TP/FP/TN/FN tables, prose counts, and KxK row/column sums", () => {
  const badCmTbl = [
    "Table 6. Confusion matrix counts and metrics",
    "Model\tTP\tFP\tTN\tFN\tAccuracy\tF1-score\tMCC",
    "ResNet\t80\t10\t90\t20\t0.930\t0.842\t0.704",
  ].join("\n");
  const hits = scanMlConfusionMatrix(badCmTbl);
  assert.equal(hits.length, 1);
  assert.ok(/Accuracy/.test(hits[0].label));

  const badKxK = [
    "Table 7. Confusion matrix on test set",
    "Actual\\Pred\tA\tB\tC\tTotal",
    "A\t40\t5\t5\t55",
    "B\t3\t42\t5\t50",
    "C\t2\t8\t40\t50",
    "Total\t45\t55\t48\t155",
  ].join("\n");
  const kHits = scanMlConfusionMatrix(badKxK);
  assert.equal(kHits.length, 2);
  assert.ok(kHits.some((h) => /row total/.test(h.label)));
  assert.ok(kHits.some((h) => /column total/.test(h.label)));

  const badProseCm =
    "The classifier yielded TP = 80, FP = 10, TN = 90, FN = 20, giving accuracy = 94.0% and F1-score = 84.2%.";
  const pHits = scanMlConfusionMatrix(badProseCm);
  assert.equal(pHits.length, 1);
  assert.ok(/Accuracy/.test(pHits[0].label));
});

test("Synthetic mutation recall suite (>= 12 mutations across all 6 detectors): 0% FP on clean baselines, 100% recall on mutations", () => {
  const cases = [
    {
      detector: "ml_segmentation_overlap",
      clean: "Table 1. Segmentation\nModel\tDice\tIoU\nU-Net\t0.850\t0.739",
      mutated: "Table 1. Segmentation\nModel\tDice\tIoU\nU-Net\t0.850\t0.890",
    },
    {
      detector: "ml_segmentation_overlap",
      clean: "Table 1. Segmentation\nModel\tmDice (%)\tmIoU (%)\nSwin\t84.0\t72.4",
      mutated: "Table 1. Segmentation\nModel\tmDice (%)\tmIoU (%)\nSwin\t91.0\t72.4",
    },
    {
      detector: "ml_mcc_gmean_fbeta",
      clean: "Table 2. Binary classifier\nModel\tSens\tSpec\tPPV\tNPV\tMCC\nRF\t0.800\t0.900\t0.889\t0.818\t0.704",
      mutated: "Table 2. Binary classifier\nModel\tSens\tSpec\tPPV\tNPV\tMCC\nRF\t0.800\t0.900\t0.889\t0.818\t0.410",
    },
    {
      detector: "ml_mcc_gmean_fbeta",
      clean: "Table 2. Imbalanced classifier\nModel\tSens\tSpec\tG-Mean\nXGB\t0.810\t0.640\t0.720",
      mutated: "Table 2. Imbalanced classifier\nModel\tSens\tSpec\tG-Mean\nXGB\t0.810\t0.640\t0.820",
    },
    {
      detector: "ml_mcc_gmean_fbeta",
      clean: "Table 2. Classifier\nModel\tPrecision\tRecall\tF2-score\nSVM\t0.800\t0.600\t0.632",
      mutated: "Table 2. Classifier\nModel\tPrecision\tRecall\tF2-score\nSVM\t0.800\t0.600\t0.760",
    },
    {
      detector: "ml_multiclass_averaging",
      clean: "Table 3. Report\nClass\tPrecision\tRecall\tF1-score\tSupport\nA\t0.90\t0.80\t0.85\t100\nB\t0.70\t0.80\t0.75\t100\nMacro avg\t0.80\t0.80\t0.80\t200",
      mutated: "Table 3. Report\nClass\tPrecision\tRecall\tF1-score\tSupport\nA\t0.90\t0.80\t0.85\t100\nB\t0.70\t0.80\t0.75\t100\nMacro avg\t0.89\t0.80\t0.80\t200",
    },
    {
      detector: "ml_multiclass_averaging",
      clean: "Table 3. Multi-class\nModel\tMicro-Precision\tMicro-Recall\tMicro-F1\nBERT\t0.820\t0.820\t0.820",
      mutated: "Table 3. Multi-class\nModel\tMicro-Precision\tMicro-Recall\tMicro-F1\nBERT\t0.820\t0.740\t0.820",
    },
    {
      detector: "ml_regression_metrics",
      clean: "Table 4. Regression\nModel\tRMSE\tMAE\nMLP\t2.40\t1.85",
      mutated: "Table 4. Regression\nModel\tRMSE\tMAE\nMLP\t1.60\t2.25",
    },
    {
      detector: "ml_regression_metrics",
      clean: "Table 4. Regression\nModel\tMSE\tRMSE\tR2\nGBR\t4.00\t2.00\t0.91",
      mutated: "Table 4. Regression\nModel\tMSE\tRMSE\tR2\nGBR\t2.10\t2.00\t0.91",
    },
    {
      detector: "ml_vision_lm_benchmarks",
      clean: "Table 5. Image super-resolution\nModel\tMSE\tPSNR (dB)\tSSIM\nSRCNN\t0.0010\t30.00\t0.920",
      mutated: "Table 5. Image super-resolution\nModel\tMSE\tPSNR (dB)\tSSIM\nSRCNN\t0.0010\t22.00\t0.920",
    },
    {
      detector: "ml_vision_lm_benchmarks",
      clean: "Table 5. Language model\nModel\tNLL\tPerplexity\nGPT\t2.303\t10.00",
      mutated: "Table 5. Language model\nModel\tNLL\tPerplexity\nGPT\t2.303\t4.50",
    },
    {
      detector: "ml_vision_lm_benchmarks",
      clean: "Table 5. Detection speed\nModel\tLatency (ms)\tFPS\nYOLO\t10.0\t100.0",
      mutated: "Table 5. Detection speed\nModel\tLatency (ms)\tFPS\nYOLO\t10.0\t165.0",
    },
    {
      detector: "ml_confusion_matrix",
      clean: "Table 6. Counts\nModel\tTP\tFP\tTN\tFN\tAccuracy\nCNN\t45\t5\t45\t5\t0.900",
      mutated: "Table 6. Counts\nModel\tTP\tFP\tTN\tFN\tAccuracy\nCNN\t45\t5\t45\t5\t0.960",
    },
    {
      detector: "ml_confusion_matrix",
      clean: "Table 6. Confusion matrix\nTrue\\Pred\tPos\tNeg\tTotal\nPos\t40\t10\t50\nNeg\t5\t45\t50\nTotal\t45\t55\t100",
      mutated: "Table 6. Confusion matrix\nTrue\\Pred\tPos\tNeg\tTotal\nPos\t40\t10\t58\nNeg\t5\t45\t50\nTotal\t45\t55\t100",
    },
  ];

  let caught = 0;
  for (const c of cases) {
    assert.equal(scanFieldMlBenchmarks(c.clean).length, 0, `Clean fixture failed for ${c.detector}`);
    const hits = scanFieldMlBenchmarks(c.mutated).filter((h) => h.detector === c.detector);
    assert.ok(hits.length >= 1, `Mutation missed for ${c.detector}`);
    caught++;
  }
  assert.equal(caught, 14);
});

test("Corpus-calibrated Field 7 anti-FP guards: 0 FPs on foreground Dice vs 2-class mIoU, image-fusion SSIM, pooled OvR counts, shifted MBE, P95 latency, and Perplexity AI product tables", () => {
  const fgDiceVs2ClassMiou = [
    "Table 2. Binary lesion segmentation",
    "Model\tDice (%)\tmIoU (%)",
    "UNet\t78.85\t84.60",
    "DeepLabV3\t74.30\t81.30",
  ].join("\n");
  assert.equal(scanMlSegmentationOverlap(fgDiceVs2ClassMiou).length, 0);

  const clDiceAndBoxIou = [
    "Table 3. Vessel and box metrics",
    "Model\tCenterline-Dice (%)\tFG IoU (%)\tBox F1 (@IoU 0.5)",
    "UNet\t95.73\t80.94\t96.57",
  ].join("\n");
  assert.equal(scanMlSegmentationOverlap(clDiceAndBoxIou).length, 0);

  const imageFusionSsim = [
    "Table 4. Multi-modal image fusion benchmark (Q AB/F and SCD)",
    "Method\tVIF\tMI\tSSIM\tSCD\tQ AB/F",
    "EMFusion\t0.655\t2.113\t1.270\t0.893\t0.714",
    "CDDFuse\t0.715\t2.337\t1.287\t1.591\t0.724",
  ].join("\n");
  assert.equal(scanMlVisionLmBenchmarks(imageFusionSsim).length, 0);

  const p95LatencyAndEmDash = [
    "Table 5. Edge benchmark",
    "Model\tP95 Latency (ms)\tFPS\tSSIM",
    "SegFormer\t8.60\t164.41\t— 2",
  ].join("\n");
  assert.equal(scanMlVisionLmBenchmarks(p95LatencyAndEmDash).length, 0);

  const perplexityProductTbl = [
    "Table 6. AI search engine comparison",
    "Metric\tPerplexity Pro\tChatGPT",
    "χ²**\t0.05\t0.08",
  ].join("\n");
  assert.equal(scanMlVisionLmBenchmarks(perplexityProductTbl).length, 0);

  const pooledOvrAndWeighted = [
    "Table 7. Four-class one-vs-rest pooled perturbation table",
    "Attack\tAccuracy (%)\tSpecificity\tTP\tTN\tFP\tFN",
    "No Attack\t95.438\t0.985\t1527\t4727\t73\t73",
  ].join("\n");
  assert.equal(scanMlConfusionMatrix(pooledOvrAndWeighted).length, 0);

  const binaryWeightedSklearn = [
    "Table 8. Test set performance (weighted P/R/F1)",
    "Model\tAccuracy\tPrecision\tRecall\tF1-score\tTN\tFP\tFN\tTP",
    "DNN\t0.853\t0.852\t0.853\t0.852\t16\t6\t5\t48",
  ].join("\n");
  assert.equal(scanMlConfusionMatrix(binaryWeightedSklearn).length, 0);

  const shiftedMbeCol = [
    "Table 9. Bearing capacity regression",
    "Model\tRMSE\tMAE",
    "GPR\t11.271\t−2.874",
    "GBM\t10.649\t14.046",
  ].join("\n");
  assert.equal(scanMlRegressionMetrics(shiftedMbeCol).length, 0);

  const sciNotationProse =
    "Our method yields an MSE of 6.20 × 10 −7, an RMSE of 7.84 × 10 −4 and an MAE of 1.56 × 10 −4.";
  assert.equal(scanMlRegressionMetrics(sciNotationProse).length, 0);
});

test("Disjoint -FP hardening (advanced.ts): eliminates ML/CV structural FPs with 0 TP loss", () => {
  const crossRowTabTable = [
    "Author\tMethod\tMetrics",
    "Smith (2024)\tThermal CNN\tSensitivity: 88.7%, Specificity: 92.3%",
    "Jones (2023)\tFusion CNN\tAccuracy: 92.52%",
  ].join("\n");
  assert.equal(scanMlMetrics(crossRowTabTable).length, 0);

  const twoModelProse =
    "Model 1 achieved a precision of 40.2%, recall of only 2.8%, and an F1-score of 5.2%, while model 2 achieved a precision of 29.5%, recall of 2.3%, and an F1-score of 4.2%.";
  assert.equal(scanMlMetrics(twoModelProse).length, 0);

  const multiClassProse =
    "For the 5-class disease task, LeafNet achieved an average accuracy of 98.55%, precision of 99.50%, recall of 99.45%, F1-score of 99.47%, and specificity of 99.88%.";
  assert.equal(scanMlMetrics(multiClassProse).length, 0);

  const pooledMetaProse =
    "Restricting analyses gave a pooled sensitivity of 92.3% (10 studies), specificity of 86.5% (eight studies), and accuracy of 84.3% (eight studies).";
  assert.equal(scanMlMetrics(pooledMetaProse).length, 0);

  const multiForClassProse =
    "The model showed uneven performance (F1 = 99.2% for no-tumor, but recall of only 29% for pituitary tumors and precision of only 48.6% for meningiomas).";
  assert.equal(scanMlMetrics(multiForClassProse).length, 0);

  const trueBadMlProse =
    "The binary classifier achieved an accuracy of 98.08%, sensitivity of 95.13%, specificity of 95.30%, precision of 88.00%, recall of 87.01%, and F1-score of 94.37%.";
  const mlHits = scanMlMetrics(trueBadMlProse);
  assert.equal(mlHits.length, 2);

  const logScaleWaldRatio =
    "Multivariable regression with Wald 95% CI: Severe 2.260 (1.560, 3.274), p < 0.001.";
  assert.equal(scanSymmetricCiMidpoint(logScaleWaldRatio).length, 0);

  const trueBadLinearWald =
    "Linear regression with Wald 95% CI: 0.420 (0.100, 0.500), p = 0.012.";
  assert.equal(scanSymmetricCiMidpoint(trueBadLinearWald).length, 1);

  const highResImagingTable = [
    "Periapical lesions\tLR\t17.83 (10.30-25.37)",
    "\tSR\t23.89 (12.17-35.61)",
    "\tHR\t24.78 (13.62-35.94)",
  ].join("\n");
  assert.equal(scanRegressionCi(highResImagingTable).length, 0);

  const trueBadOrCi = "Multivariable logistic regression gave OR = 2.28 (95% CI: 1.72-3.66).";
  assert.equal(scanRegressionCi(trueBadOrCi).length, 1);
});

test("runDeterministicAudit wires scanFieldMlBenchmarks cleanly and preserves EXAMPLE_TEXT baseline", async () => {
  const exampleText =
    "Example only. For the 12 students, M = 3.43, n = 12. The test gave t(28) = 1.20, p = .004.";
  assert.equal(scanFieldMlBenchmarks(exampleText).length, 0);
  const exReport = await runDeterministicAudit(exampleText);
  assert.equal(exReport.coverage.detectorErrors.length, 0);
  assert.equal(exReport.totalFlags, 2);

  const sample = "Table 1. Segmentation\nModel\tDice\tIoU\nU-Net\t0.81\t0.88";
  const report = await runDeterministicAudit(sample);
  assert.equal(report.coverage.detectorErrors.length, 0);
  assert.ok(report.advancedChecks.some((f) => f.detector === "ml_segmentation_overlap"));
});

test("ml_mcc_gmean_fbeta: suppresses Mean (SD) na.rm zero-inflated F_beta FPs (PMC13169756) while preserving true F_beta bound TPs", () => {
  const pmc13169756Table3 = [
    "Table 3. The descriptive performance of the eight machine learning algorithms utilised in this study (n = 7040)",
    "Models\tF2 score\tSensitivity\tSpecificity\tPrecision\tROC-AUC",
    "Bagged tree\t0.71 (0.02)\t0.75 (0.03)\t0.62 (0.05)\t0.59 (0.03)\t0.75 (0.02)",
    "SVM\t0.64 (0.16)\t0.24 (0.34)\t0.87 (0.19)\t0.60 (0.07)\t0.73 (0.02)",
    "XGBoost\t0.69 (0.02)\t0.72 (0.03)\t0.66 (0.03)\t0.61 (0.01)\t0.76 (0.01)",
  ].join("\n");
  assert.equal(scanMlMccGmeanFbeta(pmc13169756Table3).length, 0);

  const plusMinusZeroInflated = [
    "Table 3. Repeated CV tuning metrics (Mean ± SD)",
    "Model\tF2-score\tRecall\tPrecision",
    "SVM\t64.0 ± 16.0%\t24.0 ± 34.0%\t60.0 ± 7.0%",
  ].join("\n");
  assert.equal(scanMlMccGmeanFbeta(plusMinusZeroInflated).length, 0);

  const trueBadLowSd = [
    "Table 3. Repeated CV classification metrics (Mean (SD))",
    "Model\tF2-score\tRecall\tPrecision",
    "SVM\t0.79 (0.02)\t0.60 (0.03)\t0.80 (0.02)",
  ].join("\n");
  assert.equal(scanMlMccGmeanFbeta(trueBadLowSd).length, 1);

  const trueBadCiNotSd = [
    "Table 3. Classification performance with 95% CI",
    "Model\tF2-score\tRecall\tPrecision",
    "SVM\t0.64 (0.58-0.70)\t0.24 (0.10-0.40)\t0.60 (0.52-0.68)",
  ].join("\n");
  assert.equal(scanMlMccGmeanFbeta(trueBadCiNotSd).length, 1);
});

test("field-ml-benchmarks.ts: pure MIT TypeScript with zero external imports and zero inline comments", () => {
  const srcPath = path.resolve(import.meta.dirname, "../src/lib/forensics/field-ml-benchmarks.ts");
  const src = fs.readFileSync(srcPath, "utf8");
  const imports = [...src.matchAll(/^\s*import\s+.*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
  assert.ok(imports.every((i) => i.startsWith(".")));
  assert.equal(/^\s*\/\//m.test(src), false, "Inline // comments are disallowed");
  assert.equal(/\/\*/.test(src), false, "Inline /* */ comments are disallowed");
});
