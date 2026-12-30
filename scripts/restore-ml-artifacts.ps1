param(
  [string]$RepositoryRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
)

$ErrorActionPreference = "Stop"
$source = Join-Path $RepositoryRoot "ml/artifacts/weak"
if (-not (Test-Path -LiteralPath $source -PathType Container)) {
  throw "No se encontró el paquete de artefactos ML en $source"
}

$localMl = Join-Path $env:LOCALAPPDATA "AgendaVirtual/ML"
$destination = Join-Path $localMl "weak"
New-Item -ItemType Directory -Force -Path $localMl | Out-Null
if (Test-Path -LiteralPath $destination) {
  $backup = Join-Path $localMl ("weak-backup-" + (Get-Date -Format "yyyyMMdd-HHmmss"))
  Move-Item -LiteralPath $destination -Destination $backup
  Write-Output "Copia de seguridad conservada en $backup"
}
Copy-Item -LiteralPath $source -Destination $destination -Recurse
Write-Output "Artefactos restaurados en $destination"
