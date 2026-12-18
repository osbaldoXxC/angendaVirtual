# Starts real backend and production web build on loopback with a disposable test database.
param(
    [string] $OpenSsl = 'openssl',
    [switch] $RunIntegration
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../../../..')).Path
$run = 'agenda-t029-stage-' + [Guid]::NewGuid().ToString('n').Substring(0,12)
$fixture = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) $run)
$keys = @{
    'AGENDA_LOGIN_HMAC_HEX' = ''
    'AGENDA_LOGIN_IP_HMAC_HEX' = ''
    'AGENDA_REGISTRATION_HMAC_HEX' = ''
    'AGENDA_RECOVERY_HMAC_HEX' = ''
    'AGENDA_ADMISSION_HMAC_HEX' = ''
    'AGENDA_INVITATION_HMAC_HEX' = ''
}
function New-EphemeralHex {
    [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLowerInvariant()
}
function Get-LoopbackPort {
    $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
    try { $listener.Start(); $listener.LocalEndpoint.Port } finally { $listener.Stop() }
}
function Start-LocalNode($entry, [string[]]$arguments, $settings) {
    $node = (Get-Command node -CommandType Application | Select-Object -First 1).Source
    $info = [Diagnostics.ProcessStartInfo]::new($node)
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.WorkingDirectory = $root
    $info.Environment.Clear()
    foreach ($name in 'PATH','SystemRoot','TEMP','TMP','USERPROFILE','LOCALAPPDATA','APPDATA','ComSpec') {
        $value = [Environment]::GetEnvironmentVariable($name)
        if ($value) { $info.Environment[$name] = $value }
    }
    $info.RedirectStandardError = $true
    if ($entry) { $info.ArgumentList.Add((Join-Path $root $entry)) }
    foreach ($arg in $arguments) { $info.ArgumentList.Add($arg) }
    foreach ($kv in $settings.GetEnumerator()) { $info.Environment[$kv.Key] = [string]$kv.Value }
    [Diagnostics.Process]::Start($info)
}
function Stop-LocalNode($child) {
    if ($child -and !$child.HasExited) { $child.Kill(); $child.WaitForExit() }
    if ($child) { $child.Dispose() }
}

$previousDb = $env:DATABASE_URL
$previousSynthetic = $env:AGENDA_ALLOW_SYNTHETIC_DB
$previousDbPassword = $env:POSTGRES_PASSWORD
$container = $null
$api = $null
$web = $null
Push-Location -LiteralPath $root
try {
    $cert = Join-Path $fixture 'tls.pem'
    $key = Join-Path $fixture 'tls.key'
    $opensslPath = (Get-Command $OpenSsl -CommandType Application | Select-Object -First 1).Source
    & $opensslPath req -new -x509 -newkey rsa:2048 -nodes -days 1 -sha256 -subj '/CN=127.0.0.1' -addext 'subjectAltName=IP:127.0.0.1' -keyout $key -out $cert 2>$null
    if ($LASTEXITCODE) { throw 'Test certificate generation failed' }

    $env:POSTGRES_PASSWORD = New-EphemeralHex
    $image = 'postgres:18.7@sha256:eb63372c1e05c755f55fa30cbd07aecc443676fc6c0fa90b9002d01537841e1a'
    $container = docker run --detach --name $run --label "agenda.test=$run" --pull never --publish '127.0.0.1::5432' --tmpfs '/var/lib/postgresql:size=1g' --env POSTGRES_USER=agenda_test --env POSTGRES_DB=agenda_test --env POSTGRES_PASSWORD $image
    if ($LASTEXITCODE -or $container -notmatch '^[a-f0-9]{64}$') { throw 'Local PostgreSQL unavailable' }
    $db = docker port $container 5432/tcp
    if ($LASTEXITCODE -or $db -notmatch '^127\.0\.0\.1:[0-9]+$') { throw 'PostgreSQL must only listen on loopback' }
    $env:DATABASE_URL = "postgresql://agenda_test:$($env:POSTGRES_PASSWORD)@$db/agenda_test?schema=public"
    $env:AGENDA_ALLOW_SYNTHETIC_DB = '1'
    $ready = $false
    for ($i = 0; $i -lt 40; $i++) {
        docker exec $container pg_isready -q -h 127.0.0.1 -U agenda_test -d agenda_test
        if (!$LASTEXITCODE) { $ready = $true; break }
        Start-Sleep -Seconds 1
    }
    if (!$ready) { throw 'Test PostgreSQL startup timed out' }
    pnpm --filter @agenda-virtual/backend exec prisma migrate deploy | Select-Object -Last 2
    if ($LASTEXITCODE) { throw 'Test migration failed' }

    $dist = Join-Path $fixture 'dist'
    pnpm --filter @agenda-virtual/web build --outDir $dist
    if ($LASTEXITCODE) { throw 'Web build failed' }
    $manifest = Join-Path $fixture 'manifest.json'
    $policies = Join-Path $fixture 'policies.json'
    $rangeFile = Join-Path $fixture '00000.txt'
    Set-Content -LiteralPath $rangeFile -Encoding utf8NoBOM -Value ('A' * 35 + ':1')
    @{ '00000' = (Get-FileHash -LiteralPath $rangeFile).Hash.ToLowerInvariant() } | ConvertTo-Json | Set-Content -LiteralPath $manifest -Encoding utf8NoBOM
    $window = @(@{limit=1;windowMs=60000})
    $policy = @{}
    foreach ($kind in 'login-start','login-resend','recovery-start','recovery-resend','registration-start','registration-resend','registration-verify') {
        $policy[$kind] = @{identity=$window;ip=$window;global=$window}
    }
    $policy['invitation-issue'] = @{owner=$window;recipient=$window;global=$window}
    $policy | ConvertTo-Json -Depth 7 | Set-Content -LiteralPath $policies -Encoding utf8NoBOM
    $apiPort = Get-LoopbackPort
    $webPort = Get-LoopbackPort
    while ($webPort -eq $apiPort) { $webPort = Get-LoopbackPort }
    $origin = "https://127.0.0.1:$webPort"
    $apiEnv = @{
        DATABASE_URL=$env:DATABASE_URL
        AGENDA_CHANNEL='web'
        AGENDA_HTTPS_ORIGIN=$origin
        AGENDA_HTTPS_PORT=$apiPort
        AGENDA_TLS_KEY_PATH=$key
        AGENDA_TLS_CERT_PATH=$cert
        AGENDA_PASSWORD_MANIFEST_PATH=$manifest
        AGENDA_PASSWORD_MANIFEST_SHA256=(Get-FileHash -LiteralPath $manifest).Hash.ToLowerInvariant()
        AGENDA_PASSWORD_RANGES_DIR=$fixture.FullName
        AGENDA_PASSWORD_RANGE_MAX_BYTES=1024
        AGENDA_ADMISSION_POLICIES_PATH=$policies
        RESEND_API_KEY='re_synthetic_no_delivery'
        RESEND_FROM='Agenda Test <agenda@example.invalid>'
    }
    foreach ($name in $keys.Keys) { $apiEnv[$name] = New-EphemeralHex }
    $api = Start-LocalNode '' @('--import','./apps/backend/node_modules/tsx/dist/loader.mjs','apps/backend/src/server.ts') $apiEnv
    $webEnv = @{
        AGENDA_DEV_API_ORIGIN="https://127.0.0.1:$apiPort"
        AGENDA_DEV_TLS_KEY=$key
        AGENDA_DEV_TLS_CERT=$cert
        NODE_EXTRA_CA_CERTS=$cert
    }
    $web = Start-LocalNode 'apps/web/node_modules/vite/bin/vite.js' @('preview','apps/web','--outDir',$dist,'--host','127.0.0.1','--strictPort','--port',"$webPort") $webEnv
    node (Join-Path $PSScriptRoot 'probe.mjs') $origin $cert $webEnv.AGENDA_DEV_API_ORIGIN
    if ($LASTEXITCODE -or $api.HasExited -or $web.HasExited) {
        foreach ($child in $api,$web) {
            if ($child.HasExited) { Write-Host $child.StandardError.ReadToEnd() }
        }
        throw 'HTTPS staging smoke failed'
    }
    if ($RunIntegration) {
        pnpm test:integration --no-file-parallelism
        if ($LASTEXITCODE) { throw 'Integration tests failed' }
    }
} finally {
    Stop-LocalNode $web
    Stop-LocalNode $api
    if ($container -match '^[a-f0-9]{64}$' -and (docker inspect --format '{{index .Config.Labels "agenda.test"}}' $container) -ceq $run) {
        docker rm -f $container | Out-Null
    }
    $env:DATABASE_URL = $previousDb
    $env:AGENDA_ALLOW_SYNTHETIC_DB = $previousSynthetic
    $env:POSTGRES_PASSWORD = $previousDbPassword
    Pop-Location
    foreach ($path in $key,$cert,$manifest,$policies,$rangeFile) {
        if ($path -and (Test-Path -LiteralPath $path -PathType Leaf)) { Remove-Item -LiteralPath $path }
    }
}
