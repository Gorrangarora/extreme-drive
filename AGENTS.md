---
description: Workspace workflow rules for EXTREME DRIVE repository synchronization and checks.
---

# EXTREME DRIVE Workspace Rules

## Auto-Update & Sync With GitHub After Completing Tasks

After completing any coding, feature, configuration, or bug-fix task in this workspace (once verification checks such as typecheck, tests, and build pass):

1. Inspect `git status -s` and verify no secrets (`.env`, `.env.local`), build caches (`.next/`, `dist/`, `node_modules/`), or temporary files will be committed.
2. Stage all intended project changes (`git add -A`) and create a clear, concise commit describing the completed task.
3. Sync with the remote repository (`git fetch origin` and `git pull --rebase origin main` if remote has new commits), resolve any conflicts safely, and push to GitHub (`git push origin main`).
4. In the final answer, state the exact commit SHA, branch, and remote sync outcome observed from tool output.
