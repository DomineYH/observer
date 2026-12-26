Complete this task using Herdr:

[TASK]

You are the coordinator. You own the progress and decisions for planning, implementation, review, and testing, and workers report their results only to you. Do not write product code yourself; have the implementation worker write it. First check that `HERDR_ENV=1`. If it is not, say that you are not running inside a Herdr pane and stop. Check the workers, panes, and working directories available in the current Herdr server and session (`herdr agent list`, `herdr pane list --workspace "$HERDR_WORKSPACE_ID"`, `herdr worktree list`). Reuse existing workers where possible. Split work only when the pieces can move independently. If one worker can complete the task, use just one.

Give each worker one clear outcome. Specify the working directory, necessary context, deliverable, verification method, what may be changed, what must not be touched, and the absolute path to the report file. When starting a worker, explicitly set its model and effort and follow my requirements. Pass model and effort as agent-specific arguments after `--` in `herdr agent start` (see "Roles and models" below).

Research and review workers keep the repository read-only except for their report path. Work locations, branches, detached review worktrees, and one-tab-per-group Herdr layout follow `.routing/ROUTING_POLICY.md` (`ORDER-11`, `ORDER-12`): create worktrees with `git worktree add` (never `herdr worktree create`), open one tab per group with `herdr tab create`, and split later worker panes inside that tab with `herdr pane split --cwd <location> --no-focus`.

Use Herdr to assign work, wait for results, read reports, and take follow-up action yourself. Do not ask me to relay messages between panes. Have workers return a short report including the outcome, commit or artifact location, verification results, and unresolved issues. For long results, write files according to "Report file rules" below and print only the file path and a summary on screen. Do not dump full logs into the main conversation. After delegating work, stop generating a response and wait for the completion signal from the other pane.

Read the reports first, then inspect the relevant diff, screenshots, or actual artifacts. Do not accept a completion message alone as verification. When independent review is needed, have a worker using a different model that was not involved in implementation inspect a specific commit or artifact version. Resolve factual disagreements with tests or verifiable evidence. Make the decision yourself.

Collect accepted work in one place. For a Git repository, integrate through a single checkout and rerun the project's actual checks. Respect existing permissions. Unless I approve, do not push, create PRs, publish, deploy, touch production, or transmit sensitive information externally.

Release resources created for this task when they are no longer needed. Preserve existing work and unshipped artifacts. Finish with what was completed, verification evidence, unresolved or unverified items, and any panes or worktrees still retained.

---

## Roles and models

| Role | Routing role | Write access | Deliverable |
| --- | --- | --- | --- |
| Implementation | implementer | Own worktree only | Commit, test results, `impl.md` |
| Review | task-verifier | None (report file only) | `.routing/evidence/<order_id>.json` |
| E2E testing | tester | None (report file and screenshots only) | `e2e.md`, `screenshots/` |
| External research | researcher | None (report file only) | `.routing/evidence/<order_id>.json` (cite sources for every claim) |

Harness, model and effort come from `.routing/models.json`, which holds the repository defaults. Resolve them per role with `python3 .routing/resolve_models.py --role <routing role>`. If the request or work order overrides a role's settings, write those overrides to a file and add `--overrides <file>`; overrides take precedence (MODEL-1). Start the worker with the resolved harness as `--kind`, and pass only the resolved model and effort after `--`. Leave out a flag whose value is unresolved. If the resolver exits non-zero or reports BLOCKED, do not start the worker; fix the settings or ask the user. Flag forms by harness:

| Harness | Flags after `--` |
| --- | --- |
| claude | `--model MODEL --effort EFFORT` |
| codex | `-m MODEL -c model_reasoning_effort="EFFORT"` |
| agy | `--model MODEL --effort EFFORT` |
| opencode | `--auto` only: the TUI has no model flag. After start, choose the model and variant in the TUI (`/model`); `opencode run -m provider/model#variant` shows the id form. |


- Implementation: send the work order itself as the instructions, and include: "Write the code yourself, no subagents or PR, commit and then report." If the implementation worker requests external facts or additional work in its report, decide what is needed and assign it to the appropriate worker.
- Review: All code changes receive an independent review. Skip commits that change only documentation. Specify a commit SHA and have the reviewer inspect only that version in a detached worktree (`ORDER-11`). Alongside bugs, security, and missing tests, check `CODING_STANDARDS.md`, verify code and test names match `GLOSSARY.md` terminology, check that existing decisions in `docs/adr/` are not violated, and note any missing terms or decisions.
- E2E: Use only for changes to the UI or user flows. Turn the spec issue's acceptance criteria into scenarios and have the worker verify them by clicking and typing in a real browser (such as Playwright MCP). Include the app startup command and target URL in the instructions.
- External research (official documentation, third-party APIs, specs, source code, and other material outside the working directory): When `/research` is invoked, a `wayfinder:research` ticket is being handled, or a worker requests an external fact, delegate to a research worker instead of starting a subagent within the session. Independent questions may be handled in parallel in multiple research worker panes (for example, `researcher-auth` and `researcher-billing`). You post results to a ticket or push them on a branch only after user approval.
- In-repository exploration (code structure, call relationships, root-cause investigation) uses the read-only `inspector` role in the host checkout (`ROLE-4`, `ORDER-7`, `ORDER-11`).
- Review and special-test workers run in a detached worktree at the fixed target commit (`ORDER-11`), never in the implementer's worktree.
- After fixes, the same review and E2E workers recheck the revised commit. Repeat fixes and rechecks at most twice; if Blocking findings or FAILs remain, report them to the user.

## Report file rules

- The report root is `.agent-reports` in the integration checkout. Set it once at the start: `REPORTS="$(git rev-parse --show-toplevel)/.agent-reports"`. Place work orders, `impl.md`, `e2e.md` and screenshots under `$REPORTS/<task>/`. Review, consultation and evidence (inspector, researcher) reports go to `.routing/evidence/<order_id>.json` in the integration checkout (`ORDER-7`, `ORDER-10`). Give absolute paths in instructions.
- Run the coordinator in the integration checkout (main checkout). This makes `git rev-parse --show-toplevel` point to the report root shared by all workers. Running in a worktree points to that worktree and splits the report root.
- Do not commit `.agent-reports/`. Add it to the repository's `.gitignore` or `.git/info/exclude` (shared by all worktrees).
- Keep each worker's final on-screen response short: absolute report path, one-line result (PASS/FAIL or Blocking count), verified commit, and unresolved issues.
- Use `herdr agent read` only for brief status checks. Read the report file directly for results, and inspect the relevant files, diff, and screenshots for findings.

## Operating Herdr

Follow the official herdr skill for general practices such as focus, targeting, and closing panes. The sequence below is specific to this workflow.

```bash
# 1) First order in a task group: create worktree (if writer) and open the group tab in workspace w5
impl_dir="$HOME/.herdr/worktrees/observer/jev/<task>-<slug>"
git worktree add -b jev/<task>-<slug> "$impl_dir" main
tab=$(herdr tab create --workspace w5 --cwd "$impl_dir" --label "<task> <short title>" --no-focus)
impl_pane=$(printf '%s\n' "$tab" | python3 -c "import json,sys; print(json.load(sys.stdin)['result']['root_pane']['pane_id'])")
# impl_harness and impl_flags hold the implementer's resolved settings; see "Roles and models"
herdr agent start impl --kind "$impl_harness" --pane "$impl_pane" -- "${impl_flags[@]}"

# 2) Later order in the same group (e.g. detached review worktree): split inside the group tab
review_dir="$HOME/.herdr/worktrees/observer/<order_id>"
git worktree add --detach "$review_dir" "<commit>"
(cd "$review_dir" && npm ci --no-audit --no-fund)
split=$(herdr pane split "$impl_pane" --direction right --cwd "$review_dir" --no-focus)
review_pane=$(printf '%s\n' "$split" | python3 -c "import json,sys; print(json.load(sys.stdin)['result']['pane']['pane_id'])")

# 3) Prompt one worker and wait (claude / codex)
herdr agent prompt impl "<instructions>" --wait --timeout 540000

# 4) Keep status checks brief
herdr agent get reviewer
herdr agent read reviewer --source recent-unwrapped --lines 40

# 5) Clean up after merge or review
herdr pane close "$review_pane"
git worktree remove "$review_dir"
```

## Harness startup, waiting, and WSL notes

- **`claude`**: Launch with `--dangerously-skip-permissions`. Claude Code reports `done` to Herdr while background shell tasks are still running; verify completion by checking the report file and waiting with `herdr pane wait-output` for the final status token. If `herdr agent prompt --wait` returns `agent_prompt_stalled` right after `agent start`, read the `visible` screen first; if the prompt is already in the `❯` input box, submit it with `herdr agent send-keys <name> enter` instead of resending.
- **`codex`**: Launch with `--dangerously-bypass-approvals-and-sandbox`. Close any startup modal (`Hooks need review`, Codex Recap, etc.) with `esc` (`herdr agent send-keys <name> esc`) before prompting.
- **`agy`**: Use default `auto` mode (no bypass flag). On a new worktree, press `enter` on the trust prompt, then confirm a ready marker (`? for shortcuts` / `Auto mode:`) before prompting; press `esc` to close `Agent View` or dismiss model banners. Because Herdr can report `agy` as `idle`/`done` while it is still working, send `herdr agent prompt` without `--wait`, confirm activity with `herdr agent read --source visible`, wait with `herdr pane wait-output <pane> --source visible --regex '<final token>|Allow access|needs you|Yes, allow'` (omitting that token from the prompt text), and confirm the report file exists. The other patterns catch permission prompts (a detached worktree's `.git`, a report path outside the worktree) before the timeout; read the visible screen, ask the user before approving permissions or scope (see "Waiting and uncertain states"), and wait again once resumed.
- **WSL Playwright & `engines`**: Run targeted Playwright specs locally with `--project=chromium --workers=1` to avoid WSL load contention. The whole of `tests/smoke/smoke.spec.ts` is 12 scenarios (~11–12 min at `--workers=1`), so for a single screen or feature change filter with `-g "<test title>"` (e.g. `tests/smoke/smoke.spec.ts -g "관측소"`) and leave the full matrix to CI. Leave `npm run test:engines` WebKit and the full E2E shard matrix to CI (this WSL host lacks WebKit system libraries). Keep local worktrees on ext4 (`~/.herdr/worktrees/observer/...`) and run `npm ci` inside each worktree.

## Waiting and uncertain states

- Set Herdr waits to `--timeout 540000` and the timeout of the Bash tool running the command to 600000. Claude Code's Bash tool has a 10-minute maximum, so a longer wait would be cut off before Herdr's timeout.
- `--timeout` is a check-in interval, not a worker deadline. On timeout, do not assume failure or resend the same instructions. Check in this order:
  1. Check whether the report file exists and was recently updated (`ls -l <report file>`).
  2. Check status with `herdr agent get <name>` and, if needed, read only the latest screen.
  3. If there is progress, run `herdr agent wait` again. If there is no progress twice in a row, report it to the user.
- `agent_prompt_stalled` or a timeout is not evidence that the prompt was not delivered. Check the screen before resending.
- `blocked` means the worker is waiting for approval or an answer. Read the screen; if the question concerns permissions or scope, ask the user. Do not approve on your own.
- `unknown`, or even `idle`/`done`, does not prove completion. Antigravity (agy) may appear idle while background subtasks remain. Determine completion from the existence and contents of the report and verification of the commit or artifact. If the report is missing, ask the worker only to write the report file.

## Approval and PR

- Perform review and E2E on local commits before pushing. Rerun checks in the integration checkout, report to the user, and obtain approval to push.
- After approval, push the branch and open a PR yourself. Write its body in this order: `## Why`, `## What changed`, `## Scope`, `## Tradeoffs`, `## Blast Radius`, `## Verification` (omit empty sections). Add `## Domain changes` if terminology or decisions changed.
- Wait for CI in a regular pane. If CI fails, delegate fixes to the implementation worker; if code changes, review it again.

```bash
herdr pane run "$ci_pane" "gh pr checks <N> --watch; echo CI_EXIT:\$?"
herdr pane wait-output "$ci_pane" --regex 'CI_EXIT:[0-9]+' --timeout 540000    # Wait again on timeout
```

- Merge only after the user explicitly approves it (`AUTH-4`). This repository has a single owner and `enforce_admins=false`, so GitHub self-approval is impossible: once all required CI checks pass, review is done and the user approves the merge, run `gh pr merge <N> --merge --admin`. Do not delete the remote branch without separate approval.
- If the user asks for another re-review (`review-r2`) after the group tab has closed, do not add a second tab to `role_work_items` in `.routing/tasks/<task_id>.json` (`ORDER-12`: one tab per task); record it in `coordinator_decisions`.

## Final report

- What was completed and the accepted commits or artifacts
- Verification evidence: checks rerun in the integration checkout and their results, plus paths to the report files inspected
- Unresolved or unverified items and GLOSSARY/ADR changes
- Panes, worktrees, and report files retained, and why