---
description: Workspace workflow rules for EXTREME DRIVE repository synchronization and checks.
---

# EXTREME DRIVE Workspace Rules

## Auto-Update & Sync With GitHub & Vercel After Completing Tasks

After completing any coding, feature, configuration, or bug-fix task in this workspace (once verification checks such as typecheck, tests, and build pass):

1. Inspect `git status -s` and verify no secrets (`.env`, `.env.local`), build caches (`.next/`, `dist/`, `node_modules/`), or temporary files will be committed.
2. Stage all intended project changes (`git add -A`) and create a clear, concise commit describing the completed task.
3. Sync with the remote repositories:
   - Fetch and pull/rebase `origin main` (`git fetch origin` and `git pull --rebase origin main` if remote has new commits), resolving any conflicts safely.
   - Push to GitHub (`git push origin main`).
   - If the `vercel` remote (`extreme-drivee.git`) exists, push `main` to `vercel main` (`git push vercel main`) to trigger the linked Vercel Git deployment automatically.
4. Update & verify Vercel with the new changes:
   - Check project `extreme-drivee` (`prj_gmmNB8VBjfE1JWbEslTFokfnjJuZ`) via Vercel MCP (`list_deployments` / `get_deployment`) for the pushed commit SHA and confirm the production deployment builds and reaches `READY` without errors.
   - If `.vercel/project.json` is linked and Vercel CLI is authenticated, you may also run `npx vercel --prod --yes` as a fallback.
   - If Vercel CLI authentication or project permissions block deployment, report the exact error and stop without bypassing access controls.
5. In the final answer, state the exact commit SHA, branch, GitHub sync outcome, and Vercel deployment status/URL observed from tool output.
