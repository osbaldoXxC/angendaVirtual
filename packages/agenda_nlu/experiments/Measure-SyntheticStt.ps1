param(
    [Parameter(Mandatory)][string]$Python,
    [Parameter(Mandatory)][string]$Model,
    [string]$Voice = 'Microsoft Helena Desktop'
)
$ErrorActionPreference = 'Stop'
$Python = (Resolve-Path -LiteralPath $Python).ProviderPath
$Model = (Resolve-Path -LiteralPath $Model).ProviderPath
Add-Type -AssemblyName System.Speech
$cases = @(
    @{id='appointment'; text='Agenda una consulta mañana a las nueve'; critical=@('mañana','nueve')}
    @{id='date'; text='Programa la revisión para el quince de enero a las cuatro'; critical=@('quince de enero','cuatro')}
    @{id='time'; text='Cambia la cita de las cuatro a las catorce horas'; critical=@('cuatro','catorce')}
    @{id='negation'; text='No canceles la cita de mañana'; critical=@('no','mañana')}
    @{id='reference'; text='Cancela la cita con Guadalupe en el centro'; critical=@('Guadalupe')}
    @{id='multi'; text='Consulta el viernes y programa una cita el sábado'; critical=@('viernes','sábado')}
    @{id='reminder'; text='Recuérdame la cita treinta minutos antes'; critical=@('treinta minutos')}
    @{id='outside'; text='Envía un correo personal a mi amiga'; critical=@('correo personal')}
)
function Measure-WavCase {
    param([byte[]]$Audio,[hashtable]$Case)
    $start = [Diagnostics.ProcessStartInfo]::new()
    $start.FileName = $Python
    $start.UseShellExecute = $false
    $start.RedirectStandardInput = $true
    $start.RedirectStandardOutput = $true
    $start.RedirectStandardError = $true
    $start.Environment['PYTHONPATH'] = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../src')).ProviderPath
    foreach ($arg in @('-P','-s','-B','-m','agenda_nlu.stt_benchmark','--model',$Model,'--reference',$Case.text)) {
        $start.ArgumentList.Add($arg)
    }
    foreach ($term in $Case.critical) {
        $start.ArgumentList.Add('--critical')
        $start.ArgumentList.Add($term)
    }
    $worker = [Diagnostics.Process]::Start($start)
    try {
        $stdout = $worker.StandardOutput.ReadToEndAsync()
        $discardStderr = $worker.StandardError.ReadToEndAsync()
        $write = $worker.StandardInput.BaseStream.WriteAsync($Audio,0,$Audio.Length)
        $writeCompleted = $write.Wait(65000)
        if (!$writeCompleted) { throw 'Se agotó el plazo al transferir el WAV sintético' }
        $worker.StandardInput.Close()
        if (!$worker.WaitForExit(65000) -or $worker.ExitCode -ne 0) {
            throw 'No finalizó correctamente el benchmark STT'
        }
        $null = $discardStderr.GetAwaiter().GetResult()
        return $stdout.GetAwaiter().GetResult() | ConvertFrom-Json
    }
    finally {
        if (!$worker.HasExited) { $worker.Kill($true); $worker.WaitForExit() }
        $worker.Dispose()
    }
}

$audioFormat = [System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(
    16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono
)
$synthesizer = [System.Speech.Synthesis.SpeechSynthesizer]::new()
try {
    $synthesizer.SelectVoice($Voice)
    $items = foreach ($case in $cases) {
        $pcmStream = [IO.MemoryStream]::new()
        try {
            $synthesizer.SetOutputToAudioStream($pcmStream,$audioFormat)
            $synthesizer.Speak($case.text)
            $synthesizer.SetOutputToNull()
            $raw = $pcmStream.ToArray()
        } finally { $pcmStream.Dispose() }
        $wav = [byte[]]::new(44+$raw.Length)
        $stream = [IO.MemoryStream]::new($wav)
        $header = [IO.BinaryWriter]::new($stream)
        try {
            $header.Write([Text.Encoding]::ASCII.GetBytes('RIFF'))
            $header.Write([int]($raw.Length+36))
            $header.Write([Text.Encoding]::ASCII.GetBytes('WAVEfmt '))
            $header.Write([int]16)
            $header.Write([int16]1)
            $header.Write([int16]1)
            $header.Write([int]16000)
            $header.Write([int]32000)
            $header.Write([int16]2)
            $header.Write([int16]16)
            $header.Write([Text.Encoding]::ASCII.GetBytes('data'))
            $header.Write([int]$raw.Length)
            $header.Write($raw)
            [Array]::Clear($raw)
            [pscustomobject]@{case=$case.id; condition='clean'; metrics=(Measure-WavCase $wav $case)}
            $noise=[Random]::new(821)
            for ($offset=44; $offset -lt $wav.Length; $offset+=2) {
                $sample=[BitConverter]::ToInt16($wav,$offset)+$noise.Next(-1200,1201)
                $clipped=[Math]::Clamp($sample,-32768,32767)
                $wav[$offset]=[byte]($clipped -band 255)
                $wav[$offset+1]=[byte](($clipped -shr 8) -band 255)
            }
            [pscustomobject]@{case=$case.id; condition='synthetic-noise'; metrics=(Measure-WavCase $wav $case)}
        } finally {
            $header.Dispose()
            [Array]::Clear($raw)
            [Array]::Clear($wav)
        }
    }
    [pscustomobject]@{
        kind='synthetic development samples'; voice=$Voice
        locale=$synthesizer.Voice.Culture.Name; platform=[System.Runtime.InteropServices.RuntimeInformation]::OSDescription
        architecture=[System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString()
        cases=$items
    } | ConvertTo-Json -Depth 8
} finally { $synthesizer.Dispose() }
