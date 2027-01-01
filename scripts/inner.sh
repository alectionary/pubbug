#!/usr/bin/env bash
set -uo pipefail

repository_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repository_root"

base="${1:-origin/main}"
merge_base="$(git merge-base "$base" HEAD 2>/dev/null || git rev-parse HEAD)" || exit 1
tracked="$(git diff --name-only --no-renames "$merge_base" --)" || exit 1
untracked="$(git ls-files --others --exclude-standard)" || exit 1
changed="$(printf '%s\n' "$tracked" "$untracked" | sort -u | sed '/^$/d')" || exit 1
if [[ -z "$changed" ]]; then
  echo "Nothing changed against $base."
  exit 0
fi

sh_files=()
py_files=()
js_files=()
lint_files=()
node_tests=()
py_tests=()
typecheck_needed=0
articles_changed=0
net_changed=0

add_node_test() {
  local candidate="$1" existing
  [[ -f "$candidate" ]] || return 0
  for existing in ${node_tests[@]+"${node_tests[@]}"}; do [[ "$existing" == "$candidate" ]] && return 0; done
  node_tests+=("$candidate")
}

add_py_test() {
  local candidate="$1" existing
  [[ -f "$candidate" ]] || return 0
  for existing in ${py_tests[@]+"${py_tests[@]}"}; do [[ "$existing" == "$candidate" ]] && return 0; done
  py_tests+=("$candidate")
}

while IFS= read -r file; do
  [[ -f "$file" ]] || continue
  case "$file" in
    *.sh|.githooks/*) sh_files+=("$file") ;;
    *.py)
      py_files+=("$file")
      case "$file" in
        scripts/test-*.py) add_py_test "$file" ;;
        scripts/*.py)
          stem="$(basename "${file%.py}")"
          add_py_test "scripts/test-${stem}.py"
          ;;
      esac
      ;;
    *.mjs|*.cjs|*.js)
      js_files+=("$file")
      case "$file" in
        src/*|scripts/*|bin/*|store/*|extension/*|formal/*|postcss.config.mjs) lint_files+=("$file") ;;
      esac
      case "$file" in
        scripts/*.test.mjs) add_node_test "$file" ;;
        scripts/*.mjs|store/*.mjs|bin/*.mjs)
          stem="$(basename "${file%.*}")"
          add_node_test "scripts/${stem}.test.mjs"
          while IFS= read -r importer; do
            add_node_test "$importer"
          done < <(grep -rlE "(from|import)[^[:cntrl:]]*${stem}" scripts --include='*.test.mjs' 2>/dev/null | head -n 10)
          ;;
      esac
      ;;
    *.ts|*.tsx)
      typecheck_needed=1
      case "$file" in
        src/*|scripts/*|bin/*|store/*|extension/*|formal/*|next.config.ts) lint_files+=("$file") ;;
      esac
      stem="$(basename "${file%.*}")"
      while IFS= read -r importer; do
        add_node_test "$importer"
      done < <(grep -rlE "(from|import)[^[:cntrl:]]*${stem}" scripts --include='*.test.mjs' 2>/dev/null | head -n 10)
      ;;
    package.json|tsconfig.json)
      typecheck_needed=1
      ;;
    data/*) articles_changed=1 ;;
    NET.md) net_changed=1 ;;
  esac
done <<< "$changed"

status=0
started=$SECONDS

if (( ${#sh_files[@]} > 0 )); then
  for f in "${sh_files[@]}"; do
    bash -n "$f" || status=1
  done
fi

if (( ${#js_files[@]} > 0 )); then
  for f in "${js_files[@]}"; do
    node --check "$f" || status=1
  done
fi

if (( ${#py_files[@]} > 0 )); then
  python3 -B -m py_compile "${py_files[@]}" || status=1
  if command -v ruff >/dev/null 2>&1; then
    ruff check --no-cache --select E9,F -q "${py_files[@]}" || status=1
  fi
fi

if [[ -x node_modules/.bin/oxlint ]]; then
  if (( typecheck_needed )); then
    pnpm check || status=1
  elif (( ${#lint_files[@]} > 0 )); then
    ./node_modules/.bin/oxlint --deny-warnings "${lint_files[@]}" || status=1
  fi
fi

if (( articles_changed )); then
  node scripts/check-articles.mjs || status=1
fi

if (( net_changed )); then
  python3 scripts/netcheck.py NET.md || status=1
fi

if (( ${#py_tests[@]} > 0 )); then
  echo "scoped python tests: ${py_tests[*]}"
  for t in "${py_tests[@]}"; do
    python3 -B "$t" || status=1
  done
fi

if (( ${#node_tests[@]} > 0 )); then
  echo "scoped node tests (${#node_tests[@]}): ${node_tests[*]}"
  node scripts/run-node-tests.mjs "${node_tests[@]}" || status=1
fi

echo "inner loop finished in $((SECONDS - started))s with exit $status"
exit "$status"
