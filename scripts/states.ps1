# Screenshots with the hover and focus states painted in.
#
#   pwsh scripts\states.ps1                      # every scene
#   pwsh scripts\states.ps1 -Scene gauge         # just the episode line
#
# An ordinary screenshot cannot show a hover effect — nothing is under the
# pointer, so every :hover rule is inert and the shot shows the resting state
# of exactly the controls whose behaviour was the thing to look at. This drives
# static/_states.html, which dispatches real pointer events for the
# script-driven states and rewrites the frame's own :hover / :focus rules onto
# attributes for the CSS-driven ones.
#
# Scenes:
#   list       a show's board under the pointer, in the small-window list
#   gauge      the episode line with the train brought back to an episode
#   long       the compressed 52-episode line
#   timetable  a day column lit under the pointer
#   picker     the subgroup picker open
#   sort, desk, notices, settings, find   the board with that name
#
# Fixture-driven; the live panel is never opened. See scripts/_bench.ps1.

[CmdletBinding()]
param(
    [ValidateSet("list", "gauge", "long", "timetable", "picker", "sort", "desk", "notices", "settings", "find", "all")]
    [string]$Scene = "all",
    [ValidateSet("en", "zh", "both")] [string]$Lang = "zh",
    [int]$Width = 1920,
    [int]$Height = 1400
)

. (Join-Path $PSScriptRoot "_bench.ps1")

$scenes = if ($Scene -eq "all") { @("list", "gauge", "long", "timetable", "picker", "sort", "desk", "notices", "settings", "find") } else { @($Scene) }
$langs  = if ($Lang -eq "both") { @("en", "zh") } else { @($Lang) }
$dir = New-ShotDir

$bench = $null
try {
    $bench = Start-Bench
    foreach ($s in $scenes) {
        foreach ($l in $langs) {
            $name = "state-$s-$l.png"
            $path = Join-Path $dir $name
            $url = "http://127.0.0.1:$($bench.Port)/_states.html?" +
                   "scene=$s&lang=$l&w=$Width&h=$Height"
            # Reduced motion here too: the states page forces the *end*
            # state of every hover rule, and an entry animation still
            # mid-flight would paint over it at whatever opacity the first
            # frame happened to land on.
            Invoke-Chrome -ChromeArgs @(
                "--screenshot=$path",
                "--window-size=$Width,$Height",
                "--force-prefers-reduced-motion",
                "--hide-scrollbars",
                "--virtual-time-budget=10000",
                $url
            ) | Out-Null
            if (Test-Path $path) {
                Write-Host "  $name  ($((Get-Item $path).Length) bytes)" -ForegroundColor Green
            } else {
                Write-Host "  $name  NOT WRITTEN" -ForegroundColor Red
            }
        }
    }
} finally {
    Stop-Bench $bench
}
Write-Host "`nshots in $dir"
