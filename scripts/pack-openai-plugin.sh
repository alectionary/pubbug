#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../plugins/pubbug"
zip -q -X - .codex-plugin/plugin.json .mcp.json assets/icon.png skills/pubbug/SKILL.md
