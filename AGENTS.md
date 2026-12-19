---
description: Workspace workflow rules for EXTREME DRIVE repository synchronization and checks.
---

# EXTREME DRIVE Workspace Rules

## Auto-Update & Sync With GitHub & Vercel After Completing Tasks

After completing any coding, feature, configuration, or bug-fix task in this workspace (once verification checks such as typecheck, tests, and build pass):

1. Inspect `git status -s` and verify no secrets (`.env`, `.env.local`), build caches (`.next/`, `dist/`, `node_modules/`), or temporary files will be committed.
2. Stage all intended project changes (`git add -A`) and create a clear, concise commit describing the completed task.
3. Sync with the remote repository (`git fetch origin` and `git pull --rebase origin main` if remote has new commits), resolve any conflicts safely, and push to GitHub (`git push origin main`).
4. Update Vercel with the new changes:
   - If `.vercel/project.json` is linked and Vercel CLI is authenticated, run a production deployment (`npx vercel --prod --yes`) or verify the auto-triggered Git deployment via Vercel MCP (`list_deployments` / `get_deployment`) for the pushed commit SHA.
   - If the GitHub repository is connected to Vercel via Git integration, confirm the latest production deployment builds and reaches `READY` without errors.
   - If Vercel CLI authentication or project permissions block deployment, report the exact error and stop without bypassing access controls.
5. In the final answer, state the exact commit SHA, branch, GitHub sync outcome, and Vercel deployment status/URL observed from tool output.
