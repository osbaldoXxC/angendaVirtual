[CmdletBinding()]
param(
  [Parameter(Mandatory)][ValidateSet('amd64','arm64')][string] $Arch,
  [string] $QemuPath,
  [ValidateRange(1,100)][int] $Rounds=100,
  [ValidateRange(1,100)][int] $RoundsPerCustody=[Math]::Min($Rounds,20),
  [string] $PythonPath=(Get-Command python -CommandType Application -ErrorAction Stop |
    Select-Object -First 1 -ExpandProperty Source),
  [switch] $MeasurePostgres
)
$ErrorActionPreference='Stop'
if ($RoundsPerCustody -gt $Rounds) {throw 'RoundsPerCustody excede Rounds'}
$stopFile=Join-Path ([IO.Path]::GetTempPath()) ('agenda-i02-inference-' + [Guid]::NewGuid().ToString('N'))
$process=[Diagnostics.Process]::new()
$process.StartInfo.FileName=(Resolve-Path -LiteralPath $PythonPath).Path
$process.StartInfo.UseShellExecute=$false
$process.StartInfo.CreateNoWindow=$true
$process.StartInfo.RedirectStandardOutput=$true
$process.StartInfo.RedirectStandardError=$true
$process.StartInfo.Environment['PYTHONPATH']=(Resolve-Path 'packages/agenda_nlu/src').Path
foreach ($arg in @('-B',(Join-Path $PSScriptRoot 'i02-inference-sidecar.py'),$stopFile)) {
  $process.StartInfo.ArgumentList.Add($arg)
}
$started=$false
try {
  if (!$process.Start()) {throw 'No inició la inferencia sintética'}
  $started=$true
  $errors=$process.StandardError.ReadToEndAsync()
  $ready=$process.StandardOutput.ReadLineAsync().WaitAsync([TimeSpan]::FromSeconds(30)).GetAwaiter().GetResult()
  if ($ready -cne 'READY') {
    if ($process.HasExited) {throw "La inferencia sintética falló: $($errors.GetAwaiter().GetResult())"}
    throw 'La inferencia sintética no completó el primer turno'
  }
  & (Join-Path $PSScriptRoot 'i02-mixed.ps1') -Arch $Arch -QemuPath $QemuPath -Rounds $Rounds -RoundsPerCustody $RoundsPerCustody -MeasurePostgres:$MeasurePostgres
  if ($process.HasExited) {throw 'La inferencia se detuvo antes de terminar la carga'}
  New-Item -ItemType File -Path $stopFile | Out-Null
  if (!$process.WaitForExit(10000)) {throw 'La inferencia no se detuvo al terminar la carga'}
  if ($process.ExitCode -ne 0) {throw "La inferencia sintética falló: $($errors.GetAwaiter().GetResult())"}
  $summary=$process.StandardOutput.ReadLine() | ConvertFrom-Json
  if ($summary.inferences -lt 2) {throw 'No hubo inferencia sostenida durante la carga'}
  $summary | ConvertTo-Json -Compress
} finally {
  if ($started -and !$process.HasExited) {
    $process.Kill()
    $process.WaitForExit()
  }
  $process.Dispose()
  if (Test-Path -LiteralPath $stopFile) {Remove-Item -LiteralPath $stopFile}
}
