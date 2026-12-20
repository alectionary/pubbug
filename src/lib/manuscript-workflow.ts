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
