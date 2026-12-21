# Builds the tested staging candidate from tracked files only. No registry push.
param(
    [ValidateSet('linux/amd64','linux/arm64')] [string] $Platform = 'linux/arm64'
)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../../..')).Path
$commit = git -C $repo rev-parse HEAD
if ($LASTEXITCODE -or $commit -cnotmatch '^[a-f0-9]{40}$') { throw 'Expected a verified Git commit' }
$id = [Guid]::NewGuid().ToString('n').Substring(0,12)
$archive = Join-Path ([IO.Path]::GetTempPath()) "agenda-backend-$id.tar"
$platformName = $Platform.Split('/')[-1]
$image = "agenda-t029-backend:$($commit.Substring(0,12))-$platformName"
$paths = @(
    'package.json', 'pnpm-workspace.yaml', 'pnpm-lock.yaml',
    'apps/backend/package.json', 'apps/backend/prisma.config.ts', 'apps/backend/prisma', 'apps/backend/src',
    'apps/mobile/package.json', 'apps/mobile/modules/offline-monotonic/package.json', 'apps/web/package.json',
    'packages/shared/src/relative-day.ts', 'packages/shared/src/spanish-duration.ts',
    'packages/shared/package.json', 'infra/terraform/agenda/runtime/Dockerfile.backend'
)
try {
    $tracked = @(git -C $repo ls-tree -r --name-only $commit -- @paths)
    if ($LASTEXITCODE -or $tracked -notcontains 'infra/terraform/agenda/runtime/Dockerfile.backend') { throw 'Commit the runtime recipe before building' }
    if ($tracked -match '(^|/)\.env|\.pem$|\.key$|\.tfstate($|\.)') { throw 'Unexpected sensitive file in the build context' }
    git -C $repo archive --format=tar "--output=$archive" $commit -- @paths
    if ($LASTEXITCODE) { throw 'Could not package tracked backend files' }

    # Send the archive through stdin as bytes so PowerShell cannot alter it.
    $command = (Get-Command docker -CommandType Application | Select-Object -First 1).Source
    $info = [Diagnostics.ProcessStartInfo]::new($command)
    $info.UseShellExecute = $false
    $info.RedirectStandardInput = $true
    foreach ($arg in @('build','--platform',$Platform,'--file','infra/terraform/agenda/runtime/Dockerfile.backend',
        '--tag',$image,'--label',"org.opencontainers.image.revision=$commit",'-')) { $info.ArgumentList.Add($arg) }
    $build = [Diagnostics.Process]::Start($info)
    try {
        $stream = [IO.File]::OpenRead($archive)
        try { $stream.CopyTo($build.StandardInput.BaseStream) } finally { $stream.Dispose(); $build.StandardInput.Close() }
        $build.WaitForExit()
        if ($build.ExitCode) { throw 'Docker build failed' }
    } finally { $build.Dispose() }
    docker image inspect $image --format '{{.Id}} {{.Os}}/{{.Architecture}} {{.Config.User}} {{index .Config.Labels "org.opencontainers.image.revision"}}'
    if ($LASTEXITCODE) { throw 'Image not found after build' }
} finally {
    if (Test-Path -LiteralPath $archive -PathType Leaf) { Remove-Item -LiteralPath $archive }
}
