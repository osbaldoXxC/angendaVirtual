
param([Parameter(Mandatory)] [ValidateSet('linux/amd64','linux/arm64')] [string] $Platform)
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
  $sourceId = docker run --detach @engine --name $source --tmpfs '/var/lib/postgresql:size=1g' --mount $archiveMount --mount $labMount --env POSTGRES_USER=agenda_test --env POSTGRES_DB=agenda_test --env POSTGRES_HOST_AUTH_METHOD=trust $image postgres -c "listen_addresses=" -c archive_mode=on -c 'archive_command=cp %p /evidence/wal/%f && chmod g+r /evidence/wal/%f'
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
  docker stop -t 12 $sourceId
  if ($LASTEXITCODE -ne 0) { throw 'No se pudo apagar el origen antes de verificar' }
  docker run --rm @engine --name $verifier --mount "$archiveMount,readonly" --mount $labMount --user "65534:${group}" --entrypoint bash $image -ec 'tr -d "\r" </lab/replay.sh | bash -s -- "$1"' _ $group
  if ($LASTEXITCODE -ne 0) { throw 'Falló el consumidor de custodia' }
}
finally {
  if ($sourceId -match '^[0-9a-f]{64}$') {
    docker rm -f $sourceId
  }
  docker volume rm $archive
}