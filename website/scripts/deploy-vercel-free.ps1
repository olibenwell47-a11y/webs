param(
  [string]$ProjectName = "",
  [string]$Scope = "",
  [switch]$SkipChecks
)

$ErrorActionPreference = "Stop"

function Run-Step {
  param(
    [string]$Name,
    [string]$Command
  )

  Write-Host "==> $Name"
  cmd /c $Command
  if ($LASTEXITCODE -ne 0) {
    throw "Step failed: $Name"
  }
}

function Invoke-VercelCommand {
  param(
    [string]$Arguments
  )

  # Force stderr->stdout inside cmd so PowerShell does not throw on progress lines.
  $output = & cmd.exe /d /s /c "vercel $Arguments 2>&1"
  return [PSCustomObject]@{
    ExitCode = $LASTEXITCODE
    Output   = @($output)
  }
}

if (-not (Test-Path "package.json")) {
  throw "Run this script from the project root (package.json missing)."
}

$vercelCmd = Get-Command vercel -ErrorAction SilentlyContinue
if (-not $vercelCmd) {
  throw "Vercel CLI is not installed. Install with: npm install -g vercel"
}

Write-Host "==> Checking Vercel login"
$whoamiResult = Invoke-VercelCommand -Arguments "whoami"
if ($whoamiResult.ExitCode -ne 0) {
  throw "Not logged in to Vercel CLI. Run: vercel login"
}

if (-not $SkipChecks) {
  Run-Step -Name "Lint" -Command "npm run lint"
  Run-Step -Name "Build" -Command "npm run build"
}

if (-not (Test-Path ".vercel/project.json")) {
  if ([string]::IsNullOrWhiteSpace($ProjectName)) {
    $ProjectName = Split-Path -Leaf (Get-Location)
  }

  Write-Host "==> Linking project to Vercel ($ProjectName)"
  $linkCommand = "vercel link --yes --project `"$ProjectName`""
  if (-not [string]::IsNullOrWhiteSpace($Scope)) {
    $linkCommand += " --scope `"$Scope`""
  }

  $linkResult = Invoke-VercelCommand -Arguments ($linkCommand -replace "^vercel\s+", "")
  $linkResult.Output | ForEach-Object { Write-Host $_ }
  if ($linkResult.ExitCode -ne 0) {
    throw "Linking to Vercel failed. Try a unique project name or pass -Scope."
  }
}

Write-Host "==> Deploying to production (Hobby/free workflow)"
$deployResult = Invoke-VercelCommand -Arguments "deploy --prod --yes"
$deployResult.Output | ForEach-Object { Write-Host $_ }
if ($deployResult.ExitCode -ne 0) {
  throw "Vercel production deploy failed."
}

$urlMatch = $deployResult.Output | Select-String -Pattern "https://[a-zA-Z0-9-]+\.vercel\.app" -AllMatches
if ($urlMatch -and $urlMatch.Matches.Count -gt 0) {
  $url = $urlMatch.Matches[-1].Value
  Write-Host "==> Production URL: $url" -ForegroundColor Green
} else {
  Write-Host "Deploy finished. URL was not parsed from output; check lines above." -ForegroundColor Yellow
}
