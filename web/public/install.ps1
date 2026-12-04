# NetWatch agent installer for Windows.
#   $env:NETWATCH_API_KEY="<key>"; irm https://<your-app>/install.ps1 | iex
#
# Works on Windows PowerShell 5.1 (built into Windows 10/11) and PowerShell 7.
# Keep it 5.1-compatible: no `??`, `?.`, `&&`, `||` or ternaries.
$ErrorActionPreference = "Stop"
# Older Windows builds default to TLS 1.0, which Vercel refuses.
try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch { }

$Server = if ($env:NETWATCH_SERVER) { $env:NETWATCH_SERVER } else { "https://netwatch-beige.vercel.app" }
$Key    = $env:NETWATCH_API_KEY
$Dir    = if ($env:NETWATCH_DIR) { $env:NETWATCH_DIR } else { Join-Path $env:USERPROFILE "netwatch-agent" }

function Info($m) { Write-Host "> $m" -ForegroundColor Cyan }
# `throw`, not `exit`: under `irm | iex`, exit would close the user's PowerShell window.
function Fail($m) { Write-Host "x $m" -ForegroundColor Red; throw "NetWatch install stopped: $m" }

# Returns the command (exe + args) of a working Python 3, or $null.
# Skips the Microsoft Store "python.exe" placeholder, which exists but is not Python.
function Find-Python {
    $candidates = @(@("py", "-3"), @("python"), @("python3"))
    foreach ($c in $candidates) {
        if (-not (Get-Command $c[0] -ErrorAction SilentlyContinue)) { continue }
        $exe = $c[0]
        $pre = @()
        if ($c.Count -gt 1) { $pre = $c[1..($c.Count - 1)] }
        $old = $ErrorActionPreference
        $ErrorActionPreference = "Continue"
        try {
            $v = & $exe @pre -c "import sys; print(sys.version_info[0])" 2>$null
            if ($LASTEXITCODE -eq 0 -and "$v".Trim() -eq "3") {
                $found = @($exe) + $pre
                return , $found   # leading comma keeps a 1-item array from being unrolled
            }
        } catch { } finally { $ErrorActionPreference = $old }
    }
    return $null
}

function Run($what, $exe, [string[]]$argv) {
    & $exe @argv
    if ($LASTEXITCODE -ne 0) { Fail "$what failed (exit code $LASTEXITCODE)." }
}

if (-not $Key) { Fail "NETWATCH_API_KEY is not set. Copy the full command from the dashboard's Connect agent page." }

$py = Find-Python
if (-not $py) {
    Fail "Python 3 is required. Install it from https://www.python.org/downloads/ (tick 'Add python.exe to PATH'), then open a new PowerShell window and run the command again."
}
$pyExe  = $py[0]
$pyArgs = @()
if ($py.Count -gt 1) { $pyArgs = $py[1..($py.Count - 1)] }

Info "Downloading the NetWatch agent from $Server ..."
New-Item -ItemType Directory -Force -Path $Dir | Out-Null
$tar = Join-Path $Dir "agent.tar.gz"
Invoke-WebRequest -Uri "$Server/netwatch-agent.tar.gz" -OutFile $tar -UseBasicParsing
if (-not (Get-Command tar -ErrorAction SilentlyContinue)) { Fail "tar.exe was not found. Update Windows 10 to version 1803 or newer." }
Run "Extracting the agent" "tar" @("-xzf", $tar, "-C", $Dir, "--strip-components=1")
Remove-Item $tar -Force

Info "Setting up a Python environment (first run takes a minute) ..."
$venv = Join-Path $Dir ".venv"
Run "Creating the Python environment" $pyExe ($pyArgs + @("-m", "venv", $venv))
$venvPy = Join-Path $venv "Scripts\python.exe"
Run "Upgrading pip" $venvPy @("-m", "pip", "install", "-q", "--disable-pip-version-check", "--upgrade", "pip")
Run "Installing the agent's packages" $venvPy @("-m", "pip", "install", "-q", "--disable-pip-version-check", "-r", (Join-Path $Dir "requirements.txt"))

# Launcher: a .cmd file is not affected by PowerShell's script execution policy.
$agentPy = Join-Path $Dir "netwatch_agent.py"
$startCmd = Join-Path $Dir "start.cmd"
@"
@echo off
set "NETWATCH_SERVER=$Server"
set "NETWATCH_API_KEY=$Key"
$(if ($env:NETWATCH_SUBNET) { "set ""NETWATCH_SUBNET=$($env:NETWATCH_SUBNET)""" })
"$venvPy" "$agentPy" %*
"@ | Set-Content -Path $startCmd -Encoding ASCII

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)

Info "Installed to $Dir"
if (-not $isAdmin) {
    Info "Tip: to block attackers from the dashboard, run PowerShell as Administrator and start: & '$startCmd'"
}
Info "To start the agent again later: & '$startCmd'"
Info "Starting the agent now. Press Ctrl+C to stop."
Write-Host ""
$env:NETWATCH_SERVER = $Server
$env:NETWATCH_API_KEY = $Key
& $venvPy $agentPy
