import { z } from "zod";

export const COMPUTE_RUNTIME_KINDS = [
  "colab-free",
  "colab-pro",
  "colab-pro-plus",
  "colab-ultra",
  "local-gpu",
  "local-cpu",
] as const;
export type ComputeRuntimeKind = (typeof COMPUTE_RUNTIME_KINDS)[number];

export const COMPUTE_ACCELERATORS = [
  "T4",
  "L4",
  "A100",
  "V100",
  "H100",
  "TPU",
  "CPU",
] as const;
export type ComputeAccelerator = (typeof COMPUTE_ACCELERATORS)[number];

export const COMPUTE_NODE_STATES = [
  "registered",
  "online",
  "draining",
  "offline",
  "revoked",
] as const;
export type ComputeNodeState = (typeof COMPUTE_NODE_STATES)[number];

export const SCAN_SHARD_STATES = [
  "pending",
  "leased",
  "awaiting_verification",
  "verified",
  "disputed",
  "exhausted",
  "cancelled",
] as const;
export type ScanShardState = (typeof SCAN_SHARD_STATES)[number];

export const SCAN_CAMPAIGN_STATUSES = [
  "active",
  "paused",
  "completed",
  "cancelled",
] as const;
export type ScanCampaignStatus = (typeof SCAN_CAMPAIGN_STATUSES)[number];

export const DETECTOR_SUITES = [
  "figures-s3",
  "statcheck-grim",
  "supplement-prng",
  "spectra-gpu",
] as const;
export type DetectorSuite = (typeof DETECTOR_SUITES)[number];

export const SHARD_ATTEMPT_OUTCOMES = ["succeeded", "failed"] as const;
export type ShardAttemptOutcome = (typeof SHARD_ATTEMPT_OUTCOMES)[number];

export const LEAD_QUORUM_STATUSES = [
  "single_worker",
  "quorum_verified",
  "disputed",
] as const;
export type LeadQuorumStatus = (typeof LEAD_QUORUM_STATUSES)[number];

export const NODE_CONTROL_ACTIONS = ["drain", "resume", "revoke"] as const;
export type NodeControlAction = (typeof NODE_CONTROL_ACTIONS)[number];

export const COMPUTE_ANTI_CORRUPTION_NOTICE =
  "Volunteer compute nodes execute deterministic public-literature detectors only and emit probabilistic unverified_lead candidates. Pool outputs never write directly to published InvestigationCase records without independent verification.";

export const COMPUTE_ZERO_CUSTODY_NOTICE =
  "PubBug never asks for, stores, or proxies your Google account, OAuth tokens, or Colab billing credentials. Your Colab runtime pulls public DOIs/PMCIDs directly and authenticates only with a revocable per-node PubBug worker token.";

export interface AcceleratorSpec {
  id: ComputeAccelerator;
  label: string;
  throughputWeight: number;
  colabUnitsPerHour: number;
  defaultVramGb: number;
}

export const ACCELERATOR_SPECS: Record<ComputeAccelerator, AcceleratorSpec> = {
  CPU: {
    id: "CPU",
    label: "High-RAM CPU",
    throughputWeight: 1,
    colabUnitsPerHour: 0.1,
    defaultVramGb: 0,
  },
  T4: {
    id: "T4",
    label: "NVIDIA T4",
    throughputWeight: 3.5,
    colabUnitsPerHour: 1.9,
    defaultVramGb: 15,
  },
  V100: {
    id: "V100",
    label: "NVIDIA V100",
    throughputWeight: 5,
    colabUnitsPerHour: 5.4,
    defaultVramGb: 16,
  },
  L4: {
    id: "L4",
    label: "NVIDIA L4",
    throughputWeight: 6,
    colabUnitsPerHour: 4.8,
    defaultVramGb: 24,
  },
  TPU: {
    id: "TPU",
    label: "Google TPU v2/v5e",
    throughputWeight: 7.5,
    colabUnitsPerHour: 2,
    defaultVramGb: 16,
  },
  A100: {
    id: "A100",
    label: "NVIDIA A100",
    throughputWeight: 12,
    colabUnitsPerHour: 11.8,
    defaultVramGb: 40,
  },
  H100: {
    id: "H100",
    label: "NVIDIA H100",
    throughputWeight: 18,
    colabUnitsPerHour: 18,
    defaultVramGb: 80,
  },
};

export const RUNTIME_LABELS: Record<ComputeRuntimeKind, string> = {
  "colab-free": "Google Colab (Free)",
  "colab-pro": "Google Colab Pro",
  "colab-pro-plus": "Google Colab Pro+",
  "colab-ultra": "Gemini Ultra / Colab",
  "local-gpu": "Local GPU / Workstation",
  "local-cpu": "Local CPU / Server",
};

export const DETECTOR_SUITE_LABELS: Record<DetectorSuite, string> = {
  "figures-s3": "PMC S3 Figure & Panel Duplication",
  "statcheck-grim": "Crossref / Europe PMC Statcheck & GRIM",
  "supplement-prng": "Source Data Workbooks & PRNG Seed Screen",
  "spectra-gpu": "Vector & Spectroscopy Curve Cloning (GPU)",
};

export interface ComputeCampaign {
  id: number;
  slug: string;
  title: string;
  description: string;
  detectorSuite: DetectorSuite;
  targetCorpus: string;
  status: ScanCampaignStatus;
  requiredQuorum: number;
  leaseTtlMs: number;
  maxAttempts: number;
  totalShards: number;
  verifiedShards: number;
  awaitingVerificationShards: number;
  leasedShards: number;
  pendingShards: number;
  disputedShards: number;
  exhaustedShards: number;
  papersScanned: number;
  quorumLeads: number;
  createdAt: number;
  updatedAt: number;
}

export interface ComputeNodePublic {
  id: string;
  donorName: string;
  donorHandle: string | null;
  runtimeKind: ComputeRuntimeKind;
  accelerator: ComputeAccelerator;
  vramGb: number;
  cpuCores: number;
  maxConcurrency: number;
  budgetCapShards: number;
  budgetCapMinutes: number;
  state: ComputeNodeState;
  inFlightShards: number;
  shardsCompleted: number;
  papersScanned: number;
  leadsFound: number;
  computeUnitsEst: number;
  lastHeartbeatAt: number | null;
  createdAt: number;
}

export interface DonorLeaderboardEntry {
  donorKey: string;
  donorName: string;
  donorHandle: string | null;
  nodeCount: number;
  activeNodes: number;
  accelerators: ComputeAccelerator[];
  shardsCompleted: number;
  papersScanned: number;
  computeUnitsEst: number;
}

export interface ComputePoolOverview {
  asOf: number;
  antiCorruptionNotice: string;
  zeroCustodyNotice: string;
  summary: {
    totalNodes: number;
    onlineNodes: number;
    drainingNodes: number;
    effectiveConcurrency: number;
    throughputMultiplier: number;
    activeCampaigns: number;
    totalShards: number;
    verifiedShards: number;
    awaitingVerificationShards: number;
    leasedShards: number;
    pendingShards: number;
    disputedShards: number;
    papersScanned: number;
    quorumVerifiedLeads: number;
    totalComputeUnitsEst: number;
  };
  campaigns: ComputeCampaign[];
  nodes: ComputeNodePublic[];
  leaderboard: DonorLeaderboardEntry[];
}

export interface CandidateLeadInput {
  doi: string;
  pmcid?: string | undefined;
  detector: string;
  confidence: number;
  location: string;
  summary: string;
  fingerprint: string;
}

export interface ShardLease {
  shardId: number;
  campaignId: number;
  campaignSlug: string;
  detectorSuite: DetectorSuite;
  shardIndex: number;
  paperIds: string[];
  requiredQuorum: number;
  leaseToken: string;
  leaseEpoch: number;
  expiresAt: number;
}

export interface QuorumSubmission {
  nodeId: string;
  resultDigest: string;
}

export interface QuorumEvaluationResult {
  nextState: ScanShardState;
  quorumStatus: LeadQuorumStatus;
  winningDigest: string | null;
}

export function isComputeRuntimeKind(value: string): value is ComputeRuntimeKind {
  return (COMPUTE_RUNTIME_KINDS as readonly string[]).includes(value);
}

export function isComputeAccelerator(value: string): value is ComputeAccelerator {
  return (COMPUTE_ACCELERATORS as readonly string[]).includes(value);
}

export function isDetectorSuite(value: string): value is DetectorSuite {
  return (DETECTOR_SUITES as readonly string[]).includes(value);
}

export function isNodeControlAction(value: string): value is NodeControlAction {
  return (NODE_CONTROL_ACTIONS as readonly string[]).includes(value);
}

export function estimateComputeUnits(
  accelerator: ComputeAccelerator,
  durationMs: number,
): number {
  const spec = ACCELERATOR_SPECS[accelerator];
  const hours = Math.max(0, durationMs) / 3_600_000;
  return Math.round(spec.colabUnitsPerHour * hours * 1000) / 1000;
}

export function estimatePoolSpeedup(
  nodes: readonly Pick<ComputeNodePublic, "state" | "accelerator" | "maxConcurrency">[],
): {
  onlineNodes: number;
  drainingNodes: number;
  effectiveConcurrency: number;
  throughputMultiplier: number;
} {
  let onlineNodes = 0;
  let drainingNodes = 0;
  let effectiveConcurrency = 0;
  let rawWeight = 0;

  for (const node of nodes) {
    if (node.state === "online") {
      onlineNodes += 1;
      const slots = Math.max(1, Math.min(4, Math.trunc(node.maxConcurrency)));
      effectiveConcurrency += slots;
      rawWeight += ACCELERATOR_SPECS[node.accelerator].throughputWeight * slots;
    } else if (node.state === "draining") {
      drainingNodes += 1;
    }
  }

  return {
    onlineNodes,
    drainingNodes,
    effectiveConcurrency,
    throughputMultiplier: Math.round(Math.max(1, rawWeight) * 10) / 10,
  };
}

export function canTransitionNodeState(
  from: ComputeNodeState,
  action: NodeControlAction,
): ComputeNodeState | null {
  if (from === "revoked") return null;
  if (action === "revoke") return "revoked";
  if (action === "drain") {
    return from === "online" || from === "registered" ? "draining" : from;
  }
  if (action === "resume") {
    return from === "draining" || from === "offline" || from === "registered"
      ? "online"
      : from;
  }
  return null;
}

export function evaluateQuorumTransition(params: {
  existingSubmissions: readonly QuorumSubmission[];
  nodeId: string;
  resultDigest: string;
  attemptCount: number;
  maxAttempts: number;
  requiredQuorum: number;
}): QuorumEvaluationResult {
  const {
    existingSubmissions,
    nodeId,
    resultDigest,
    attemptCount,
    maxAttempts,
    requiredQuorum,
  } = params;
  const distinctByWorker = new Map<string, string>();
  for (const sub of existingSubmissions) {
    distinctByWorker.set(sub.nodeId, sub.resultDigest);
  }
  distinctByWorker.set(nodeId, resultDigest);

  const countsByDigest = new Map<string, number>();
  for (const digest of distinctByWorker.values()) {
    countsByDigest.set(digest, (countsByDigest.get(digest) ?? 0) + 1);
  }

  const nextAttempts = attemptCount + 1;
  const matchingCount = countsByDigest.get(resultDigest) ?? 1;
  if (matchingCount >= requiredQuorum) {
    return {
      nextState: "verified",
      quorumStatus: requiredQuorum > 1 ? "quorum_verified" : "single_worker",
      winningDigest: resultDigest,
    };
  }

  if (nextAttempts >= maxAttempts) {
    return {
      nextState: "exhausted",
      quorumStatus: countsByDigest.size > 1 ? "disputed" : "single_worker",
      winningDigest: null,
    };
  }

  if (countsByDigest.size > 1) {
    return {
      nextState: "disputed",
      quorumStatus: "disputed",
      winningDigest: null,
    };
  }

  return {
    nextState: "awaiting_verification",
    quorumStatus: "single_worker",
    winningDigest: null,
  };
}

export function normalizeCanonicalLeads(
  leads: readonly CandidateLeadInput[],
): string {
  const normalized = leads
    .map((lead) => ({
      doi: lead.doi.trim().toLowerCase(),
      detector: lead.detector.trim().toLowerCase(),
      fingerprint: lead.fingerprint.trim().toLowerCase(),
    }))
    .toSorted((a, b) =>
      `${a.doi}|${a.detector}|${a.fingerprint}`.localeCompare(
        `${b.doi}|${b.detector}|${b.fingerprint}`,
      ),
    );
  return JSON.stringify(normalized);
}

export const RegisterNodeSchema = z.object({
  donorName: z
    .string()
    .trim()
    .min(2, "Display name must be at least 2 characters.")
    .max(48, "Display name must be 48 characters or fewer.")
    .optional(),
  runtimeKind: z.enum(COMPUTE_RUNTIME_KINDS).default("colab-pro"),
  accelerator: z.enum(COMPUTE_ACCELERATORS).default("T4"),
  vramGb: z.number().min(0).max(512).optional(),
  cpuCores: z.number().int().min(1).max(256).default(2),
  maxConcurrency: z.number().int().min(1).max(4).default(1),
  budgetCapShards: z.number().int().min(1).max(5000).default(50),
  budgetCapMinutes: z.number().int().min(5).max(1440).default(120),
});

export const NodeControlSchema = z.object({
  action: z.enum(NODE_CONTROL_ACTIONS),
});

export const HeartbeatSchema = z.object({
  accelerator: z.enum(COMPUTE_ACCELERATORS).optional(),
  vramGb: z.number().min(0).max(512).optional(),
  cpuCores: z.number().int().min(1).max(256).optional(),
  leaseToken: z.string().trim().min(16).max(128).optional(),
  shardId: z.number().int().positive().optional(),
  leaseEpoch: z.number().int().positive().optional(),
});

export const ClaimShardSchema = z.object({
  campaignSlug: z
    .string()
    .trim()
    .regex(/^[a-z0-9-]{3,64}$/, "Campaign slug must be lowercase letters, digits, or hyphens.")
    .optional(),
});

export const CandidateLeadSchema = z.object({
  doi: z.string().trim().min(3).max(180),
  pmcid: z.string().trim().max(40).optional(),
  detector: z.string().trim().min(2).max(60),
  confidence: z.number().min(0).max(1),
  location: z.string().trim().min(2).max(160),
  summary: z.string().trim().min(8).max(600),
  fingerprint: z.string().trim().min(8).max(128),
});

export const SubmitShardSchema = z.object({
  shardId: z.number().int().positive(),
  leaseToken: z.string().trim().min(16).max(128),
  leaseEpoch: z.number().int().positive(),
  outcome: z.enum(SHARD_ATTEMPT_OUTCOMES),
  resultDigest: z
    .string()
    .trim()
    .regex(/^[a-f0-9]{16,64}$/i, "resultDigest must be a 16-64 character hex string."),
  papersScanned: z.number().int().min(0).max(10000),
  figuresExamined: z.number().int().min(0).max(100000).default(0),
  durationMs: z.number().int().min(1).max(86_400_000),
  detectorVersion: z.string().trim().min(1).max(64).default("pubbug-colab-1.0"),
  errorMessage: z.string().trim().max(400).optional(),
  leads: z.array(CandidateLeadSchema).max(100).default([]),
});

export const CreateCampaignSchema = z.object({
  slug: z
    .string()
    .trim()
    .regex(/^[a-z0-9-]{3,64}$/, "Campaign slug must be 3-64 lowercase alphanumeric or hyphen chars."),
  title: z.string().trim().min(6).max(140),
  description: z.string().trim().min(12).max(1200),
  detectorSuite: z.enum(DETECTOR_SUITES),
  targetCorpus: z.string().trim().min(3).max(120),
  requiredQuorum: z.number().int().min(1).max(3).default(2),
  leaseTtlMs: z.number().int().min(60_000).max(3_600_000).default(900_000),
  maxAttempts: z.number().int().min(1).max(10).default(4),
  shards: z
    .array(
      z.object({
        paperIds: z.array(z.string().trim().min(3).max(180)).min(1).max(250),
      }),
    )
    .min(1)
    .max(500),
});

export const COLAB_GITHUB_NOTEBOOK_URL =
  "https://colab.research.google.com/github/dnncha/pubbug/blob/main/public/colab/PubBug_Colab_Compute_Donor.ipynb";

export function buildColabBootstrapSnippet(options: {
  apiBase: string;
  token?: string | undefined;
  campaignSlug?: string | undefined;
  concurrency?: number | undefined;
  maxShards?: number | undefined;
  maxMinutes?: number | undefined;
}): string {
  const base = options.apiBase.replace(/\/+$/, "");
  const concurrency = Math.max(1, Math.min(4, Math.trunc(options.concurrency ?? 1)));
  const maxShards = Math.max(1, Math.min(5000, Math.trunc(options.maxShards ?? 20)));
  const maxMinutes = Math.max(5, Math.min(1440, Math.trunc(options.maxMinutes ?? 30)));
  const campaignFlag = options.campaignSlug ? ` --campaign ${options.campaignSlug}` : "";
  const tokenLine = options.token ? `  --token "${options.token}" \\\n` : "";
  return [
    `!curl -fsSL ${base}/api/compute/worker.py -o pubbug_colab_worker.py`,
    `!pip -q install httpx`,
    `!python3 pubbug_colab_worker.py \\`,
    `  --api ${base} \\`,
    `${tokenLine}  --concurrency ${concurrency} \\`,
    `  --max-shards ${maxShards} \\`,
    `  --max-minutes ${maxMinutes}${campaignFlag}`,
  ].join("\n");
}

export function buildCliJoinCommand(options: {
  apiBase: string;
  token?: string | undefined;
  campaignSlug?: string | undefined;
  concurrency?: number | undefined;
  maxShards?: number | undefined;
  maxMinutes?: number | undefined;
}): string {
  const base = options.apiBase.replace(/\/+$/, "");
  const concurrency = Math.max(1, Math.min(4, Math.trunc(options.concurrency ?? 1)));
  const maxShards = Math.max(1, Math.min(5000, Math.trunc(options.maxShards ?? 20)));
  const maxMinutes = Math.max(5, Math.min(1440, Math.trunc(options.maxMinutes ?? 30)));
  const campaignPart = options.campaignSlug ? ` --campaign ${options.campaignSlug}` : "";
  const tokenPart = options.token ? ` --token "${options.token}"` : "";
  return `curl -fsSL ${base}/api/compute/worker.py -o pubbug_colab_worker.py && python3 pubbug_colab_worker.py --api ${base}${tokenPart} --concurrency ${concurrency} --max-shards ${maxShards} --max-minutes ${maxMinutes}${campaignPart}`;
}

export function buildColabNotebook(options: {
  apiBase: string;
  campaignSlug?: string | undefined;
  concurrency?: number | undefined;
  maxShards?: number | undefined;
  maxMinutes?: number | undefined;
  embeddedWorkerSource?: string | undefined;
}): Record<string, unknown> {
  const base = options.apiBase.replace(/\/+$/, "");
  const campaignSlug = options.campaignSlug || "auto";
  const concurrency = Math.max(1, Math.min(4, Math.trunc(options.concurrency ?? 1)));
  const maxShards = Math.max(1, Math.min(5000, Math.trunc(options.maxShards ?? 20)));
  const maxMinutes = Math.max(5, Math.min(1440, Math.trunc(options.maxMinutes ?? 30)));

  const runnerCellSource = options.embeddedWorkerSource
    ? [
        "import subprocess, sys\n",
        "subprocess.check_call([sys.executable, '-m', 'pip', 'install', '-q', 'httpx'])\n",
        `WORKER_SOURCE = ${JSON.stringify(options.embeddedWorkerSource)}\n`,
        "with open('pubbug_colab_worker.py', 'w', encoding='utf-8') as f:\n",
        "    f.write(WORKER_SOURCE)\n",
        "cmd = [\n",
        "    sys.executable,\n",
        "    'pubbug_colab_worker.py',\n",
        `    '--api', '${base}',\n`,
        "    '--campaign', SWEEP,\n",
        `    '--concurrency', '${concurrency}',\n`,
        `    '--max-shards', '${maxShards}',\n`,
        "    '--max-minutes', str(STOP_AFTER_MINUTES),\n",
        "]\n",
        "if DONOR_NAME.strip():\n",
        "    cmd.extend(['--name', DONOR_NAME.strip()])\n",
        "if OPTIONAL_WORKER_KEY.strip():\n",
        "    cmd.extend(['--token', OPTIONAL_WORKER_KEY.strip()])\n",
        "subprocess.check_call(cmd)\n",
      ]
    : [
        "import subprocess, sys\n",
        "subprocess.check_call([sys.executable, '-m', 'pip', 'install', '-q', 'httpx'])\n",
        `subprocess.check_call(['curl', '-fsSL', '${base}/api/compute/worker.py', '-o', 'pubbug_colab_worker.py'])\n`,
        "cmd = [\n",
        "    sys.executable,\n",
        "    'pubbug_colab_worker.py',\n",
        `    '--api', '${base}',\n`,
        "    '--campaign', SWEEP,\n",
        `    '--concurrency', '${concurrency}',\n`,
        `    '--max-shards', '${maxShards}',\n`,
        "    '--max-minutes', str(STOP_AFTER_MINUTES),\n",
        "]\n",
        "if DONOR_NAME.strip():\n",
        "    cmd.extend(['--name', DONOR_NAME.strip()])\n",
        "if OPTIONAL_WORKER_KEY.strip():\n",
        "    cmd.extend(['--token', OPTIONAL_WORKER_KEY.strip()])\n",
        "subprocess.check_call(cmd)\n",
      ];

  return {
    nbformat: 4,
    nbformat_minor: 5,
    metadata: {
      colab: {
        name: "PubBug_Colab_Compute_Donor.ipynb",
        provenance: [],
      },
      kernelspec: {
        name: "python3",
        display_name: "Python 3",
      },
      language_info: {
        name: "python",
      },
    },
    cells: [
      {
        cell_type: "markdown",
        id: "pubbug-intro",
        metadata: {},
        source: [
          "# Help PubBug Scan Open-Access Papers (Google Colab)\n",
          "\n",
          "Press **Runtime -> Run all** (`Ctrl+F9` or `Cmd+F9`). No account or token needed.\n",
          "\n",
          "- **Safe by default**: Never asks for Google login, never mounts Google Drive, and stops automatically after `STOP_AFTER_MINUTES` (default 30 min) or whenever you close this tab.\n",
          "- **Public papers only**: Fetches open-access articles from Europe PMC & Crossref and sends back candidate flags for 2-worker verification.\n",
          "- **Transparent**: Every line of Python executed is visible right in the cell below.\n",
        ],
      },
      {
        cell_type: "code",
        id: "pubbug-settings",
        metadata: {
          cellView: "form",
        },
        execution_count: null,
        outputs: [],
        source: [
          'DONOR_NAME = "" #@param {type:"string"}\n',
          `STOP_AFTER_MINUTES = ${maxMinutes} #@param {type:"slider", min:5, max:180, step:5}\n`,
          `SWEEP = "${campaignSlug}" #@param ["auto", "crossref-statcheck-sweep-v1", "pmc-oncology-figures-v1", "supplement-prng-audit-v1"]\n`,
          'OPTIONAL_WORKER_KEY = "" #@param {type:"string"}\n',
          "print('Ready to help PubBug:', {'name': DONOR_NAME or 'Anonymous', 'stop_after_minutes': STOP_AFTER_MINUTES, 'sweep': SWEEP})\n",
        ],
      },
      {
        cell_type: "code",
        id: "pubbug-run",
        metadata: {},
        execution_count: null,
        outputs: [],
        source: runnerCellSource,
      },
    ],
  };
}
