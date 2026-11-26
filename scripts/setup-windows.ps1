<#
.SYNOPSIS
  Configura Antigravity Operator en Windows 10/11:
  - Instala dependencias npm en server/
  - Compila native/DesktopDriver.cs -> native/DesktopDriver.exe (con csc.exe de .NET Framework 4.x)
  - Genera mcp_config.json y los manifiestos locales de Native Messaging para Chrome y Firefox
  - Registra las claves HKCU de Native Messaging (a menos que se pase -SkipRegistry)
#>
[CmdletBinding()]
param(
  [switch]$SkipNpm,
  [switch]$SkipBuild,
  [switch]$SkipRegistry,
  [string[]]$ExtraFirefoxIds = @()
)

$ErrorActionPreference = 'Stop'
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$ServerDir = Join-Path $RepoRoot 'server'
$ChromeHostDir = Join-Path $RepoRoot 'chrome-host'
$NativeDir = Join-Path $RepoRoot 'native'

Write-Host "[antigravity-operator] Repo: $RepoRoot" -ForegroundColor Cyan

# 1. Dependencias Node.js (playwright-core para fallback headless)
if (-not $SkipNpm) {
  $npmCmd = Get-Command npm -ErrorAction SilentlyContinue
  if (-not $npmCmd) {
    throw 'Node.js / npm no encontrado en PATH. Instala Node.js 20+ antes de continuar.'
  }
  Write-Host '[1/4] Instalando dependencias en server/...' -ForegroundColor Yellow
  Push-Location $ServerDir
  try {
    if (Test-Path (Join-Path $ServerDir 'package-lock.json')) {
      npm ci --omit=dev
    } else {
      npm install --omit=dev
    }
  } finally {
    Pop-Location
  }
}

# 2. Compilar DesktopDriver.exe desde DesktopDriver.cs (sin Visual Studio ni SDK externo)
if (-not $SkipBuild) {
  Write-Host '[2/4] Compilando native/DesktopDriver.exe...' -ForegroundColor Yellow
  $cscCandidates = @(
    'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe',
    'C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe'
  )
  $csc = $cscCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
  if (-not $csc) {
    Write-Warning 'No se encontró csc.exe (.NET Framework 4.x); las herramientas operator_desktop_* no estarán disponibles.'
  } else {
    $frameworkDir = Split-Path -Parent $csc
    $wpfDir = Join-Path $frameworkDir 'WPF'
    $csPath = Join-Path $NativeDir 'DesktopDriver.cs'
    $exePath = Join-Path $NativeDir 'DesktopDriver.exe'

    $cscArgs = @(
      '/nologo',
      '/optimize+',
      '/target:exe',
      "/out:$exePath",
      '/r:System.dll',
      '/r:System.Drawing.dll',
      '/r:System.Windows.Forms.dll',
      '/r:System.Web.Extensions.dll',
      "/r:$(Join-Path $wpfDir 'UIAutomationClient.dll')",
      "/r:$(Join-Path $wpfDir 'UIAutomationTypes.dll')",
      "/r:$(Join-Path $wpfDir 'WindowsBase.dll')",
      $csPath
    )
    & $csc @cscArgs
    if ($LASTEXITCODE -ne 0) {
      throw "Error compilando DesktopDriver.cs (csc.exe exit code $LASTEXITCODE)."
    }
    Write-Host "      Compilado OK: $exePath" -ForegroundColor Green
  }
}

# 3. Generar mcp_config.json y manifiestos de Native Messaging locales
Write-Host '[3/4] Generando mcp_config.json y manifiestos de Native Messaging...' -ForegroundColor Yellow
$nodeExe = (Get-Command node -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source -First 1)
if (-not $nodeExe) { $nodeExe = 'node' }

$mcpConfig = [ordered]@{
  mcpServers = [ordered]@{
    operator = [ordered]@{
      command = $nodeExe
      args    = @((Join-Path $ServerDir 'index.mjs'))
    }
  }
}
$mcpConfigPath = Join-Path $RepoRoot 'mcp_config.json'
$mcpConfig | ConvertTo-Json -Depth 5 | Set-Content -Path $mcpConfigPath -Encoding UTF8

$chromeManifestPath = Join-Path $ChromeHostDir 'com.antigravity.operator.json'
$chromeManifest = [ordered]@{
  name            = 'com.antigravity.operator'
  description     = 'Antigravity Operator Chrome Native Messaging Bridge'
  path            = (Join-Path $ChromeHostDir 'native-host.cmd')
  type            = 'stdio'
  allowed_origins = @('chrome-extension://mhngmnghfkmoanmmmcihaamfjcegkicj/')
}
$chromeManifest | ConvertTo-Json -Depth 4 | Set-Content -Path $chromeManifestPath -Encoding UTF8

$firefoxIds = @('antigravity-operator@local') + ($ExtraFirefoxIds | Where-Object { $_ -and $_ -ne 'antigravity-operator@local' })
$firefoxManifestPath = Join-Path $ChromeHostDir 'com.antigravity.operator.firefox.json'
$firefoxManifest = [ordered]@{
  name               = 'com.antigravity.operator'
  description        = 'Antigravity Operator Firefox Native Messaging Bridge'
  path               = (Join-Path $ChromeHostDir 'firefox-host.cmd')
  type               = 'stdio'
  allowed_extensions = $firefoxIds
}
$firefoxManifest | ConvertTo-Json -Depth 4 | Set-Content -Path $firefoxManifestPath -Encoding UTF8

# 4. Registrar claves HKCU de Native Messaging para Chrome y Firefox
if (-not $SkipRegistry) {
  Write-Host '[4/4] Registrando Native Messaging en HKCU (Chrome y Firefox)...' -ForegroundColor Yellow
  $chromeRegKey = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.antigravity.operator'
  $firefoxRegKey = 'HKCU:\Software\Mozilla\NativeMessagingHosts\com.antigravity.operator'

  New-Item -Path $chromeRegKey -Force | Out-Null
  Set-ItemProperty -Path $chromeRegKey -Name '(Default)' -Value $chromeManifestPath

  New-Item -Path $firefoxRegKey -Force | Out-Null
  Set-ItemProperty -Path $firefoxRegKey -Name '(Default)' -Value $firefoxManifestPath

  Write-Host "      Chrome  -> $chromeManifestPath" -ForegroundColor Green
  Write-Host "      Firefox -> $firefoxManifestPath" -ForegroundColor Green
}

Write-Host ''
Write-Host 'Listo. Siguientes pasos:' -ForegroundColor Cyan
Write-Host "  - Chrome: abre chrome://extensions, activa Modo desarrollador -> Cargar descomprimida -> $(Join-Path $RepoRoot 'extension')"
Write-Host "  - Firefox: abre about:debugging#/runtime/this-firefox -> Cargar complemento temporal -> $(Join-Path $RepoRoot 'firefox-extension\manifest.json')"
Write-Host "    (o empaqueta con 'node chrome-host/package-extensions.mjs' para auto-distribución firmada en AMO)."
