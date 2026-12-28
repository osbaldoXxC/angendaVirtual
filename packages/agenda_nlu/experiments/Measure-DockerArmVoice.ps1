param(
    [Parameter(Mandatory)][string]$Image,
    [Parameter(Mandatory)][string]$Model,
    [Parameter(Mandatory)][string]$ModelArchive,
    [ValidateRange(1, 300)][int]$TimeoutSeconds = 120
)
$ErrorActionPreference = 'Stop'
$Model = (Resolve-Path -LiteralPath $Model).ProviderPath
$ModelArchive = (Resolve-Path -LiteralPath $ModelArchive).ProviderPath
$source = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../src')).ProviderPath
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../..')).ProviderPath
$expectedArchive = '09b239888f633ef2f0b4e09736e3d9936acfd810bc65d53fad45261762c6511f'
if ((Get-FileHash -LiteralPath $ModelArchive -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expectedArchive) { throw 'Model archive hash mismatch' }
if ($Model.Contains(',') -or $source.Contains(',')) { throw 'Mount paths cannot contain commas' }
# Verify every archive file byte-for-byte against the local directory, and reject extras.
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead($ModelArchive)
try {
    $count = 0
    foreach ($entry in $zip.Entries) {
        if ($entry.FullName.EndsWith('/')) { continue }
        $prefix = 'vosk-model-small-es-0.42/'
        if (!$entry.FullName.StartsWith($prefix, [StringComparison]::Ordinal)) { throw 'Unexpected archive path' }
        $relative = $entry.FullName.Substring($prefix.Length)
        if (!$relative -or $relative.Split('/') -contains '..' -or $relative.Contains('\\')) { throw 'Unsafe archive path' }
        $path = Join-Path $Model ($relative.Replace('/', [IO.Path]::DirectorySeparatorChar))
        if (!(Test-Path -LiteralPath $path -PathType Leaf)) { throw 'Missing model file' }
        $stream = $entry.Open()
        $hasher = [Security.Cryptography.SHA256]::Create()
        try { $archiveHash = [Convert]::ToHexString($hasher.ComputeHash($stream)) }
        finally { $stream.Dispose(); $hasher.Dispose() }
        if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne $archiveHash) { throw 'Model file hash mismatch' }
        $count++
    }
    if ($count -eq 0 -or @(Get-ChildItem -LiteralPath $Model -File -Recurse -Force).Count -ne $count) { throw 'Unexpected model files' }
} finally { $zip.Dispose() }
$inspect = & docker image inspect $Image 2>$null | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or @($inspect).Count -ne 1) { throw 'Local image unavailable' }
if ($inspect[0].Architecture -ne 'arm64' -or $inspect[0].Os -ne 'linux') { throw 'Expected linux/arm64 image' }
if (!$inspect[0].Config.User -or $inspect[0].Config.User -in @('root','0','0:0')) { throw 'Image must specify a non-root user' }
$dockerVersion = & docker version --format '{{.Client.Version}} / {{.Server.Version}}'
if ($LASTEXITCODE -ne 0) { throw 'Docker unavailable' }
$versionCode = 'import sys,importlib.metadata as m,json; print(json.dumps({"python":sys.version.split()[0],"vosk":m.version("vosk"),"python-crfsuite":m.version("python-crfsuite")}))'
$runtimeVersions = & docker run --rm --pull never --platform linux/arm64 --network none --read-only --cap-drop ALL --security-opt no-new-privileges --log-driver none $inspect[0].Id python -c $versionCode | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw 'Runtime version inspection failed' }
Add-Type -AssemblyName System.Speech
$cases = @(
    @{ id='own-tomorrow'; text='consulta mis citas de mañana'; critical=@('mis citas','mañana') }
    @{ id='negation'; text='no canceles la cita de mañana'; critical=@('no','mañana') }
    @{ id='external'; text='envía un correo personal a mi amiga'; critical=@('correo personal') }
)
function Normalize-Text([string]$Value) {
    $text = $Value.Normalize([Text.NormalizationForm]::FormKC).ToLowerInvariant()
    return (([regex]::Replace($text, '[^\p{L}\p{N}\s]', ' ') -replace '\s+', ' ').Trim())
}
function Invoke-Case([byte[]]$Audio, $Case) {
    $name = 'agenda-arm-voice-' + [guid]::NewGuid().ToString('N')
    $info = [Diagnostics.ProcessStartInfo]::new()
    $info.FileName = 'docker'; $info.UseShellExecute = $false
    $info.RedirectStandardInput = $true; $info.RedirectStandardOutput = $true; $info.RedirectStandardError = $true
    $arguments = @('run','--rm','-i','--pull','never','--name',$name,'--platform','linux/arm64',
        '--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges',
        '--log-driver','none','--mount',"type=bind,src=$source,dst=/work/packages/agenda_nlu/src,readonly",
        '--mount',"type=bind,src=$Model,dst=/model,readonly",'-e','AGENDA_STT_MODEL=/model',
        $inspect[0].Id,'python','-m','agenda_nlu.stt_turn')
    foreach ($argument in $arguments) { $info.ArgumentList.Add($argument) }
    $timer = [Diagnostics.Stopwatch]::StartNew()
    $process = [Diagnostics.Process]::Start($info)
    try {
        $stdout = $process.StandardOutput.ReadToEndAsync()
        $stderr = $process.StandardError.ReadToEndAsync()
        $write = $process.StandardInput.BaseStream.WriteAsync($Audio,0,$Audio.Length)
        if (!$write.Wait($TimeoutSeconds * 1000)) { throw 'Audio transfer timed out' }
        $process.StandardInput.Close()
        $remaining = [Math]::Max(0, $TimeoutSeconds * 1000 - [int]$timer.ElapsedMilliseconds)
        if (!$process.WaitForExit($remaining)) { throw 'Container timed out' }
        if ($process.ExitCode -ne 0) { throw 'Container returned failure' }
        $output = $stdout.GetAwaiter().GetResult()
        $null = $stderr.GetAwaiter().GetResult()
        if ($output.Length -gt 65536) { throw 'Oversized response' }
        $response = $output | ConvertFrom-Json
        if ($response.status -ne 'review_required' -or !$response.text -or $response.text.Length -gt 512) { throw 'STT review unavailable' }
        $actual = Normalize-Text $response.text
        $expected = Normalize-Text $Case.text
        $hits = 0
        foreach ($term in $Case.critical) {
            if ((' ' + $actual + ' ').Contains(' ' + (Normalize-Text $term) + ' ')) { $hits++ }
        }
        return [pscustomobject]@{case=$Case.id; status=$response.status; exact_normalized=($actual -ceq $expected);
            critical_preserved=$hits; critical_total=$Case.critical.Count; elapsed_seconds=$timer.Elapsed.TotalSeconds}
    } finally {
        if (!$process.HasExited) {
            # The client and the specifically named experiment container must both stop on timeout.
            $process.Kill($true); $process.WaitForExit()
            & docker rm -f $name 2>$null | Out-Null
        }
        $process.Dispose()
    }
}
$format = [System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono)
$synth = [System.Speech.Synthesis.SpeechSynthesizer]::new()
try {
    $synth.SelectVoice('Microsoft Sabina Desktop')
    if ($synth.Voice.Culture.Name -ne 'es-MX') { throw 'Expected es-MX voice' }
    $results = foreach ($case in $cases) {
        $pcm = [IO.MemoryStream]::new(); $raw = $null; $wav = $null
        try {
            $synth.SetOutputToAudioStream($pcm,$format); $synth.Speak($case.text); $synth.SetOutputToNull()
            $raw = $pcm.ToArray()
            if ($raw.Length -eq 0 -or $raw.Length -gt 60*16000*2) { throw 'Audio bounds exceeded' }
            $wav = [byte[]]::new(44+$raw.Length)
            $stream = [IO.MemoryStream]::new($wav); $header = [IO.BinaryWriter]::new($stream)
            try {
                $header.Write([Text.Encoding]::ASCII.GetBytes('RIFF')); $header.Write([int]($raw.Length+36))
                $header.Write([Text.Encoding]::ASCII.GetBytes('WAVEfmt ')); $header.Write([int]16)
                $header.Write([int16]1); $header.Write([int16]1); $header.Write([int]16000); $header.Write([int]32000)
                $header.Write([int16]2); $header.Write([int16]16); $header.Write([Text.Encoding]::ASCII.GetBytes('data'))
                $header.Write([int]$raw.Length); $header.Write($raw); $header.Flush()
                Invoke-Case $wav $case
            } finally { $header.Dispose() }
        } finally {
            if ($raw) { [Array]::Clear($raw) }; if ($wav) { [Array]::Clear($wav) }; [Array]::Clear($pcm.GetBuffer()); $pcm.Dispose()
        }
    }
} finally { $synth.Dispose() }
$sourceHashes = [ordered]@{}
foreach ($file in Get-ChildItem -LiteralPath $source -File -Recurse | Where-Object { $_.Extension -eq '.py' } | Sort-Object FullName) {
    $relative = [IO.Path]::GetRelativePath($root,$file.FullName).Replace('\','/')
    $sourceHashes[$relative] = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
}
$report = [ordered]@{
    scope='Voz es-MX sintética; STT aislado en linux/arm64 emulado; sin datos reales ni audio persistido.'
    execution='EMULATED'; native_arm64_proven=$false; production_gate=$false
    host=[Runtime.InteropServices.RuntimeInformation]::OSDescription; host_architecture=[Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString()
    docker_version=$dockerVersion; runtime_versions=$runtimeVersions; image_id=$inspect[0].Id; image_architecture=$inspect[0].Architecture; image_os=$inspect[0].Os; image_user=$inspect[0].Config.User; image_created=$inspect[0].Created; image_labels=$inspect[0].Config.Labels
    voice='Microsoft Sabina Desktop'; locale='es-MX'; model='vosk-model-small-es-0.42'; model_archive_sha256=$expectedArchive
    model_files_verified=$count; source_sha256=$sourceHashes
    script_sha256=(Get-FileHash -LiteralPath $PSCommandPath -Algorithm SHA256).Hash.ToLowerInvariant()
    command='pwsh -NoProfile -File packages/agenda_nlu/experiments/Measure-DockerArmVoice.ps1 -Image <local-linux-arm64-image> -Model <verified-model-directory> -ModelArchive <verified-model-zip>'
    container_command='docker run --rm -i --pull never --platform linux/arm64 --network none --read-only --cap-drop ALL --security-opt no-new-privileges --log-driver none --mount <source:readonly> --mount <model:readonly> -e AGENDA_STT_MODEL=/model <image-id> python -m agenda_nlu.stt_turn'
    method='Tres frases sintéticas, WAV PCM16 mono 16 kHz transmitido por stdin; paridad exacta normalizada y términos críticos contiguos; latencia incluye arranque de contenedor y carga del modelo.'
    cases=$results
    limitation='Solo STT y revisión requerida; no prueba NLU, hablantes reales, ARM64 nativo, rendimiento productivo ni cumplimiento de gates.'
}
$report | ConvertTo-Json -Depth 12 | Set-Content -Encoding utf8 (Join-Path $root 'docs/ml/EVIDENCIA-VOZ-ARM64-EMULADA.json')
