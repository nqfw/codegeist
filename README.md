# Decision Drift Detector — Atlassian Forge Decision Ledger

**AI can think, but knowing what to do takes context.**

Jira and Confluence don't store a *decision* as a first-class object — decisions live buried in comments, pages, or people's heads. Weeks later, someone who never saw the thread builds the opposite. **Decision Drift Detector** records explicit decisions in a structured **Decision Ledger**, watches new/edited Jira issues for contradictions, and surfaces evidence-backed flags at the exact moment they would cause rework.

## Core Loop: Capture → Detect → Resolve → Trace

1. **Capture (Explicit Sources Only)**
   - `Decision:` blocks in Jira comments (`avi:jira:commented:issue`)
   - Confluence decision templates/pages (`avi:confluence:created:page`, `avi:confluence:updated:page`)
   - One-click **Mark as Decision** action (`jira:issueAction`)
2. **Detect Drift (Precision over Recall)**
   - Runs on `avi:jira:created:issue` and `avi:jira:updated:issue`
   - Surfaces a `jira:issuePanel` flag **only** on high-confidence contradictions (e.g. `Conflicts with D-14`), always citing the exact source quote, author, date, and thread link — never a bare risk percentage.
3. **Resolve (Immutable History)**
   - **Amend Ticket**: align the ticket with the active decision.
   - **Supersede Decision**: record a new decision with a written reason. The old decision is marked `superseded` and never deleted.
   - **Dismiss**: one-click dismiss.
4. **Trace the Why (Rovo Agent: Decision Historian)**
   - `rovo:agent` (`decision-historian-agent`) with `trace-decision-lineage` and `search-decisions` actions answers *"Why do we use X?"* with the full lineage: original decision, who challenged it, why it changed, and source links.
5. **Teamwork Graph (Stretch Hook)**
   - `forge/src/services/teamworkGraph.ts` models `DECIDES_FOR`, `SUPERSEDES`, and `FLAGGED_ON` edges behind `ENABLE_TEAMWORK_GRAPH=true`.

## Repository Structure

- `forge/` — Complete Atlassian Forge app (`manifest.yml`, triggers, Rovo agent actions, Jira issue panel resolver, Forge Storage ledger).
- `src/` — Interactive **Decision Drift Studio** (also serves as the Forge Custom UI bundle in `dist/`), preloaded with a clearly labelled **Seeded Demo Dataset** and **Q3 Rework Replay**.

## Local Run & Verification

```bash
npm install
npm run lint
npm run test
npm run build
npm run dev
```

## Deploy to Atlassian Forge

```bash
npm run build
cd forge
npm install
npm run build
forge register
forge deploy
forge install
```
