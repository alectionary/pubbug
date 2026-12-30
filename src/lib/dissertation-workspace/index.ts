/**
 * Public barrel for PubBug's dissertation workspace (Model 4 unified core + Node workflow).
 * Browser code should import only from browser-pure modules (*-core.ts, types.ts,
 * workspace-store.ts, yaml.ts, provenance.ts, pubbug-handoff.ts, indexeddb-store.ts,
 * fs-access-store.ts) so Next.js never bundles Node builtins into the client chunk.
 */
export * from "./types";
export * from "./workspace-store";
export * from "./node-workspace-store";
export * from "./yaml";
export * from "./provenance";
export * from "./pubbug-handoff";
export * from "./hash-graph";
export * from "./lineage";
export * from "./gates";
export * from "./preflight";
export * from "./exporters";
export * from "./dossier";
export * from "./document-loader";
export * from "./engine-info";
export * from "./engine-adapter";
export * from "./manifest";
export * from "./project-status";
export * from "./orchestrator";
export * from "./ai-helper";
export * from "./hub";
