# pstack model configuration

This project's sheet. In this repository it replaces the user's pstack-models.md; ignore that sheet's lines.

Per-role model overrides for pstack skills in PubBug. Each role defaults to `inherit-parent` so any runtime uses the parent session's model. Edit a line to pin a model or reasoning effort suffix (such as `opus @xhigh`). Delete a line to fall back to the skill default. `default effort: session` keeps the parent session's reasoning effort. `session hook: on` enables the pstack SessionStart routing hook (override with `PSTACK_SESSION_HOOK=off`).

feature, refactoring: inherit-parent
bug-fix: inherit-parent
perf-issue: inherit-parent
hillclimb: inherit-parent
judgment and prose: inherit-parent
strongest judgment: inherit-parent
arena runners: inherit-parent, inherit-parent
arena cross-judge pool: opus, sonnet, haiku
swarm workers: inherit-parent
interrogate reviewers: inherit-parent, inherit-parent
thermos reviewers: inherit-parent
no-comments reviewer: inherit-parent

default effort: session
session hook: on
