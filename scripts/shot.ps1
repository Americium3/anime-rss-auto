# Screenshots of the panel: the 3D station, or one of its boards.
#
#   pwsh scripts\shot.ps1                    # the station, en and zh
#   pwsh scripts\shot.ps1 -Panel board       # the timetable in front of it
#   pwsh scripts\shot.ps1 -Width 3440 -Height 1440
#   pwsh scripts\shot.ps1 -Plain -Width 420  # what a small window gets
#
# The scene is drawn at one fixed moment (?t=14) with the way in switched off
# (?ride=off): a headless browser gives a page a handful of frames, and a
# station caught halfway through its arrival looks like one that failed to draw.
#
# Driven by the fixture dataset, not the live panel. See scripts/_bench.ps1.

[CmdletBinding()]
param(
    [ValidateSet("en", "zh", "both")] [string]$Lang = "both",
    [ValidateSet("", "board", "find", "sort", "settings", "desk", "notices")] [string]$Panel = "",
    [switch]$Plain,
    [int]$Width = 1920,
    [int]$Height = 1080
)

. (Join-Path $PSScriptRoot "_bench.ps1")

$langs  = if ($Lang -eq "both") { @("en", "zh") } else { @($Lang) }
$dir = New-ShotDir

$bench = $null
try {
    $bench = Start-Bench
    foreach ($l in $langs) {
        $what = if ($Panel) { $Panel } elseif ($Plain) { "plain" } else { "station" }
        $name = "panel-$what-$l-$Width.png"
        $path = Join-Path $dir $name
        $url = "http://127.0.0.1:$($bench.Port)/index.html?fixture=demo&lang=$l&t=14&ride=off"
        if ($Panel) { $url += "&panel=$Panel" }
        if ($Plain) { $url += "&plain=1" }
        Invoke-Chrome -ChromeArgs @(
            "--screenshot=$path",
            "--window-size=$Width,$Height",
            "--hide-scrollbars",
            "--virtual-time-budget=20000",
            $url
        ) | Out-Null
        if (Test-Path $path) {
            Write-Host "  $name  ($((Get-Item $path).Length) bytes)" -ForegroundColor Green
        } else {
            Write-Host "  $name  NOT WRITTEN" -ForegroundColor Red
        }
    }
} finally {
    Stop-Bench $bench
}
Write-Host "`nshots in $dir"
