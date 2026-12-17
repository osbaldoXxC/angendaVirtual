"""A06 / AP1189, AP1192–1196. Synthetic PostgreSQL 18 PITR rehearsal.

Run in apps/backend with node_modules present:
  python tests/reminder-pitr.py --pg-bin <PostgreSQL 18 bin directory>
Optional --custody-dir selects an existing, trusted private lab directory for
the disposable backup and WAL (e.g., a separately mounted volume). Only the new
temporary child is used. For a two-machine rehearsal, run --export-in
<private lab directory> on the source host. Deliver the new a06-store
directory to the verifying host using controlled test storage and convey
the replay SHA-256 through a trusted channel. Run --restore-from <bundle>
--expect-sha256 <replay SHA-256> on that host. Use the same PG18 platform
and project revision. Keep the directory out of Git. Replay only a bundle
created by this fixture. It contains no reusable passwords.

Creates fresh loopback clusters only. Never uses DATABASE_URL or a running
cluster. Same-host archives and synthetic test keys do not certify G11.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import secrets
import stat
import shutil
import socket
import subprocess
import tempfile
import time
from contextlib import contextmanager

WINDOWS_REPARSE_POINT = getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0)


def check(ok, message):
    if not ok:
        raise RuntimeError(message)


def sha(path):
    with path.open('rb') as handle:
        return hashlib.file_digest(handle, 'sha256').hexdigest()


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return str(s.getsockname()[1])


SEED = """
BEGIN;
INSERT INTO users(id) VALUES (gen_random_uuid());
INSERT INTO calendars(id,owner_id) SELECT gen_random_uuid(),id FROM users;
INSERT INTO civil_appointments(id,owner_id,calendar_id,temporal_type,title,
    reason,place,modality,priority,visibility,start_date,created_at)
SELECT gen_random_uuid(),owner_id,id,'DATE_ONLY','PITR','Test','Test',
    'VIRTUAL','NORMAL','PRIVATE','2027-11-07',now() FROM calendars;
INSERT INTO auth_sessions(id,user_id,refresh_family_id,access_token_digest,
    access_expires_at,expires_at)
SELECT gen_random_uuid(),id,gen_random_uuid(),repeat('1',64),
    now()+interval '10 minutes',now()+interval '1 day' FROM users;
INSERT INTO push_devices(id,user_id,session_id,device_id,token_digest,
    token_ciphertext,token_nonce,token_tag,consented_at)
SELECT gen_random_uuid(),user_id,id,gen_random_uuid(),repeat('2',64),
    'fake'::bytea,decode(repeat('00',12),'hex'),decode(repeat('00',16),'hex'),now()
    FROM auth_sessions;
COMMIT;
"""

CHANGES = """
BEGIN;
INSERT INTO civil_reminders(id,owner_id,appointment_id,revision,time_zone,
    due_at,confirmed_at,cancelled_at)
SELECT gen_random_uuid(),owner_id,id,version,'America/New_York',
    '2027-11-07 05:30+00'::timestamptz + n * interval '1 hour',
    '2027-11-07 05:00+00',CASE WHEN n=2 THEN '2027-11-07 05:20+00'::timestamptz END
FROM civil_appointments CROSS JOIN generate_series(0,3) n;
INSERT INTO reminder_delivery_attempts(idempotency_key,civil_reminder_id,
    registration_id,provider_scope,attempted_at,outcome)
SELECT gen_random_uuid(),r.id,d.id,'fixture/account','2027-11-07 05:25+00','uncertain'
FROM civil_reminders r JOIN push_devices d ON r.owner_id=d.user_id
WHERE r.due_at='2027-11-07 06:30+00';
UPDATE auth_sessions SET revoked_at=clock_timestamp();
COMMIT;
"""

# This snapshot contains synthetic rows only. Print no keys or payloads.
SNAPSHOT = """
SELECT jsonb_build_array(r.id,r.revision,r.due_at,r.cancelled_at,r.expired_at,
    d.idempotency_key,d.outcome,p.revoked_at,p.token_digest IS NULL)
FROM civil_reminders r LEFT JOIN reminder_delivery_attempts d ON d.civil_reminder_id=r.id
LEFT JOIN push_devices p ON d.registration_id=p.id ORDER BY r.due_at
"""

RECONCILE = """
const assert = require("node:assert/strict");
const {PrismaClient} = require("@prisma/client");
const {PrismaPg} = require("@prisma/adapter-pg");
const {expireCivilReminders} = require("./src/reminder-civil.ts");
const {withSyntheticCustody} = require("./tests/collaboration-custody-fixture.ts");
const db = new PrismaClient({adapter:new PrismaPg({connectionString:process.env.DATABASE_URL})});
const clock = () => new Date("2027-11-07T05:30:00Z");
(async()=>{
  try {
    assert.deepEqual(await expireCivilReminders(db,clock),{status:"unavailable"});
    await withSyntheticCustody(async guarded=>{
      for(const count of [1,0])
        assert.deepEqual(await expireCivilReminders(guarded,clock),{status:"ok",count});
    });
    assert.deepEqual(await expireCivilReminders(db,clock),{status:"unavailable"});
  } finally {await db.$disconnect();}
})().catch(()=>{process.exitCode=1;});
"""


def snapshot_digest(snapshot):
    return hashlib.sha256(snapshot.encode("utf8")).hexdigest()


def ordinary_tree(root):
    # Refuse symlinks, junctions and special files before using a copied PGDATA.
    def visit(path):
        info = path.lstat()
        check(not getattr(info, "st_file_attributes", 0) & WINDOWS_REPARSE_POINT,
              "reparse point in fixture")
        if stat.S_ISDIR(info.st_mode):
            for child in path.iterdir():
                visit(child)
        else:
            check(stat.S_ISREG(info.st_mode), "non-regular file in fixture")

    visit(root)


def rehearse(bindir, root, store, *, export=False, expected=None):
    env = {k: v for k, v in os.environ.items() if not k.upper().startswith(
        ("PG", "DATABASE_", "AGENDA_", "PRISMA_", "NODE_OPTIONS"))}
    password = secrets.token_hex(24)
    env.update(PGUSER="agenda_test", PGPASSWORD=password,
               PGDATABASE="agenda_test", PGHOST="127.0.0.1", PGCONNECT_TIMEOUT="4",
               AGENDA_TEST_PREPARED="1", AGENDA_ALLOW_SYNTHETIC_DB="1")
    source, backup, archive = root / "source", store / "backup", store / "archive"
    report = {"scope": "loopback, synthetic, single host",
              "distinct_filesystem": root.stat().st_dev != store.stat().st_dev}
    metadata_path = store / "replay.json"

    def run(*args, external=False, data_input=None):
        command = list(args)
        if not external:
            command[0] = bindir / (args[0] + (".exe" if os.name == "nt" else ""))
        # Windows child servers inherit pipes unless pg_ctl logs to a file.
        output = subprocess.DEVNULL if args[0] == "pg_ctl" else subprocess.PIPE
        input_args = {"stdin": subprocess.DEVNULL} if data_input is None else {"input": data_input}
        p = subprocess.run(command, env=env, **input_args,
                           stdout=output, stderr=output, timeout=110, text=True,
                           encoding="utf8", errors="replace",
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        check(p.returncode == 0, str(args[0]) + ": " +
              ((p.stdout or '') + (p.stderr or '')).replace(password, "[secret]")[-650:])
        return (p.stdout or '').strip()

    def sql(query):
        return run("psql", "-XAt", "-v", "ON_ERROR_STOP=1", "-c", query)

    @contextmanager
    def cluster(data, missing=False, sealed=False):
        port = free_port()
        env["PGPORT"] = port
        env["DATABASE_URL"] = f"postgresql://agenda_test:{password}@127.0.0.1:{port}/agenda_test"
        log = root / (data.name + "-" + port + ".log")
        try:
            run("pg_ctl", "-D", data, "-l", log, "-W" if missing else "-w", "-t", "50", "-o",
                f"-c timezone=UTC -c max_prepared_transactions=10 "
                f"-c unix_socket_directories= -h 127.0.0.1 -p {port}",
                "start")
            if missing:
                for _ in range(500):
                    if (log.is_file() and "database system is shut down" in
                            log.read_text(errors="replace") and not (data / "postmaster.pid").exists()):
                        break
                    time.sleep(.1)
                else:
                    raise RuntimeError("Server did not reject the broken WAL chain")
                check("ready to accept connections" not in log.read_text(errors="replace"),
                      "incomplete recovery admitted connections")
                check("recovery ended before configured recovery target was reached"
                      in log.read_text(errors="replace"), "Unexpected recovery failure")
            else:
                for _ in range(500):
                    if "database system is ready to accept connections" in log.read_text(errors="replace"):
                        break
                    time.sleep(.1)
                else:
                    raise RuntimeError("Recovery failed")
                if sealed:
                    try:
                        sql("SELECT current_database()")
                    except RuntimeError as error:
                        check("pg_hba.conf rejects connection" in str(error),
                              "expected a closed replay connection")
                    else:
                        raise RuntimeError("Replay connection was admitted before re-keying")
                else:
                    check(sql("SELECT current_database()") == env["PGDATABASE"], "wrong DB")
            yield
        except Exception:
            if log.exists():
                print(log.read_text(errors="replace")[-1600:].replace(password,"[secret]"))
            raise
        finally:
            if (data / "postmaster.pid").exists():
                run("pg_ctl", "-D", data, "-m", "fast", "-w", "stop")

    report["version"] = run("postgres", "--version")
    check(" 18." in report["version"], "PostgreSQL 18 required")
    if expected is None:
        archive.mkdir()
        pwfile = root / "initial"
        pwfile.write_text(password + "\n", encoding="utf8")
        run("initdb", "-D", source, "--username=agenda_test", "--auth=scram-sha-256",
            "--pwfile=" + str(pwfile), "--encoding=UTF8", "--locale=C")
        pwfile.unlink()
        check(not any(c in str(archive) for c in "\r\n"), "invalid archive path")
        quoted = archive.as_posix().replace("'", "''")
        with (source / "postgresql.conf").open("a", encoding="utf8") as f:
            f.write("\narchive_mode = on\narchive_library = 'basic_archive'\n"
                    f"basic_archive.archive_directory = '{quoted}'\n")
        # The initial connection does not require agenda_test to exist yet.
        env["PGDATABASE"] = "postgres"
        with cluster(source):
            run("createdb", "agenda_test")
            env["PGDATABASE"] = "agenda_test"
            run("node", "node_modules/prisma/build/index.js", "migrate", "deploy", external=True)
            report["migrations"] = int(sql("SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL"))
            report["system_identifier"] = sql("SELECT system_identifier FROM pg_control_system()")
            sql(SEED)
            run("pg_basebackup", "-D", backup, "-X", "stream", "--checkpoint=fast",
                "--manifest-checksums=SHA256")
            run("pg_verifybackup", backup)
            report["manifest"] = sha(backup / "backup_manifest")
            # Keep the restore marker out of the base backup's bundled WAL.
            sql("SELECT pg_switch_wal()")
            sql(CHANGES)
            snapshot = sql(SNAPSHOT)
            report["last_write_utc"] = sql("SELECT revoked_at FROM auth_sessions")
            check(len(snapshot.splitlines()) == 4, "missing original choices")
            marker = "a06_" + secrets.token_hex(8)
            lsn = sql(f"SELECT pg_create_restore_point('{marker}')")
            segment = sql(f"SELECT pg_walfile_name('{lsn}')")
            report.update(marker=marker, lsn=lsn, segment=segment)
            sql("UPDATE civil_appointments SET version=2")
            sql("SELECT pg_switch_wal()")
            for _ in range(300):
                if (archive / segment).is_file() and (source / "pg_wal" / "archive_status" / (segment + ".done")).is_file():
                    break
                time.sleep(.1)
            else:
                raise RuntimeError("Missing archived marker")
            check(marker in run("pg_waldump", "-p", archive, "-r", "XLOG", segment), "marker not found")
            report["wal"] = sha(archive / segment)
            check(report["wal"] == sha(source / "pg_wal" / segment), "archive differs")
            check(sql("SELECT version FROM civil_appointments") == "2", "missing post-marker write")
        check(not (source / "postmaster.pid").exists(), "source still running")
        check(not (backup / "pg_wal" / segment).exists(), "marker unexpectedly in base")
        wal = {file.name: sha(file) for file in sorted(archive.iterdir())
               if re.fullmatch(r"[0-9A-F]{24}", file.name) and file.name <= segment}
        check(wal.get(segment) == report["wal"], "marker WAL missing")
        metadata = {
            "format": "a06-synthetic-pitr-v1",
            "platform": [platform.system(), platform.machine()],
            "origin": report,
            "wal_sha256": wal,
            "snapshot_sha256": snapshot_digest(snapshot),
            "unchanged_sha256": snapshot_digest("\n".join(snapshot.splitlines()[1:])),
        }
        metadata_path.write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf8")
        if export:
            report.update(scope="synthetic fixture exported", bundle=str(store),
                          replay_sha256=sha(metadata_path), source_stopped=True)
            print(json.dumps(report, indent=2))
            return
    started = time.monotonic()
    if expected is not None:
        ordinary_tree(store)
        check(sha(metadata_path) == expected, "fixture metadata digest differs")
        metadata = json.loads(metadata_path.read_text(encoding="utf8"))
        origin = metadata["origin"]
        history_platform = [platform.system(), platform.machine()]
        check(metadata["format"] == "a06-synthetic-pitr-v1" and
              metadata["platform"] == history_platform and origin["version"] == report["version"],
              "unsupported fixture format or different PostgreSQL version/platform")
        report = {**origin, "scope": "synthetic replay from received bundle",
                  "distinct_filesystem": root.stat().st_dev != store.stat().st_dev,
                  "replay_sha256": expected}
    marker, segment = report["marker"], report["segment"]
    check(re.fullmatch(r"a06_[a-f0-9]{16}", marker)
          and re.fullmatch(r"[0-9A-F]{24}", segment), "invalid fixture marker")
    check(not (backup / "pg_wal" / segment).exists(), "marker unexpectedly in base")
    check(sha(backup / "backup_manifest") == report["manifest"], "manifest changed")
    for name, digest in metadata["wal_sha256"].items():
        file = archive / name
        check(re.fullmatch(r"[0-9A-F]{24}", name) and name <= segment and
              file.is_file() and sha(file) == digest, "archived segment missing or changed")
    check(metadata["wal_sha256"].get(segment) == report["wal"], "marker WAL missing")
    check(marker in run("pg_waldump", "-p", archive, "-r", "XLOG", segment), "marker not found")
    for missing in (True, False):
        target = root / ("incomplete" if missing else "restored")
        shutil.copytree(backup, target)
        run("pg_verifybackup", target)
        stage = target / "replay"
        stage.mkdir()
        restore = ('copy /b /y "replay\\\\%f" "%p" >NUL' if os.name == "nt"
                   else 'cp "replay/%f" "%p"')
        for name, digest in metadata["wal_sha256"].items():
            if missing and name == segment:
                continue
            destination = stage / name
            shutil.copyfile(archive / name, destination)
            check(sha(destination) == digest, "corrupt WAL copy")
        with (target / "postgresql.auto.conf").open("a", encoding="utf8") as f:
            f.write(f"\narchive_mode = off\nhot_standby = off\nrestore_command = '{restore}'\n"
                    f"recovery_target_name = '{marker}'\nrecovery_target_action = 'promote'\n")
        (target / "recovery.signal").touch()
        hba = target / "pg_hba.conf"
        auth = hba.read_bytes()
        if missing or expected is not None:
            # PostgreSQL needs a listening socket on Windows. Reject every
            # connection in HBA, and disable Unix sockets during the replay.
            hba.write_text("host all all 127.0.0.1/32 reject\n", encoding="ascii")
        if missing:
            with cluster(target, missing=True, sealed=True):
                report["missing_segment_refused"] = True
            continue
        if expected is not None:
            # Reject every connection until the disposable role is re-keyed.
            with cluster(target, sealed=True):
                check(not (target / "recovery.signal").exists(), "recovery not promoted")
            # Single-user mode runs with no network socket. Input is a fresh
            # hex password only and subprocess output never prints it.
            run("postgres", "--single", "-D", target, "agenda_test",
                data_input=f"ALTER ROLE agenda_test PASSWORD '{password}';\n")
            hba.write_bytes(auth)
            report["credential_rotated_before_access"] = True
        with cluster(target):
            check(sql("SELECT pg_is_in_recovery()") == "f", "recovery not complete")
            check(sql("SELECT system_identifier FROM pg_control_system()") == report["system_identifier"], "wrong system")
            check(sql("SELECT version FROM civil_appointments") == "1", "past marker")
            check(snapshot_digest(sql(SNAPSHOT)) == metadata["snapshot_sha256"],
                  "lost reminder, revocation or attempt")
            check(sql("SELECT count(*) FROM push_devices WHERE revoked_at IS NOT NULL AND token_digest IS NULL") == "1", "lost revocation")
            report["snapshot_exact"] = True
            run("node", "--require", "tsx/cjs", "-e", RECONCILE, external=True)
            result = sql("""SELECT count(*) FILTER (WHERE r.expired_at IS NOT NULL),
                count(*) FILTER (WHERE r.cancelled_at IS NOT NULL),
                count(*) FILTER (WHERE d.outcome='uncertain'),
                count(*) FILTER (WHERE r.expired_at IS NULL AND r.cancelled_at IS NULL AND d.outcome IS NULL)
                FROM civil_reminders r LEFT JOIN reminder_delivery_attempts d ON d.civil_reminder_id=r.id""")
            check(result == "1|1|1|1", "wrong reconciliation totals")
            check(snapshot_digest("\n".join(sql(SNAPSHOT).splitlines()[1:])) == metadata["unchanged_sha256"],
                  "changed uncertain or cancelled work")
            report.update(expired=1, cancelled=1, uncertain=1, pending=1, unguarded_write_refused=True)
            report["local_replay_and_checks_seconds"] = round(time.monotonic() - started, 2)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pg-bin", type=Path, required=True)
    parser.add_argument("--custody-dir", type=Path, help="laboratory volume for temporary combined run")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--export-in", type=Path, help="private directory for a persistent synthetic bundle")
    mode.add_argument("--restore-from", type=Path, help="laboratory fixture to verify and replay")
    parser.add_argument("--expect-sha256", type=str, help="SHA-256 of replay.json received from the source")
    args = parser.parse_args()
    check(Path("prisma/schema.prisma").is_file(), "Run in apps/backend")
    if args.restore_from:
        check(args.expect_sha256 and re.fullmatch(r"[a-f0-9]{64}", args.expect_sha256),
              "The trusted source SHA-256 is required")
    else:
        check(args.expect_sha256 is None, "--expect-sha256 is only used for replay")
    check(not (args.custody_dir and (args.export_in or args.restore_from)),
          "--custody-dir is only used for the combined local test")
    bindir = args.pg_bin.resolve(strict=True)
    with tempfile.TemporaryDirectory(prefix="a06-pitr-") as directory:
        root = Path(directory)
        if args.restore_from:
            # Do not follow a symlink or junction at the supplied root.
            rehearse(bindir, root, args.restore_from.absolute(), expected=args.expect_sha256)
        elif args.export_in:
            parent = args.export_in.resolve(strict=True)
            store = Path(tempfile.mkdtemp(prefix="a06-store-", dir=parent))
            rehearse(bindir, root, store, export=True)
        else:
            with tempfile.TemporaryDirectory(prefix="a06-store-", dir=args.custody_dir) as store:
                rehearse(bindir, root, Path(store))
