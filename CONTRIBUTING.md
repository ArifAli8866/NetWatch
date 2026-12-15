# Contributing to NetWatch

This is the CN lab project of a six-person team. Every member owns one module
(see the proposal, section 8) and has one task in **[docs/TEAM_TASKS.md](docs/TEAM_TASKS.md)**.
This guide explains how to set up the project, do your task and send a pull request (PR)
without breaking anything.

> **Using an AI assistant (Claude, ChatGPT, Copilot…)?** Give it this file and your task
> section from `docs/TEAM_TASKS.md`. Ask it to explain each change to you: you should be able
> to explain every line of your PR in the demo.

---

## 1. Ground rules (read these first)

1. **Never push to `main`.** All work goes through a branch and a PR. `main` is protected and
   every merge deploys to the live site automatically.
2. **One task = one branch = one PR.** Keep PRs small and focused.
3. **Only change the files listed for your task.** That keeps PRs from conflicting. If you
   really need another file, say why in the PR description.
4. **Don't change these without asking the team lead:** `web/src/lib/db/schema.ts`,
   `web/src/lib/db/index.ts`, `web/src/auth.ts`, `web/src/lib/agent-auth.ts`,
   `web/src/lib/tenant.ts`, `.github/`, `vercel.json`, `package.json` dependencies.
5. **Never commit secrets:** no `.env`, `.env.local`, API keys, passwords or database URLs.
6. **The checks must pass** (section 5). A PR with a red ❌ can't be merged.
7. **Monitor only networks you own** or have permission to test (proposal, section 11).

---

## 2. One-time setup

You need **Git**, **Node.js 22+**, **Python 3.10+** and the **GitHub CLI** (`gh`, optional but easy).

```bash
# Use the email of YOUR GitHub account so the commits show up as yours
git config --global user.name  "Your Name"
git config --global user.email "your-github-email@example.com"

# Get the code (you have access as a collaborator)
git clone https://github.com/ArifAli8866/NetWatch.git
cd NetWatch
```

### Run the dashboard locally (no database account needed)

```bash
cd web
npm install
cp .env.example .env.local
# put any random text after AUTH_SECRET= and AGENT_API_KEY= in .env.local, e.g.:
#   AUTH_SECRET=dev-secret-123
#   AGENT_API_KEY=dev-agent-key
npm run dev
```

Open <http://localhost:3000> and **sign up** with any email. With no `DATABASE_URL`
the app uses a built-in local database stored in `web/.data/`, so you can't break the
real site.

### Feed it data with the simulator (second terminal)

```bash
cd agent
python3 -m venv .venv && source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

In the dashboard open **Connect agent**, copy *your* key (it looks like `nw1234abcd5678.…`), then:

```bash
NETWATCH_SERVER=http://localhost:3000 NETWATCH_API_KEY='<your key>' \
  python3 netwatch_agent.py --simulate --backfill 24
```

Windows PowerShell:

```powershell
$env:NETWATCH_SERVER="http://localhost:3000"; $env:NETWATCH_API_KEY="<your key>"
python netwatch_agent.py --simulate --backfill 24
```

Now the dashboard is full of realistic devices, traffic and alerts.

---

## 3. Do your task

```bash
git checkout main
git pull origin main                         # start from the latest code
git checkout -b <your-github-username>/<short-task-name>
# example: git checkout -b Farhan3557/presence-tracker
```

Write the code for your task, then run the checks in section 5.

Commit with a clear message that says what changed:

```bash
git add <the files you changed>              # avoid "git add ." so nothing extra sneaks in
git commit -m "Agent: keep devices online until they miss two sweeps"
```

Several small commits are fine; they are squashed into one when merged.

---

## 4. Send the pull request

```bash
# 1. Bring in anything merged since you started (avoids conflicts)
git fetch origin
git rebase origin/main
#    If Git reports a conflict: open the file, keep the right lines, remove the
#    <<<<<<< ======= >>>>>>> markers, then:  git add <file> && git rebase --continue

# 2. Push your branch
git push -u origin <your-branch-name>
#    After a rebase, if the push is rejected:  git push --force-with-lease

# 3. Open the PR
gh pr create --fill          # or open the link Git printed and click "Create pull request"
```

Fill in the PR template: what it does, the task number, `Closes #<issue>` and how you tested it.

### After you open it

- **CI runs automatically** (about 3 minutes): Python tests, lint, type check and build.
  Click *Details* next to a red ❌ to see what failed, fix it, commit and push again.
  The PR updates by itself.
- **Vercel posts a preview link.** It's your version of the site, using a separate
  preview database, so test away. Put a screenshot in the PR.
- **The team lead reviews it.** If changes are requested, push more commits to the same branch.
- When it is approved and green, the lead clicks **Squash and merge**. The branch is
  deleted automatically and the live site updates in about a minute.

---

## 5. Checks to run before pushing

```bash
# Agent (from the agent/ folder)
python3 -m compileall -q netwatch netwatch_agent.py
python3 -m unittest discover -s tests -v

# Web (from the web/ folder)
npx eslint src tests --max-warnings=0
npx next typegen           # generates PageProps/LayoutProps types (needed once per new page)
npx tsc --noEmit
npm test
npm run build              # optional locally; CI always runs it
```

These are exactly what CI runs, so if they pass locally the PR goes green.

---

## 6. Code style

- **Python (agent):** type hints, small functions, a docstring on each public function.
  Every new rule or parser gets a unit test in `agent/tests/` that runs without root or a network.
- **TypeScript (web):** Next.js App Router with server components by default; add
  `"use client"` only for interactive parts. Use the existing UI pieces in
  `web/src/components/ui.tsx` and the CSS classes in `globals.css` (`card`, `btn`,
  `btn-primary`, `input`…) so the design stays consistent.
- **Data is per account.** Every database query must filter by the signed-in user
  (`currentUid()` from `web/src/lib/tenant.ts`); `web/src/lib/queries.ts` has examples.
- **Note:** this is **Next.js 16**, which differs from older versions. If your AI suggests
  `middleware.ts`, `getServerSideProps` or `pages/`, it is out of date; read
  `web/node_modules/next/dist/docs/` or copy patterns from existing files.

---

## 7. Project map

| Folder | What lives there |
|---|---|
| `agent/netwatch_agent.py` | Agent main loop |
| `agent/netwatch/` | `discovery`, `latency`, `portscan`, `detector`, `defence`, `tools`, `alerts`, `checks`, `monitor`, `monitor_config`, `monitor_cli`, `cli`, `simulator`, `platform` |
| `agent/tests/` | Unit tests (crafted packets, no root needed) |
| `web/src/app/` | Pages (`page.tsx`) and API routes (`api/*/route.ts`) |
| `web/src/app/actions.ts` | Server actions (buttons and forms) |
| `web/src/lib/` | Database, queries, agent ingest, auth helpers |
| `web/src/components/` | UI components and charts |
| `docs/` | Architecture, API and user docs |

Questions? Ask in the group, or comment on your issue on GitHub.
