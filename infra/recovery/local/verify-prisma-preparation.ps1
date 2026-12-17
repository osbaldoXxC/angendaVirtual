param([Parameter(Mandatory)][ValidatePattern('^sha256:[0-9a-f]{64}$')][string] $VerifierImage)
$ErrorActionPreference='Stop'
$id=[guid]::NewGuid().ToString('N')
$volume="agenda-t032-driver-$id"
$container="$volume-db"
$img='postgres:18.7@sha256:eb63372c1e05c755f55fa30cbd07aecc443676fc6c0fa90b9002d01537841e1a'
$app=$VerifierImage
$probe=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot 'probe-prisma-preparation.mjs')).Path
$v=docker volume create --label "agenda.rpo.probe=$id" $volume
if ($LASTEXITCODE -ne 0 -or $v -ne $volume) { throw 'No se creó el socket desechable' }
$sourceId=$null
try {
  docker run --rm --network none --pull never --platform linux/amd64 --mount "type=volume,source=$volume,target=/socket" --entrypoint bash $img -ec 'chown postgres:postgres /socket; chmod 755 /socket'
  if ($LASTEXITCODE -ne 0) { throw 'No se preparó el socket de laboratorio' }
  $sourceId=docker run --detach --name $container --label "agenda.rpo.probe=$id" --network none --pull never --platform linux/amd64 --tmpfs '/var/lib/postgresql:size=512m' --mount "type=volume,source=$volume,target=/socket" --env POSTGRES_HOST_AUTH_METHOD=trust --env PGHOST=/socket $img postgres -c 'listen_addresses=' -c 'unix_socket_directories=/var/run/postgresql,/socket' -c max_prepared_transactions=4
  if ($LASTEXITCODE -ne 0 -or $sourceId -notmatch '^[0-9a-f]{64}$') { throw 'No se inició el PostgreSQL de ensayo' }
  $ready=$false
  for ($i=0; $i -lt 20; $i++) {
    $logs=docker logs $sourceId 2>&1
    if (@($logs -match 'database system is ready to accept connections').Count -ge 2) {
      docker exec $sourceId pg_isready -q -h /socket -U postgres
      if ($LASTEXITCODE -eq 0) { $ready=$true; break }
    }
    Start-Sleep -Seconds 1
  }
  if (-not $ready) { docker logs --tail 20 $sourceId; throw 'No inició el socket ficticio' }
  docker run --rm --network none --pull never --platform linux/arm64 --mount "type=volume,source=$volume,target=/socket,readonly" --mount "type=bind,source=$probe,target=/workspace/apps/backend/probe.mjs,readonly" --workdir /workspace/apps/backend --entrypoint node $app probe.mjs
  if ($LASTEXITCODE -ne 0) { throw 'Falló la prueba Prisma' }
} finally {
  if ($sourceId -match '^[0-9a-f]{64}$') {
    $label=docker inspect --format '{{index .Config.Labels "agenda.rpo.probe"}}' $sourceId
    if ($LASTEXITCODE -eq 0 -and $label -eq $id) { docker rm -f $sourceId | Out-Null }
  }
  $label=docker volume inspect --format '{{index .Labels "agenda.rpo.probe"}}' $volume
  if ($LASTEXITCODE -eq 0 -and $label -eq $id) { docker volume rm $volume | Out-Null }
}
