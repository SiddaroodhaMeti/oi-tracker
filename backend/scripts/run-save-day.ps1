# Runs "save-day" in the background for Task Scheduler: writes logs\save-day.log and shows a
# Windows notification if a session could not be saved. Keep this file ASCII (Windows PowerShell 5.1).
# save-day exit codes: 0 = saved, 2 = nothing to save right now (holiday, session still running), else = problem.
param([switch]$Quiet)

$backend = Split-Path -Parent $PSScriptRoot
$logDir = Join-Path (Split-Path -Parent $backend) 'logs'
$log = Join-Path $logDir 'save-day.log'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$env:NO_COLOR = '1'

function Write-Log([string]$Text) { Add-Content -LiteralPath $log -Value $Text -Encoding UTF8 }

$ist = [DateTime]::UtcNow.AddMinutes(330).ToString('yyyy-MM-dd HH:mm')
Set-Location -LiteralPath $backend
$code = 1
try {
    $output = & node --env-file-if-exists=.env --import tsx src/cli/index.ts save-day 2>&1 | ForEach-Object { "$_" }
    $code = $LASTEXITCODE
} catch {
    $output = @("Could not start Node.js: $($_.Exception.Message)")
}
$status = switch ($code) { 0 { 'OK' } 2 { 'NOTHING TO SAVE' } default { "PROBLEM (exit $code)" } }
Write-Log "===== $ist IST  $status"
Write-Log (($output | Where-Object { $_ -ne '' }) -join "`r`n")

if ($code -ne 0 -and $code -ne 2 -and -not $Quiet) {
    try {
        Add-Type -AssemblyName System.Windows.Forms, System.Drawing
        $icon = New-Object System.Windows.Forms.NotifyIcon
        $icon.Icon = [System.Drawing.SystemIcons]::Warning
        $icon.Visible = $true
        $icon.ShowBalloonTip(15000, 'OI Tracker: day not fully saved', 'Run "npm run save-day" before the next session. Details: logs\save-day.log', 'Warning')
        Start-Sleep -Seconds 15
        $icon.Dispose()
    } catch { Write-Log "Could not show a notification: $($_.Exception.Message)" }
}
exit $code
