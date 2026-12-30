import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/** Synthesize a Spanish test utterance into RAM as mono 16 kHz PCM WAV. */
export async function synthesizeSpanishWav(text: string): Promise<Buffer> {
  if (!text.trim() || text.length > 512 || /[\r\n\0]/u.test(text))
    throw new RangeError("Expected one bounded synthetic utterance");

  const script = `$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Speech
$text=[Environment]::GetEnvironmentVariable('AGENDA_SYNTHETIC_UTTERANCE')
$voice=[System.Speech.Synthesis.SpeechSynthesizer]::new()
$pcm=[IO.MemoryStream]::new()
try {
 $spanish=@($voice.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.TwoLetterISOLanguageName -eq 'es' })
 if ($spanish.Count -eq 0) { throw 'Spanish SAPI voice required for synthetic audio' }
 $voice.SelectVoice($spanish[0].VoiceInfo.Name)
 $format=[System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono)
 $voice.SetOutputToAudioStream($pcm,$format)
 $voice.Speak($text)
 $voice.SetOutputToNull()
 $pcm.WriteTo([Console]::OpenStandardOutput())
} finally { $pcm.Dispose();$voice.Dispose() }`;

  const { stdout } = await execFileAsync(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-EncodedCommand",
      Buffer.from(script, "utf16le").toString("base64"),
    ],
    {
      encoding: "buffer",
      windowsHide: true,
      timeout: 20_000,
      maxBuffer: 1_920_000,
      env: { ...process.env, AGENDA_SYNTHETIC_UTTERANCE: text },
    },
  );
  const pcm = Buffer.from(stdout);
  if (pcm.length === 0 || pcm.length % 2 !== 0)
    throw new Error("Synthetic speech did not return 16-bit PCM");
  const wav = Buffer.allocUnsafe(44 + pcm.length);
  wav.write("RIFF", 0, "ascii");
  wav.writeUInt32LE(36 + pcm.length, 4);
  wav.write("WAVEfmt ", 8, "ascii");
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(16_000, 24);
  wav.writeUInt32LE(32_000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36, "ascii");
  wav.writeUInt32LE(pcm.length, 40);
  pcm.copy(wav, 44);
  pcm.fill(0);
  return wav;
}
