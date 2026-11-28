# NetWatch agent installer for Windows (PowerShell).
#   $env:NETWATCH_API_KEY="<key>"; irm https://<your-app>/install.ps1 | iex
$ErrorActionPreference = "Stop"

$Server = if ($env:NETWATCH_SERVER) { $env:NETWATCH_SERVER } else { "https://netwatch-beige.vercel.app" }
$Key    = $env:NETWATCH_API_KEY
$Dir    = if ($env:NETWATCH_DIR) { $env:NETWATCH_DIR } else { Join-Path $env:USERPROFILE "netwatch-agent" }

function Info($m) { Write-Host "> $m" -ForegroundColor Cyan }
function Fail($m) { Write-Host "x $m" -ForegroundColor Red; exit 1 }

if (-not $Key) { Fail "NETWATCH_API_KEY is not set. Copy the full command from the dashboard Settings page." }
$py = (Get-Command python -ErrorAction SilentlyContinue) ?? (Get-Command python3 -ErrorAction SilentlyContinue)
if (-not $py) { Fail "Python 3 is required. Install it from https://www.python.org/downloads/ (tick 'Add to PATH')." }

Info "Downloading the NetWatch agent from $Server ..."
New-Item -ItemType Directory -Force -Path $Dir | Out-Null
$tar = Join-Path $Dir "agent.tar.gz"
Invoke-WebRequest -Uri "$Server/netwatch-agent.tar.gz" -OutFile $tar -UseBasicParsing
# Windows 10+ ships tar.exe
tar -xzf $tar -C $Dir --strip-components=1
Remove-Item $tar -Force

Info "Setting up a Python environment ..."
& $py.Source -m venv (Join-Path $Dir ".venv")
$venvPy = Join-Path $Dir ".venv\Scripts\python.exe"
& $venvPy -m pip install -q --upgrade pip
& $venvPy -m pip install -q -r (Join-Path $Dir "requirements.txt")

# convenience launcher
$startPs = Join-Path $Dir "start.ps1"
@"
`$env:NETWATCH_SERVER="$Server"
`$env:NETWATCH_API_KEY="$Key"
& "$venvPy" "$(Join-Path $Dir "netwatch_agent.py")" `$args
"@ | Set-Content -Path $startPs -Encoding UTF8

Info "Installed to $Dir"
Info "Starting the agent now. Press Ctrl+C to stop."
Info "To block attackers from the dashboard, run PowerShell as Administrator and: & '$startPs'"
Write-Host ""
$env:NETWATCH_SERVER = $Server
$env:NETWATCH_API_KEY = $Key
& $venvPy (Join-Path $Dir "netwatch_agent.py")
