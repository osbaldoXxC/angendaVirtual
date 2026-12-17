param(
    [Parameter(Mandatory)] [string] $Image,
    [Parameter(Mandatory)] [ValidatePattern('^[a-f0-9]{40}$')] [string] $Revision,
    [string] $OpenSsl = 'openssl'
)
$ErrorActionPreference = 'Stop'
$info = docker image inspect $Image --format '{{.Id}}|{{.Os}}|{{.Architecture}}|{{.Config.User}}|{{index .Config.Labels "org.opencontainers.image.revision"}}'
if ($LASTEXITCODE -or $info -notmatch '^(sha256:[0-9a-f]{64})\|linux\|(amd64|arm64)\|node\|([a-f0-9]{40})$' -or $Matches[3] -cne $Revision) { throw 'Image revision or Linux runtime identity does not match' }
$backendImage = $Matches[1]
$architecture = $Matches[2]
$run = 'agenda-t029-runtime-' + [guid]::NewGuid().ToString('n').Substring(0,12)
$fixture = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) $run)
$net = $null
$db = $null
$api = $null
$oldPg = $env:POSTGRES_PASSWORD
$oldDb = $env:DATABASE_URL
function New-TestSecret { [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLowerInvariant() }
function Remove-TestContainer($cid) {
    if ($cid -match '^[a-f0-9]{64}$' -and (docker inspect --format '{{index .Config.Labels "agenda.test"}}' $cid) -ceq $run) {
        docker rm -f $cid | Out-Null
        if ($LASTEXITCODE) { throw 'Test container cleanup failed' }
    }
}
try {
    $key = Join-Path $fixture 'tls.key'
    $cert = Join-Path $fixture 'tls.pem'
    $ssl = (Get-Command $OpenSsl -CommandType Application | Select-Object -First 1).Source
    & $ssl req -x509 -newkey rsa:2048 -nodes -days 1 -sha256 -subj '/CN=127.0.0.1' -addext 'subjectAltName=IP:127.0.0.1' -keyout $key -out $cert 2>$null
    if ($LASTEXITCODE) { throw 'Fixture TLS creation failed' }

    $file = Join-Path $fixture '00000.txt'
    $manifest = Join-Path $fixture 'manifest.json'
    $policyFile = Join-Path $fixture 'policy.json'
    $envFile = Join-Path $fixture 'api.env'
    Set-Content -LiteralPath $file -Encoding utf8NoBOM -Value ('A' * 35 + ':1')
    @{ '00000' = (Get-FileHash -LiteralPath $file).Hash.ToLowerInvariant() } | ConvertTo-Json | Set-Content -LiteralPath $manifest -Encoding utf8NoBOM
    $testWindow = @(@{limit=1;windowMs=60000})
    $policy = @{'invitation-issue'=@{owner=$testWindow;recipient=$testWindow;global=$testWindow}}
    foreach ($kind in 'login-start','login-resend','recovery-start','recovery-resend','registration-start','registration-resend','registration-verify') {
        $policy[$kind] = @{identity=$testWindow;ip=$testWindow;global=$testWindow}
    }
    $policy | ConvertTo-Json -Depth 7 | Set-Content -LiteralPath $policyFile -Encoding utf8NoBOM
    $manifestDigest = (Get-FileHash -LiteralPath $manifest).Hash.ToLowerInvariant()

    $net = docker network create --internal --label "agenda.test=$run" $run
    if ($LASTEXITCODE -or $net -notmatch '^[a-f0-9]{64}$') { throw 'Could not create the isolated network' }
    $pgImage = 'postgres:18.7@sha256:eb63372c1e05c755f55fa30cbd07aecc443676fc6c0fa90b9002d01537841e1a'
    $env:POSTGRES_PASSWORD = New-TestSecret
    $env:DATABASE_URL = "postgresql://agenda_test:$($env:POSTGRES_PASSWORD)@db:5432/agenda_test?schema=public"
    $common = @('--pull','never','--platform',"linux/$architecture",'--network',$net,'--label',"agenda.test=$run")
    $db = docker run --detach @common --name "$run-db" --network-alias db --tmpfs '/var/lib/postgresql:size=1g' --env POSTGRES_PASSWORD --env POSTGRES_USER=agenda_test --env POSTGRES_DB=agenda_test $pgImage
    if ($LASTEXITCODE -or $db -notmatch '^[a-f0-9]{64}$') { throw 'Test database startup failed' }
    $ready = $false
    for ($i = 0; $i -lt 60; $i++) {
        docker exec $db pg_isready -q -h 127.0.0.1 -U agenda_test -d agenda_test
        if (!$LASTEXITCODE) { $ready = $true; break }
        Start-Sleep -Seconds 1
    }
    if (!$ready) { throw 'Test database readiness timed out' }

    docker run --rm @common --entrypoint pnpm --env DATABASE_URL $backendImage --filter @agenda-virtual/backend exec prisma migrate deploy | Select-Object -Last 3
    if ($LASTEXITCODE) { throw 'Container could not run test migrations' }

    $settings = [ordered]@{
        AGENDA_CHANNEL = 'web'
        AGENDA_HTTPS_ORIGIN = 'https://127.0.0.1:8443'
        AGENDA_HTTPS_PORT = '8443'
        AGENDA_TLS_KEY_PATH = '/test/tls.key'
        AGENDA_TLS_CERT_PATH = '/test/tls.pem'
        AGENDA_PASSWORD_MANIFEST_PATH = '/test/manifest.json'
        AGENDA_PASSWORD_MANIFEST_SHA256 = $manifestDigest
        AGENDA_PASSWORD_RANGES_DIR = '/test'
        AGENDA_PASSWORD_RANGE_MAX_BYTES = '1024'
        AGENDA_ADMISSION_POLICIES_PATH = '/test/policy.json'
        RESEND_API_KEY = 're_synthetic_no_delivery'
        RESEND_FROM = 'Agenda Test <agenda@example.invalid>'
    }
    foreach ($kind in 'LOGIN','LOGIN_IP','REGISTRATION','RECOVERY','ADMISSION','INVITATION') {
        $settings["AGENDA_${kind}_HMAC_HEX"] = New-TestSecret
    }
    $settings.GetEnumerator() | ForEach-Object { "$($_.Key)=$($_.Value)" } | Set-Content -LiteralPath $envFile -Encoding utf8NoBOM
    $testMount = "type=bind,source=$($fixture.FullName),target=/test,readonly"
    $api = docker run --detach @common --name "$run-api" --read-only --cap-drop ALL --security-opt no-new-privileges --tmpfs /tmp --mount $testMount --env-file $envFile --env DATABASE_URL $backendImage
    if ($LASTEXITCODE -or $api -notmatch '^[a-f0-9]{64}$') { throw 'Backend container startup failed' }
    $probe = @"
const { get } = require("node:https");
const { readFileSync } = require("node:fs");
const assert = require("node:assert/strict");
const { setTimeout } = require("node:timers/promises");
const ca = readFileSync("/test/tls.pem");
function check(port, headers) {
  return new Promise((resolve, reject) => {
    const req = get({host:"127.0.0.1", port, path:"/api/v1/auth/sessions", ca, headers},
      (r) => { r.resume(); resolve(r); });
    req.setTimeout(1200, () => req.destroy(new Error("TLS timeout")));
    req.on("error", reject);
  });
}
(async () => {
  let a;
  for (let i = 0; i < 30; i++) {
    try { a = await check(8443, {}); break; } catch (err) { if (i === 29) throw err; }
    await setTimeout(500);
  }
  assert.equal(a.statusCode, 401);
  assert.equal(a.headers["cache-control"], "no-store");
  assert.equal(a.headers["set-cookie"], undefined);
  const b = await check(8443, {origin:"https://other.invalid"});
  assert.equal(b.statusCode, 403);
  assert.equal(b.headers["cache-control"], "no-store");
  console.log("T029_BACKEND_IMAGE_PASS " + process.arch + " uid=" + process.getuid());
})().catch((err) => { console.error(err); process.exitCode = 1; });
"@
    $probe | docker exec --interactive $api node -
    if ($LASTEXITCODE) { docker logs --tail 5 $api; throw 'Runtime TLS check failed' }
    Write-Output "T029_BACKEND_REVISION_PASS $Revision"
} finally {
    try { Remove-TestContainer $api } finally {
        try { Remove-TestContainer $db } finally {
            if ($net -match '^[a-f0-9]{64}$') { docker network rm $net | Out-Null }
            $env:DATABASE_URL = $oldDb
            $env:POSTGRES_PASSWORD = $oldPg
            foreach ($f in $key,$cert,$file,$manifest,$policyFile,$envFile) {
                if ($f -and (Test-Path -LiteralPath $f -PathType Leaf)) { Remove-Item -LiteralPath $f }
            }
            [IO.Directory]::Delete($fixture.FullName)
        }
    }
}
