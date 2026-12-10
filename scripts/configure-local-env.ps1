# Securely configure local BahtFlow credentials in .env.local
# Secrets are read with masked input and never echoed to stdout or chat.

$envFile = Join-Path $PSScriptRoot "..\.env.local"
if (-not (Test-Path $envFile)) {
  New-Item -ItemType File -Path $envFile -Force | Out-Null
}

function Set-EnvVar([string]$Path, [string]$Key, [string]$Value) {
  if ([string]::IsNullOrWhiteSpace($Value)) { return }
  $lines = Get-Content $Path -ErrorAction SilentlyContinue
  $updated = $false
  $out = @()
  foreach ($line in $lines) {
    if ($line -match "^$([regex]::Escape($Key))=") {
      $out += "$Key=$Value"
      $updated = $true
    } else {
      $out += $line
    }
  }
  if (-not $updated) {
    $out += "$Key=$Value"
  }
  Set-Content -Path $Path -Value $out -Encoding UTF8
}

Write-Host "BahtFlow Secure Local Configuration (.env.local)" -ForegroundColor Yellow
Write-Host "Leave any prompt blank and press Enter to skip it.`n"

$cdpProjectId = Read-Host "1. NEXT_PUBLIC_CDP_PROJECT_ID (Coinbase CDP Portal -> Project Settings)"
$dflowKeySec = Read-Host "2. DFLOW_API_KEY (masked input)" -AsSecureString
$dflowKeyPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($dflowKeySec)
try {
  $dflowKey = [Runtime.InteropServices.Marshal]::PtrToStringAuto($dflowKeyPtr)
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($dflowKeyPtr)
}

if (-not [string]::IsNullOrWhiteSpace($cdpProjectId)) {
  Set-EnvVar $envFile "NEXT_PUBLIC_CDP_PROJECT_ID" $cdpProjectId.Trim()
  Write-Host "Saved NEXT_PUBLIC_CDP_PROJECT_ID to .env.local" -ForegroundColor Green
}

if (-not [string]::IsNullOrWhiteSpace($dflowKey)) {
  Set-EnvVar $envFile "DFLOW_API_KEY" $dflowKey.Trim()
  Set-EnvVar $envFile "DFLOW_TRADE_API_URL" "https://quote-api.dflow.net"
  Write-Host "Saved DFLOW_API_KEY and DFLOW_TRADE_API_URL to .env.local" -ForegroundColor Green
}

Write-Host "`nDone. Restart 'npx next dev' if the server is already running." -ForegroundColor Cyan
