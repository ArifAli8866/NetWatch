// Bundles the Python agent into public/netwatch-agent.tar.gz so the web app can
// serve a one-line installer (curl .../install.sh | bash). Runs at prebuild.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";

const agentDir = "../agent";
if (!existsSync(agentDir)) {
  console.warn("[bundle-agent] ../agent not found, skipping (ok on Vercel if agent is bundled separately)");
  process.exit(0);
}
mkdirSync("public", { recursive: true });
execFileSync(
  "tar",
  [
    "-czf",
    "public/netwatch-agent.tar.gz",
    "-C",
    "..",
    "--exclude=agent/.env",
    "--exclude=agent/.venv",
    "--exclude=__pycache__",
    "--exclude=*.pyc",
    "agent",
  ],
  { stdio: "inherit" },
);
console.log("[bundle-agent] wrote public/netwatch-agent.tar.gz");
