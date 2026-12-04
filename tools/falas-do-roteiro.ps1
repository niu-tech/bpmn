# falas-do-roteiro.ps1 - um WAV por turno de um roteiro de descricao livre, para o juiz falar.
#
# Tarefa 5.3 de draw-the-process-as-it-was-described: a MESMA descricao, por voz. A voz e a TTS
# local do Windows (SAPI pt-BR), no formato que o Gemini Live espera (16 kHz, 16 bits, mono),
# como em make-voice-fixtures.ps1. O juiz injeta os quadros com `montar-por-descricao.mjs --voz`.
#
# ASCII only (regra do repo: PS 5.1 le -File como ANSI).
#
# Uso:
#   powershell -ExecutionPolicy Bypass -File tools/falas-do-roteiro.ps1 avaliacao/descricoes/processo-openspec-infis.json

param([Parameter(Mandatory = $true)][string]$Roteiro, [string]$OutDir = 'artifacts/voz')

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$r = Get-Content $Roteiro -Raw -Encoding UTF8 | ConvertFrom-Json
New-Item -ItemType Directory -Force $OutDir | Out-Null

$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$voz = $synth.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.Name -eq 'pt-BR' } | Select-Object -First 1
if (-not $voz) { throw 'Nenhuma voz SAPI pt-BR instalada.' }
$synth.SelectVoice($voz.VoiceInfo.Name)
$formato = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
try {
    for ($i = 0; $i -lt $r.turnos.Count; $i++) {
        $wav = Join-Path $OutDir ("{0}-{1}.wav" -f $r.nome, ($i + 1))
        $synth.SetOutputToWaveFile($wav, $formato)
        # `pronuncia` do roteiro: como uma pessoa daqui fala o nome estrangeiro ("Claude" -> "Clod");
        # a voz SAPI le "Claude" em portugues e o reconhecimento ouvia "Cloud". O texto esperado nao muda.
        $fala = [string]$r.turnos[$i]
        if ($r.pronuncia) { foreach ($p in $r.pronuncia.PSObject.Properties) { $fala = $fala.Replace($p.Name, [string]$p.Value) } }
        $synth.Speak($fala)
        $synth.SetOutputToNull()
        Write-Output ("  {0}  {1} bytes" -f $wav, (Get-Item $wav).Length)
    }
} finally { $synth.Dispose() }
