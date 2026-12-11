# LTZZZ WeCom gateway supervisor
# Restart policy: exponential backoff 5s -> 10s -> 20s ... capped at 300s.
# A run that stays up for >= 600s is treated as stable and resets backoff to 5s.
# Log rotation: before each start, rotate gateway.out.log / gateway.err.log when > 5MB; keep one .1 generation.
# Single-instance protection stays in src/gateway.mjs / src/instance.mjs (data/gateway.lock).
# Secrets: this script never prints .env values; node only receives the env-file path.

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$node = 'C:\Program Files\nodejs\node.exe'
$logDir = Join-Path $root 'logs'
$log = Join-Path $logDir 'gateway.out.log'
$err = Join-Path $logDir 'gateway.err.log'
$maxBytes = 5MB
$minBackoffSec = 5
$maxBackoffSec = 300
$stableRunSec = 600

# Optional override used only for drills; production keeps the default ".env".
$envFile = $env:GATEWAY_ENV_FILE
if (-not $envFile) { $envFile = '.env' }

New-Item -ItemType Directory -Force -Path $logDir | Out-Null

function Write-SupervisorLog {
  param([string]$Path, [string]$Message)
  try {
    $line = '[{0}] [supervisor] {1}' -f (Get-Date -Format 'o'), $Message
    Add-Content -LiteralPath $Path -Value $line -Encoding UTF8 -ErrorAction Stop
  } catch {
    # The supervisor must not die because a log file is briefly locked by another process.
  }
}

function Rotate-Log {
  param([string]$Path)
  try {
    if (-not (Test-Path -LiteralPath $Path)) { return }
    $item = Get-Item -LiteralPath $Path -ErrorAction Stop
    if ($item.Length -gt $maxBytes) {
      Move-Item -LiteralPath $Path -Destination ($Path + '.1') -Force -ErrorAction Stop
    }
  } catch {
    # Keep supervising even when the log file is locked; retry rotation on the next start.
  }
}

$backoffSec = $minBackoffSec

while ($true) {
  Rotate-Log -Path $log
  Rotate-Log -Path $err

  $startedAt = Get-Date
  Write-SupervisorLog -Path $log -Message ('starting gateway (backoff={0}s, env={1})' -f $backoffSec, $envFile)

  $exitCode = 0
  $prevEAP = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    & $node "--env-file=$envFile" 'src/gateway.mjs' 1>> $log 2>> $err
    $exitCode = $LASTEXITCODE
  } catch {
    $exitCode = 127
    Write-SupervisorLog -Path $err -Message ('failed to launch node: {0}' -f $_.Exception.Message)
  } finally {
    $ErrorActionPreference = $prevEAP
  }

  $ranSec = [int]((Get-Date) - $startedAt).TotalSeconds
  Write-SupervisorLog -Path $log -Message ('gateway exited code={0} after {1}s' -f $exitCode, $ranSec)

  if ($ranSec -ge $stableRunSec) {
    $backoffSec = $minBackoffSec
    Start-Sleep -Seconds 1
  } else {
    Start-Sleep -Seconds $backoffSec
    $backoffSec = [Math]::Min($backoffSec * 2, $maxBackoffSec)
  }
}
