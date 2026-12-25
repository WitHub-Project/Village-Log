/**
 * 本物の音声認識（REAL-11）と CPU の声（UX-25）で画面テストを走らせる。CI では走らせない（モデルが要る）。
 *
 *   pnpm e2e:real
 *
 * 本番と同じ Worker（wrangler dev）で配る。モデルは初回だけ取る（約172MB）。Windows の日本語の音声合成が要る。
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dir = resolve(root, 'node_modules/.cache/village-log');
const wav = resolve(dir, 'real-speech.wav');
if (!existsSync(wav)) {
  mkdirSync(dir, { recursive: true });
  const script = `
$ProgressPreference = 'SilentlyContinue'
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(48000, 'Sixteen', 'Mono')
$s.SetOutputToWaveFile('${wav}', $f)
$s.SpeakSsml('<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="ja-JP">私は占い師です<break time="1200ms"/></speak>')
$s.Dispose()
`;
  // Windows PowerShell は BOM のない UTF-8 を読み違えるので、UTF-16 の base64 で渡す
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  execFileSync('powershell.exe', ['-NoProfile', '-EncodedCommand', encoded], { stdio: 'inherit' });
}

const port = process.env.E2E_PORT ?? '4273';
const args = ['exec', 'playwright', 'test', '--project=real-engine', ...process.argv.slice(2)];
const r = spawnSync('pnpm', args, {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  cwd: root,
  env: {
    ...process.env,
    E2E_PORT: port,
    E2E_REAL_AUDIO: wav,
    WRANGLER_SEND_METRICS: 'false',
  },
});
process.exit(r.status ?? 1);
