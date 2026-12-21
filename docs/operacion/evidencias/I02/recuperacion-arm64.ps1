[CmdletBinding()]
param([Parameter(Mandatory)] [string] $QemuPath)

$ErrorActionPreference='Stop'
# Only temporary labeled containers and volumes, with no published ports.
$image='postgres:18.7@sha256:eb63372c1e05c755f55fa30cbd07aecc443676fc6c0fa90b9002d01537841e1a'
$qemu=(Resolve-Path -LiteralPath $QemuPath -ErrorAction Stop).Path
if ((Get-FileHash -LiteralPath $qemu -Algorithm SHA256).Hash -ine 'd1e62de58bc53965da495299ed52788620f23850e59b4dfdc0fd7371d51d601a') {
  throw 'Unexpected QEMU executable fingerprint'
}
$run=[Guid]::NewGuid().ToString('N').Substring(0,10)
$label='agenda.i02.recovery=' + $run
$prefix="agenda-i02-pitr-$run"
$source="$prefix-source"
$restore="$prefix-restore"
$bootstrap="$prefix-init"
$data="$prefix-data"
$custody="$prefix-custody"
$target="$prefix-target"
$pg='/usr/lib/postgresql/18/bin'
function Invoke-LabDocker {
  $result=docker @args
  if ($LASTEXITCODE -ne 0) { throw "Docker failed: $($args[0])" }
  $result
}
function Wait-Postgres([string] $container, [bool] $foreign) {
  for ($i=0;$i -lt 80;$i++) {
    if ($foreign) {
      docker exec --user postgres $container /qemu-arm64 "$pg/pg_isready" -U agenda_test -d agenda_test --quiet
    } else {
      docker exec $container pg_isready -U agenda_test -d agenda_test --quiet
    }
    if (!$LASTEXITCODE) { return }
    $running=docker inspect --format '{{.State.Running}}' $container
    if ($running -ne 'true') { break }
    Start-Sleep -Milliseconds 600
  }
  docker logs $container --tail 25
  throw "PostgreSQL unavailable: $container"
}
function Query-Arm([string] $container, [string] $query) {
  Invoke-LabDocker exec --user postgres $container /qemu-arm64 "$pg/psql" -X -At -v ON_ERROR_STOP=1 -U agenda_test -d agenda_test -c $query
}
try {
  foreach ($volume in $data,$custody,$target) { Invoke-LabDocker volume create --label $label $volume | Out-Null }
  Invoke-LabDocker run --rm --pull never --platform linux/amd64 --network none --mount "type=volume,source=$custody,target=/custody" --entrypoint /usr/bin/bash $image -ec 'install -d -o postgres -g postgres /custody/base /custody/wal'
  $initId=Invoke-LabDocker run --detach --pull never --platform linux/amd64 --network none --name $bootstrap --label $label --mount "type=volume,source=$data,target=/var/lib/postgresql" -e POSTGRES_USER=agenda_test -e POSTGRES_DB=agenda_test -e POSTGRES_PASSWORD=synthetic-test-only $image postgres -c listen_addresses=
  Wait-Postgres $bootstrap $false
  Invoke-LabDocker stop -t 15 $bootstrap | Out-Null
  $sourceId=Invoke-LabDocker run --detach --pull never --platform linux/arm64 --network none --name $source --label $label --user postgres --cap-drop ALL --security-opt no-new-privileges --mount "type=volume,source=$data,target=/var/lib/postgresql" --mount "type=volume,source=$custody,target=/custody" --mount "type=bind,source=$qemu,target=/qemu-arm64,readonly" --entrypoint /qemu-arm64 $image "$pg/postgres" -D /var/lib/postgresql/18/docker -c listen_addresses= -c archive_mode=on -c archive_library=basic_archive -c basic_archive.archive_directory=/custody/wal -c track_commit_timestamp=on
  Wait-Postgres $source $true
  "SOURCE_VERSION=$(Query-Arm $source 'SELECT version();')"
  Query-Arm $source @'
CREATE TABLE i02_arm_fixture (id integer PRIMARY KEY);
INSERT INTO i02_arm_fixture VALUES (1);
CREATE TABLE i02_recovery_scope (id integer PRIMARY KEY, revoked boolean NOT NULL);
INSERT INTO i02_recovery_scope VALUES (1, false), (2, false), (3, false);
CREATE TABLE i02_recovery_private (
  id integer PRIMARY KEY,
  scope_id integer NOT NULL REFERENCES i02_recovery_scope(id)
);
INSERT INTO i02_recovery_private VALUES (1, 1), (2, 2), (3, 3);
'@
  Invoke-LabDocker exec --user postgres $source /qemu-arm64 "$pg/pg_basebackup" -D /custody/base --checkpoint=fast -X stream -U agenda_test
  Invoke-LabDocker exec --user postgres $source /qemu-arm64 "$pg/pg_verifybackup" --no-parse-wal /custody/base
  Query-Arm $source @'
INSERT INTO i02_arm_fixture VALUES (2);
UPDATE i02_recovery_scope SET revoked = true WHERE id = 2;
DELETE FROM i02_recovery_private WHERE id = 3;
'@
  $lsn=(Query-Arm $source "SELECT pg_create_restore_point('agenda_i02_arm_marker');").Trim()
  if ($lsn -notmatch '^[0-9A-F]+/[0-9A-F]+$') { throw 'Unexpected restore LSN' }
  $segment=(Query-Arm $source "SELECT pg_walfile_name('$lsn'::pg_lsn);").Trim()
  if ($segment -notmatch '^[0-9A-F]{24}$') { throw 'Unexpected WAL segment' }
  Query-Arm $source 'INSERT INTO i02_arm_fixture VALUES (3); UPDATE i02_recovery_scope SET revoked = true WHERE id = 1;'
  Query-Arm $source 'SELECT array_agg(id ORDER BY id) FROM i02_arm_fixture;'
  $visibleQuery = @'
SELECT COALESCE(array_agg(p.id ORDER BY p.id), '{}'::integer[])
FROM i02_recovery_private p
JOIN i02_recovery_scope s ON s.id = p.scope_id
WHERE NOT s.revoked;
'@
  if ((Query-Arm $source $visibleQuery).Trim() -ne '{}') { throw 'Incorrect fixture after the marker' }
  $gap=(Query-Arm $source "SELECT floor(extract(epoch FROM ((SELECT pg_xact_commit_timestamp(xmin) FROM i02_arm_fixture WHERE id=3)-(SELECT pg_xact_commit_timestamp(xmin) FROM i02_arm_fixture WHERE id=2)))*1000);").Trim()
  if ($gap -notmatch '^\d+$') { throw 'Unexpected synthetic commit interval' }
  Query-Arm $source 'SELECT pg_switch_wal();'
  $archived=$false
  for ($i=0;$i -lt 60;$i++) {
    docker exec --user postgres $source /qemu-arm64 /usr/bin/bash -c "test -s /custody/wal/$segment"
    if (!$LASTEXITCODE) { $archived=$true; break }
    Start-Sleep -Milliseconds 250
  }
  if (!$archived) { throw 'Target WAL did not arrive' }
  $marker=Invoke-LabDocker exec --user postgres $source /qemu-arm64 "$pg/pg_waldump" -p /custody/wal -r XLOG $segment
  if (!($marker -match 'RESTORE_POINT agenda_i02_arm_marker')) { throw 'Target WAL lacks marker' }
  "ARCHIVED_MARKER lsn=$lsn segment=$segment commit_gap_ms=$gap"
  $anchorClock=[System.Diagnostics.Stopwatch]::StartNew()
  $committedAge=(Query-Arm $source "SELECT floor(extract(epoch FROM clock_timestamp()-pg_xact_commit_timestamp(xmin))*1000) FROM i02_arm_fixture WHERE id=2;").Trim()
  if ($committedAge -notmatch '^\d+$') { throw 'Unexpected recovery point age' }
  $watch=[System.Diagnostics.Stopwatch]::StartNew()
  Invoke-LabDocker kill --signal KILL $source | Out-Null
  $recoveryAgeBound=[int64]$committedAge + $anchorClock.ElapsedMilliseconds
  if ((Invoke-LabDocker inspect --format '{{.State.Running}} {{.State.ExitCode}}' $source) -ne 'false 137') { throw 'Synthetic incident not confirmed' }
  Invoke-LabDocker run --rm --pull never --platform linux/amd64 --network none --mount "type=volume,source=$custody,target=/custody,readonly" --mount "type=volume,source=$target,target=/restore" --entrypoint /usr/bin/bash $image -ec 'mkdir -p /restore/pgdata; cp -a /custody/base/. /restore/pgdata/; find /custody/wal -maxdepth 1 -type f -name "000000*" -exec cp {} /restore/pgdata/pg_wal/ \;; touch /restore/pgdata/standby.signal; chown -R postgres:postgres /restore/pgdata; chmod 0700 /restore/pgdata'
  $targetId=Invoke-LabDocker run --detach --pull never --platform linux/arm64 --network none --name $restore --label $label --user postgres --cap-drop ALL --security-opt no-new-privileges --mount "type=volume,source=$target,target=/restore" --mount "type=bind,source=$qemu,target=/qemu-arm64,readonly" --entrypoint /qemu-arm64 $image "$pg/postgres" -D /restore/pgdata -c listen_addresses= -c recovery_target_name=agenda_i02_arm_marker -c recovery_target_action=promote
  Wait-Postgres $restore $true
  $read=$null
  for ($i=0;$i -lt 25;$i++) {
    $read=(Query-Arm $restore 'SELECT pg_is_in_recovery(), array_agg(id ORDER BY id) FROM i02_arm_fixture;').Trim()
    if ($read -eq 'f|{1,2}') { break }
    if ($read -match '3' -or $read.StartsWith('f|')) { throw "Incorrect target rows: $read" }
    Start-Sleep -Milliseconds 400
  }
  if ($read -ne 'f|{1,2}') { throw "Incorrect target rows: $read" }
  $visibility = (Query-Arm $restore $visibleQuery).Trim()
  $storedScope = (Query-Arm $restore 'SELECT array_agg(id ORDER BY id) FROM i02_recovery_scope WHERE revoked;').Trim()
  $storedRows = (Query-Arm $restore 'SELECT array_agg(id ORDER BY id) FROM i02_recovery_private;').Trim()
  if ($visibility -ne '{1}' -or $storedScope -ne '{2}' -or $storedRows -ne '{1,2}') {
    throw 'The target did not preserve pre-marker revocation and deletion'
  }
  $watch.Stop()
  $log=docker logs $restore 2>&1
  if (!($log -match 'recovery stopping at restore point "agenda_i02_arm_marker"')) { throw 'Replay marker not observed' }
  if ($recoveryAgeBound -gt 3600000 -or $watch.ElapsedMilliseconds -gt 28800000) {
    throw 'Synthetic recovery exceeded its RPO or RTO bound'
  }
  "ARM_PITR_PASS confirmed=3 recovered=2 excluded=1 recovery_point_bound_ms=$recoveryAgeBound to_verified_read_ms=$($watch.ElapsedMilliseconds)"
  "ARM_PITR_SCOPE_PASS visible=$visibility revoked=$storedScope stored=$storedRows post_marker_revocation=excluded"
} finally {
  foreach ($container in $restore,$source,$bootstrap) {
    $owned=docker inspect --format '{{index .Config.Labels "agenda.i02.recovery"}}' $container 2>$null
    if ($owned -ne $run) { continue }
    if ((docker inspect --format '{{.State.Running}}' $container) -eq 'true') { docker stop -t 15 $container | Out-Null }
    docker rm $container | Out-Null
  }
  foreach ($volume in $target,$custody,$data) {
    if ((docker volume inspect --format '{{index .Labels "agenda.i02.recovery"}}' $volume 2>$null) -eq $run) {
      docker volume rm $volume | Out-Null
    }
  }
}
