# Prepare ARM64 staging images for private delivery. Does not upload or deploy.
param(
    [Parameter(Mandatory)] [string] $BackendImage,
    [Parameter(Mandatory)] [ValidatePattern('^[a-f0-9]{40}$')] [string] $Revision,
    [Parameter(Mandatory)] [string] $Destination
)
$ErrorActionPreference = 'Stop'
$imageLock = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'image-lock.json') | ConvertFrom-Json
$inputs = [ordered]@{backend=$BackendImage;postgres=$imageLock.postgres;proxy=$imageLock.proxy}
$sources = @{}
foreach ($entry in $inputs.GetEnumerator()) {
    $id = docker image inspect --platform linux/arm64 $entry.Value --format '{{.Id}} {{.Os}}/{{.Architecture}}'
    if ($LASTEXITCODE -or $id -cnotmatch '^(sha256:[0-9a-f]{64}) linux/arm64$') {
        throw "Missing the pinned ARM64 image for $($entry.Key)"
    }
    $sources[$entry.Key] = $Matches[1]
    if ($entry.Key -ne 'backend' -and $sources[$entry.Key] -cne $imageLock.oci_arm64.($entry.Key)) {
        throw "ARM64 OCI digest differs from the lock for $($entry.Key)"
    }
}
$identity = docker image inspect --platform linux/arm64 $BackendImage --format '{{.Config.User}} {{index .Config.Labels "org.opencontainers.image.revision"}}'
if ($LASTEXITCODE -or $identity -cne "node $Revision") { throw 'Backend revision or runtime identity does not match' }

$outPath = [IO.Path]::TrimEndingDirectorySeparator([IO.Path]::GetFullPath($Destination))
if (Test-Path -LiteralPath $outPath) { throw 'Use a new package directory' }
$parent = [IO.Path]::GetDirectoryName($outPath)
$workingPath = Join-Path $parent ('.agenda-package-' + [guid]::NewGuid().ToString('N'))
[IO.Directory]::CreateDirectory($workingPath) | Out-Null
$tagSuffix = $Revision.Substring(0,12)
$items = @()
try {
    foreach ($entry in $inputs.GetEnumerator()) {
        $role = $entry.Key
        $ref = "agenda-t029-package/${role}:${tagSuffix}-arm64"
        $file = "$role.tar"
        $path = Join-Path $workingPath $file
        $prior = docker image inspect --platform linux/arm64 $ref --format '{{.Id}}' 2>$null
        if ($LASTEXITCODE -eq 0 -and $prior -cne $sources[$role]) {
            throw "Another image already owns $ref"
        }
        if ($LASTEXITCODE -ne 0) {
            docker image tag $entry.Value $ref
            if ($LASTEXITCODE) { throw "Could not name the $role image for import" }
        }
        docker image save --platform linux/arm64 --output $path $ref
        if ($LASTEXITCODE) { throw "Could not export $role" }
        $items += [ordered]@{
            role=$role
            ref=$ref
            file=$file
            source=$(if ($role -eq 'backend') { $Revision } else { $entry.Value })
            bytes=(Get-Item -LiteralPath $path).Length
            sha256=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
        }
    }
    $manifest = [ordered]@{schema_version=1;platform='linux/arm64';revision=$Revision;images=$items}
    $manifestPath = Join-Path $workingPath 'manifest.json'
    $manifest | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $manifestPath -Encoding utf8NoBOM
    $checksum = (Get-FileHash -LiteralPath $manifestPath -Algorithm SHA256).Hash.ToLowerInvariant()
    [IO.Directory]::Move($workingPath, $outPath)
} finally {
    if ([IO.Directory]::Exists($workingPath)) {
        foreach ($name in @('backend.tar', 'postgres.tar', 'proxy.tar', 'manifest.json')) {
            [IO.File]::Delete((Join-Path $workingPath $name))
        }
        [IO.Directory]::Delete($workingPath)
    }
}
Write-Output "Package directory $outPath"
Write-Output "Manifest SHA-256 $checksum"
