[CmdletBinding()]
param(
  [Parameter(Mandatory)][ValidateSet('amd64','arm64')][string] $Arch,
  [string] $QemuPath,
  [ValidateRange(1,100)] [int] $Rounds=1,
  [ValidateRange(1,100)] [int] $RoundsPerCustody=$Rounds,
  [switch] $MeasurePostgres
)
$ErrorActionPreference='Stop'
if ($RoundsPerCustody -gt $Rounds) {throw 'RoundsPerCustody excede Rounds'}
if ($Arch -eq 'arm64') {
  $qemu=(Resolve-Path -LiteralPath $QemuPath -ErrorAction Stop).Path
  if ((Get-FileHash -LiteralPath $qemu).Hash -ne 'd1e62de58bc53965da495299ed52788620f23850e59b4dfdc0fd7371d51d601a') {
    throw 'Huella QEMU inválida'
  }
}
$run=[Guid]::NewGuid().ToString('N').Substring(0,10)
$work=Join-Path ([IO.Path]::GetTempPath()) "agenda-i02-mixed-$run"
$lab="agenda-i02-mixed-$run"
$bundle=Join-Path $work 'mixed.mjs'
$postgres='postgres:18.7@sha256:eb63372c1e05c755f55fa30cbd07aecc443676fc6c0fa90b9002d01537841e1a'
$node='node:24.22.3-bookworm-slim@sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54'
function Invoke-Checked([string] $runner) {
  & $runner @args
  if ($LASTEXITCODE -ne 0) {throw "Fallo $runner $($args[0])"}
}
function Read-PostgresResources {
  $probe='set -eu; test -r /sys/fs/cgroup/cpu.stat; test -r /sys/fs/cgroup/memory.peak; cat /sys/fs/cgroup/cpu.stat /sys/fs/cgroup/memory.peak'
  $result=@(Invoke-Checked docker exec $lab sh -ec $probe)
  $cpu=@($result | Select-String -CaseSensitive -Pattern '^usage_usec ([0-9]+)$')
  if ($cpu.Count -ne 1 -or $result[-1] -notmatch '^[0-9]+$') {
    throw 'Contadores cgroup v2 de PostgreSQL no verificables'
  }
  [pscustomobject]@{
    CpuMicroseconds=[int64]$cpu[0].Matches[0].Groups[1].Value
    PeakMemoryBytes=[int64]$result[-1]
  }
}
New-Item -ItemType Directory -Path $work | Out-Null
$containerRunning=$false
$previousNodePath=$env:NODE_PATH
$previousDatabaseUrl=$env:DATABASE_URL
try {
  $env:NODE_PATH=(Resolve-Path apps/backend/node_modules).Path
  $banner='--banner:js=import { createRequire } from "node:module"; const require = createRequire(import.meta.url);'
  Invoke-Checked node apps/web/node_modules/esbuild/bin/esbuild infra/quality/k6/i02-mixed.ts --bundle --platform=node --format=esm $banner "--outfile=$bundle"
  'BUNDLE_SHA256='+(Get-FileHash -LiteralPath $bundle).Hash.ToLowerInvariant()
  Invoke-Checked docker run --rm --detach --pull never --platform linux/amd64 --name $lab --label "agenda.i02.mixed=$run" -p 127.0.0.1:55497:5432 -e POSTGRES_USER=agenda_test -e POSTGRES_PASSWORD=synthetic-test-only -e POSTGRES_DB=agenda_test $postgres postgres -c max_prepared_transactions=10 | Out-Null
  $containerRunning=$true
  for ($attempt=0;$attempt -lt 40;$attempt++) {
    docker exec $lab pg_isready -h 127.0.0.1 -U agenda_test -d agenda_test --quiet
    if ($LASTEXITCODE -eq 0) {break}
    Start-Sleep -Milliseconds 500
  }
  if ($attempt -eq 40) {throw 'No inició PostgreSQL'}
  $env:DATABASE_URL='postgresql://agenda_test:synthetic-test-only@127.0.0.1:55497/agenda_test'
  Invoke-Checked pnpm --filter @agenda-virtual/backend exec prisma migrate deploy | Select-Object -Last 4
  $cluster=Invoke-Checked docker exec $lab psql -U agenda_test -d agenda_test -At -c 'SELECT system_identifier FROM pg_control_system()'
  if ($cluster -notmatch '^\d+$') {throw 'Identidad PostgreSQL inválida'}
  $runtime=@('--entrypoint','/usr/local/bin/node')
  $main=@('/fixture.mjs')
  if ($arch -eq 'arm64') {
    $runtime=@('--mount',"type=bind,source=$qemu,target=/qemu-arm64,readonly",'--entrypoint','/qemu-arm64')
    $main=@('/usr/local/bin/node','/fixture.mjs')
  }
  if ($MeasurePostgres) {$before=Read-PostgresResources}
  Invoke-Checked docker run --rm --pull never --platform "linux/$arch" --network "container:$lab" --cap-drop ALL --security-opt no-new-privileges --mount "type=bind,source=$bundle,target=/fixture.mjs,readonly" -e AGENDA_ALLOW_SYNTHETIC_DB=1 -e AGENDA_TEST_PREPARED=1 -e "AGENDA_SYNTHETIC_CLUSTER_ID=$cluster" -e "AGENDA_I02_MIXED_ROUNDS=$Rounds" -e "AGENDA_I02_MIXED_ROUNDS_PER_CUSTODY=$RoundsPerCustody" -e 'DATABASE_URL=postgresql://agenda_test:synthetic-test-only@127.0.0.1:5432/agenda_test' @runtime $node @main
  if ($MeasurePostgres) {
    $after=Read-PostgresResources
    if ($after.CpuMicroseconds -lt $before.CpuMicroseconds -or $after.PeakMemoryBytes -lt $before.PeakMemoryBytes) {
      throw 'Los contadores de PostgreSQL retrocedieron durante el ensayo'
    }
    'POSTGRES_RESOURCES=' + (@{
      cpuDeltaMicroseconds=($after.CpuMicroseconds-$before.CpuMicroseconds)
      peakBeforeBytes=$before.PeakMemoryBytes
      peakAfterBytes=$after.PeakMemoryBytes
    } | ConvertTo-Json -Compress)
  }
} finally {
  $env:NODE_PATH=$previousNodePath
  $env:DATABASE_URL=$previousDatabaseUrl
  if ($containerRunning) {docker stop $lab | Out-Null}
  if (Test-Path -LiteralPath $bundle) {Remove-Item -LiteralPath $bundle}
  Remove-Item -LiteralPath $work
}
