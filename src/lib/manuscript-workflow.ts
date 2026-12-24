export function sanitizeDraftPath(input?: string): string {
  const cleaned = (input ?? "")
    .trim()
    .replace(/\\/g, "/")
    .replace(/^(\.\/|\/)+/, "")
    .replace(/[^A-Za-z0-9._/\- ]/g, "");
  if (!cleaned) return "manuscript.md";
  const parts = cleaned.split("/").map((p) => p.trim()).filter((p) => p && p !== "." && p !== "..");
  return parts.length ? parts.join("/") : "manuscript.md";
}

export function manuscriptWorkflow(revision: string, draftPath = "manuscript.md") {
  const ref = /^[a-f0-9]{40}$/.test(revision) ? revision : "main";
  const safeDraft = sanitizeDraftPath(draftPath);
  const yamlDraft = /^[A-Za-z0-9._/-]+$/.test(safeDraft) ? safeDraft : JSON.stringify(safeDraft);
  return `name: PubBug
on: [push, pull_request, workflow_dispatch]
permissions:
  contents: read
jobs:
  manuscript:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@v4
        with:
          path: paper
          fetch-depth: 0
          persist-credentials: false
      - uses: actions/checkout@v4
        with:
          repository: dnncha/pubbug
          ref: ${ref}
          path: checker
          persist-credentials: false
          sparse-checkout: |
            bin
            scripts
            src/lib
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - name: Install checker dependencies
        run: |
          mkdir -p checker/runtime
          npm install --prefix checker/runtime --ignore-scripts --no-audit --no-fund typescript@5.9.3 zod@4.6.6
          mv checker/runtime/node_modules checker/node_modules
      - name: Check manuscript
        working-directory: paper
        env:
          BASE: \${{ github.event.pull_request.base.sha || github.event.before }}
          DRAFT: ${yamlDraft}
        run: node ../checker/bin/revision.mjs "$DRAFT" "$BASE"
`;
}

export function gitlabWorkflow(revision: string, draftPath = "manuscript.md") {
  const ref = /^[a-f0-9]{40}$/.test(revision) ? revision : "main";
  return `pubbug:
  image: node:22-bookworm
  timeout: 5m
  variables:
    GIT_DEPTH: "0"
    DRAFT: ${JSON.stringify(sanitizeDraftPath(draftPath))}
  rules:
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'
    - if: '$CI_COMMIT_BRANCH && $CI_OPEN_MERGE_REQUESTS && $CI_PIPELINE_SOURCE == "push"'
      when: never
    - if: '$CI_COMMIT_BRANCH'
  script:
    - |
      set -eu
      checker="$(mktemp -d)"
      trap 'rm -rf "$checker"' EXIT
      git -C "$checker" init -q
      git -C "$checker" fetch -q --depth=1 https://github.com/dnncha/pubbug.git ${ref}
      git -C "$checker" checkout -q FETCH_HEAD -- bin scripts src/lib
      npm install --prefix "$checker" --ignore-scripts --no-audit --no-fund typescript@5.9.3 zod@4.6.6
      base="\${CI_MERGE_REQUEST_DIFF_BASE_SHA:-\${CI_COMMIT_BEFORE_SHA:-}}"
      node "$checker/bin/revision.mjs" "$DRAFT" "$base"
`;
}
