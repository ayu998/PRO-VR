param([string]$Lang = 'en-US')
# Windows dictation for Pro VR (used inside the Electron app when Chrome's web speech service is unavailable).
# Prints lines: READY<TAB>culture, FINAL<TAB>text, ERR<TAB>message, END
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
function Say([string]$tag, [string]$text) { [Console]::Out.WriteLine($tag + "`t" + $text); [Console]::Out.Flush() }
try {
  Add-Type -AssemblyName System.Speech
  $recs = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()
  if (-not $recs -or $recs.Count -eq 0) { Say 'ERR' 'No Windows speech recognizer is installed'; exit 1 }
  $pick = $recs | Where-Object { $_.Culture.Name -ieq $Lang } | Select-Object -First 1
  if (-not $pick) { $prefix = ($Lang -split '-')[0] + '-'; $pick = $recs | Where-Object { $_.Culture.Name -ilike ($prefix + '*') } | Select-Object -First 1 }
  if (-not $pick) { $pick = $recs | Select-Object -First 1 }
  $ci = New-Object System.Globalization.CultureInfo($pick.Culture.Name)
  $engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine($ci)
  $engine.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
  $engine.SetInputToDefaultAudioDevice()
  $engine.InitialSilenceTimeout = [TimeSpan]::FromSeconds(6)
  $engine.BabbleTimeout = [TimeSpan]::FromSeconds(8)
  $engine.EndSilenceTimeout = [TimeSpan]::FromMilliseconds(700)
  $engine.EndSilenceTimeoutAmbiguous = [TimeSpan]::FromMilliseconds(900)
  Say 'READY' $pick.Culture.Name
  $deadline = (Get-Date).AddSeconds(16)
  while ((Get-Date) -lt $deadline) {
    $r = $null
    try { $r = $engine.Recognize([TimeSpan]::FromSeconds(5)) } catch [System.Speech.Recognition.RecognizeCancelledException] { break } catch { if ($_.Exception -is [System.TimeoutException]) { continue } else { break } }
    if ($r -ne $null -and $r.Text -and $r.Text.Trim().Length -gt 0) { Say 'FINAL' $r.Text.Trim(); $engine.Dispose(); exit 0 }
  }
  $engine.Dispose()
  Say 'END' ''
} catch {
  Say 'ERR' ($_.Exception.Message -replace '[\r\n]+', ' ')
  exit 1
}
