
param(
  [Parameter(Mandatory)] [ValidateSet('linux/amd64','linux/arm64')] [string] $Platform,
  [switch] $MeasureIncident,
  [switch] $Compressed
)
$ErrorActionPreference = 'Stop'
$lab = $PSScriptRoot
$image = 'postgres:18.7@sha256:eb63372c1e05c755f55fa30cbd07aecc443676fc6c0fa90b9002d01537841e1a'
$prefix = 'agenda-t029-custody-' + [Guid]::NewGuid().ToString('n').Substring(0,10)
$archive = "$prefix-archive"
$source = "$prefix-source"
$verifier = "$prefix-verifier"
$engine = @('--platform',$Platform,'--pull','never','--network','none','--label','agenda.ticket=T-029')
$sourceId = $null
$volume = docker volume create --label 'agenda.ticket=T-029' $archive
if ($LASTEXITCODE -ne 0 -or $volume -ne $archive) { throw 'No se pudo crear el volumen aislado' }
try {
  $archiveMount = "type=volume,source=$archive,target=/evidence"
  $labMount = "type=bind,source=$lab,target=/lab,readonly"
  $group = docker run --rm @engine --mount $archiveMount --entrypoint bash $image -ec 'chown postgres:postgres /evidence; chmod 2750 /evidence; install -d -o postgres -g postgres -m 2750 /evidence/wal; id -g postgres'
  if ($LASTEXITCODE -ne 0 -or $group -notmatch '^\d+$') { throw 'No se pudo preparar el rol de custodia' }
  $sourceSettings = @('postgres','-c','listen_addresses=','-c','archive_mode=on','-c','archive_command=cp %p /evidence/wal/%f && chmod g+r /evidence/wal/%f')
  if ($MeasureIncident) { $sourceSettings += @('-c','track_commit_timestamp=on') }
  $sourceId = docker run --detach @engine --name $source --tmpfs '/var/lib/postgresql:size=1g' --mount $archiveMount --mount $labMount --env POSTGRES_USER=agenda_test --env POSTGRES_DB=agenda_test --env POSTGRES_HOST_AUTH_METHOD=trust $image @sourceSettings
  if ($LASTEXITCODE -ne 0 -or $sourceId -notmatch '^[0-9a-f]{64}$') { throw 'No se inició el PostgreSQL aislado' }
  $ready = $false
  for ($attempt = 0; $attempt -lt 100; $attempt++) {
    $mode = docker exec $sourceId pg_isready -U agenda_test -d agenda_test
    if ($LASTEXITCODE -eq 0) {
      $setting = docker exec $sourceId psql -X -At -U agenda_test -d agenda_test -c 'SHOW archive_mode' 2>$null
      if ($LASTEXITCODE -eq 0 -and $setting -eq 'on') {
        $ready = $true
        break
      }
    }
    Start-Sleep -Seconds 1
  }
  if (-not $ready) { throw 'No inició el archivado PostgreSQL' }
  docker exec --user postgres $sourceId bash -ec 'tr -d "\r" </lab/source.sh | bash'
  if ($LASTEXITCODE -ne 0) { throw 'Falló la creación de evidencia' }
  $format = 'plain'
  $readMount = "$archiveMount,readonly"
  if ($Compressed) {
    docker exec --user postgres $sourceId bash -ec 'set -o pipefail; tr -d "\r" </lab/compress.sh | bash'
    if ($LASTEXITCODE -ne 0) { throw 'Falló la compresión de la copia o del WAL' }
    $format = 'gzip'
    $readMount = "$archiveMount,volume-subpath=compressed,readonly"
  }
  $replayMode = 'custody'
  if ($MeasureIncident) {
    $sourceQuery = @"
SELECT array_agg(id ORDER BY id)::text || '|' ||
    floor(extract(epoch FROM (
      max(pg_xact_commit_timestamp(xmin)) FILTER (WHERE id = 3) -
      max(pg_xact_commit_timestamp(xmin)) FILTER (WHERE id = 2)
    )) * 1000)
FROM custody_fixture;
"@
    $sourceState = docker exec $sourceId psql -X -At -v ON_ERROR_STOP=1 -U agenda_test -d agenda_test -c $sourceQuery
    if ($LASTEXITCODE -ne 0 -or $sourceState -notmatch '^\{1,2,3\}\|(?<gap>\d+)$') {
      throw 'No se verificaron las transacciones confirmadas del origen ficticio'
    }
    $commitGapMs = $Matches['gap']
    $identity = docker inspect --format '{{.Name}} {{index .Config.Labels "agenda.ticket"}} {{.State.Running}}' $sourceId
    if ($LASTEXITCODE -ne 0 -or $identity -ne "/$source T-029 true") { throw 'No se verificó la identidad del origen ficticio' }
    $replayMode = 'incident'
    $verifiedReadMs = $null
    $incidentClock = [System.Diagnostics.Stopwatch]::StartNew()
    docker kill --signal KILL $sourceId | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo interrumpir el contenedor ficticio' }
    $exitState = docker inspect --format '{{.State.Running}} {{.State.ExitCode}}' $sourceId
    if ($LASTEXITCODE -ne 0 -or $exitState -ne 'false 137') { throw 'No se confirmó la interrupción del origen ficticio' }
    Write-Output "CUSTODY_INCIDENT_SOURCE confirmed={1,2,3} commit_gap_ms=$commitGapMs"
  } else {
    docker stop -t 12 $sourceId
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo apagar el origen antes de verificar' }
  }
  docker run --rm @engine --name $verifier --mount $readMount --mount $labMount --user "65534:${group}" --entrypoint bash $image -ec 'set -o pipefail; tr -d "\r" </lab/replay.sh | bash -s -- "$1" "$2" "$3"' _ $group $replayMode $format | ForEach-Object {
    if ($MeasureIncident -and $_ -ceq 'CUSTODY_INCIDENT_VERIFIED rows=f|{1,2}') {
      $verifiedReadMs = $incidentClock.ElapsedMilliseconds
    }
    Write-Output $_
  }
  if ($LASTEXITCODE -ne 0) { throw 'Falló el consumidor de custodia' }
  if ($MeasureIncident) {
    if ($null -eq $verifiedReadMs) { throw 'El consumidor no confirmó la lectura recuperada' }
    Write-Output "CUSTODY_INCIDENT_PASS platform=$Platform source_confirmed=3 restored=2 excluded=1 commit_gap_ms=$commitGapMs to_verified_read_ms=$verifiedReadMs"
  }
}
finally {
  if ($sourceId -match '^[0-9a-f]{64}$') {
    docker rm -f $sourceId
  }
  docker volume rm $archive
}