# Installs, removes or shows the Windows task that saves each day's candles. No admin rights needed.
# Keep this file ASCII (Windows PowerShell 5.1).
param([ValidateSet('install', 'remove', 'status')][string]$Action = 'status')

$ErrorActionPreference = 'Stop'
$name = 'OI Tracker - save day'

# Fixed in UTC, so the Indian time never moves whatever this PC's time zone or daylight saving.
# 15:50 IST is the main run; 20:30 and 08:30 (before the next open) catch up if it failed or the PC was off.
$times = [ordered]@{ '15:50' = '10:20'; '20:30' = '15:00'; '08:30' = '03:00' }

if ($Action -eq 'install') {
    $runner = Join-Path $PSScriptRoot 'run-save-day.ps1'
    $day = [DateTime]::UtcNow.ToString('yyyy-MM-dd')
    $triggers = foreach ($utc in $times.Values) {
        $t = New-ScheduledTaskTrigger -Daily -At '00:00'
        $t.StartBoundary = "${day}T${utc}:00Z"
        $t
    }
    $run = @{
        Execute          = 'powershell.exe'
        Argument         = "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$runner`""
        WorkingDirectory = Split-Path -Parent $PSScriptRoot
    }
    # StartWhenAvailable: a run missed while the PC was off or asleep starts once it is back.
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
        -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 15)
    Register-ScheduledTask -TaskName $name -Action (New-ScheduledTaskAction @run) -Trigger $triggers -Settings $settings `
        -Description 'Saves the finished NSE session as 1-minute candles for the backtester.' -Force | Out-Null
    Write-Output "Installed '$name': every day at $($times.Keys -join ', ') IST, while you are signed in to Windows."
}

$task = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
if ($Action -eq 'remove') {
    if ($task) { Unregister-ScheduledTask -TaskName $name -Confirm:$false; Write-Output "Removed '$name'. Saved data is untouched." }
    else { Write-Output "'$name' is not installed." }
    return
}
if (-not $task) { Write-Output "'$name' is not installed. Install it with: npm run schedule -- install"; return }

$info = $task | Get-ScheduledTaskInfo
$toIst = { param($d) if ($d -and $d.Year -gt 2000) { $d.ToUniversalTime().AddMinutes(330).ToString('ddd yyyy-MM-dd HH:mm') + ' IST' } else { 'never' } }
$result = switch ($info.LastTaskResult) { 0 { 'saved' } 2 { 'nothing to save' } 267009 { 'running now' } 267011 { 'not run yet' } default { "problem (code $_), see logs\save-day.log" } }
Write-Output "State:    $($task.State)"
Write-Output "Next run: $(& $toIst $info.NextRunTime)"
Write-Output "Last run: $(& $toIst $info.LastRunTime) - $result"
