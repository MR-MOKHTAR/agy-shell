# AgyShell 0.6.8 -> Scribely Studio on Windows, with the arguments the updater passes.
param([string]$Part = 'exe')
$ErrorActionPreference = 'Stop'
$oldExe = (Get-Item old\*-setup.exe).FullName; $oldMsi = (Get-Item old\*.msi).FullName
$newExe = (Get-Item dist-new\nsis\*-setup.exe).FullName; $newMsi = (Get-Item dist-new\msi\*.msi).FullName
$ver = [regex]::Match($newExe, '_(\d+\.\d+\.\d+)_').Groups[1].Value
$data = "$env:LOCALAPPDATA\com.mtr.agyshell"
$places = @{ userMenu = [Environment]::GetFolderPath('Programs'); allMenu = [Environment]::GetFolderPath('CommonPrograms'); userDesk = [Environment]::GetFolderPath('Desktop'); allDesk = [Environment]::GetFolderPath('CommonDesktopDirectory') }
$sh = New-Object -ComObject WScript.Shell
function Entries { Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -match 'AgyShell|Scribely' } }
function Links { foreach ($k in $places.Keys) { Get-ChildItem $places[$k] -Recurse -Filter *.lnk -ErrorAction SilentlyContinue | Where-Object { $_.Name -match 'AgyShell|Scribely' } | ForEach-Object { [pscustomobject]@{ Place = $k; Name = $_.BaseName; Target = $sh.CreateShortcut($_.FullName).TargetPath } } } }
function Show($t) { Write-Host "--- $t"; Entries | ForEach-Object { Write-Host "  app: $($_.DisplayName) $($_.DisplayVersion) in $($_.InstallLocation)" }; Links | ForEach-Object { Write-Host "  shortcut: [$($_.Place)] $($_.Name) -> $($_.Target)" }
  Get-ChildItem "$env:LOCALAPPDATA","$env:ProgramFiles" -Directory | Where-Object { $_.Name -match 'AgyShell|Scribely' } | ForEach-Object { Write-Host "  folder: $($_.FullName): $((Get-ChildItem $_.FullName).Name -join ', ')" }
  Get-ChildItem 'HKCU:\Software\mtr' -ErrorAction SilentlyContinue | ForEach-Object { Write-Host "  key: $($_.Name)" } }
function Check($ok, $what) { if ($ok) { Write-Host "  ok: $what" } else { Write-Host "::error::$what"; $script:failed = $true } }
function Run($file, $arguments, $sec = 240) { $p = Start-Process $file -ArgumentList $arguments -PassThru; if (-not $p.WaitForExit($sec * 1000)) { $p.Kill(); throw "$file $arguments did not finish" }; Write-Host "  $(Split-Path $file -Leaf) $arguments -> $($p.ExitCode)" }
function StopApp { Get-Process agyshell -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep 3 }
function Running { Start-Sleep 12; $p = Get-Process agyshell -ErrorAction SilentlyContinue; foreach ($x in $p) { Write-Host "  running: $($x.Path) title '$($x.MainWindowTitle)'" }; $p }
function One($dir, $linksWanted) {
  $e = @(Entries); $l = @(Links)
  Check ($e.Count -eq 1 -and $e[0].DisplayName -eq 'Scribely Studio' -and $e[0].DisplayVersion -eq $ver) 'one installed app, with the new name'
  Check (Test-Path "$dir\agyshell.exe") "installed in $dir"
  Check ((Get-Item "$dir\agyshell.exe").VersionInfo.ProductName -eq 'Scribely Studio') 'program file has the new name in its details'
  Check (@($l | Where-Object { $_.Name -match 'AgyShell' }).Count -eq 0) 'no shortcut with the old name'
  $app = @($l | Where-Object { $_.Name -eq 'Scribely Studio' }); Check ($app.Count -eq $linksWanted) "$linksWanted shortcut(s) with the new name (found $($app.Count))"
  Check (@($app | Where-Object { $_.Target -and $_.Target -ne "$dir\agyshell.exe" }).Count -eq 0) 'they open the installed app'
}
function None { Check (@(Entries).Count -eq 0) 'nothing installed'; Check (@(Links).Count -eq 0) 'no shortcuts left' }
$la = "$env:LOCALAPPDATA\AgyShell"; $pf = "$env:ProgramFiles\AgyShell"

if ($Part -eq 'exe') {
Write-Host '=== A. setup.exe, update from inside the app'
Run $oldExe '/S'; Start-Process "$la\agyshell.exe"; $null = Running; StopApp
Check (Test-Path $data) 'AgyShell made its data folder'; Set-Content "$data\marker.txt" 'kept'
Show 'before'
Run $newExe '/P /R /UPDATE /ARGS'
Check (@(Running).Count -ge 1) 'the app started again after the update'; StopApp
Show 'after'; One $la 2; Check (Test-Path "$data\marker.txt") 'data kept'; Check (-not (Test-Path "$env:LOCALAPPDATA\Scribely Studio")) 'no second folder'
Write-Host '=== A2. the next update'
Run $newExe '/P /R /UPDATE /ARGS'; $null = Running; StopApp; One $la 2
Write-Host '=== A3. uninstall'
Run "$la\uninstall.exe" '/S'; Start-Sleep 8; Show 'after'; None; Check (-not (Test-Path "$la\agyshell.exe")) 'files gone'; Check (Test-Path "$data\marker.txt") 'data kept'

Write-Host '=== B. setup.exe, update when the person had deleted the desktop shortcut'
Run $oldExe '/S'; Remove-Item "$($places.userDesk)\AgyShell.lnk"
Run $newExe '/P /UPDATE'; Show 'after'; One $la 1; Run "$la\uninstall.exe" '/S'; Start-Sleep 8; None

Write-Host '=== C. new setup.exe run by hand over AgyShell'
Run $oldExe '/S'; Run $newExe '/S'; Show 'after'; One $la 2; Run "$la\uninstall.exe" '/S'; Start-Sleep 8; None

Write-Host '=== D. the same, into another folder'
Run $oldExe '/S'; Run $newExe '/S /D=C:\Picked Folder'; Show 'after'; One 'C:\Picked Folder' 2; Check (-not (Test-Path "$la\agyshell.exe")) 'old copy gone'; Run 'C:\Picked Folder\uninstall.exe' '/S'; Start-Sleep 8; None

Write-Host '=== E. setup.exe on a clean computer'
Remove-Item 'HKCU:\Software\mtr' -Recurse # the installer remembers the last folder, also after an uninstall
Run $newExe '/S'; Show 'after'; One "$env:LOCALAPPDATA\Scribely Studio" 2; Run "$env:LOCALAPPDATA\Scribely Studio\uninstall.exe" '/S'; Start-Sleep 8; None


Write-Host '=== I. new setup.exe run by hand over an AgyShell from the .msi, which is still open'
Remove-Item 'HKCU:\Software\mtr' -Recurse
Run "$env:SystemRoot\System32\msiexec.exe" "/i `"$oldMsi`" /quiet"; Start-Process "$pf\agyshell.exe"; $null = Running; Show 'before'
Run $newExe '/S'; Show 'after'; One "$env:LOCALAPPDATA\Scribely Studio" 2; Check (-not (Test-Path "$pf\agyshell.exe")) 'old copy gone'; Check (-not (Get-Process agyshell -ErrorAction SilentlyContinue)) 'old app closed'
Run "$env:LOCALAPPDATA\Scribely Studio\uninstall.exe" '/S'; Start-Sleep 8; None
} else {
$msi = "$env:SystemRoot\System32\msiexec.exe"
$upd = "/i `"$newMsi`" /passive /promptrestart AUTOLAUNCHAPP=True LAUNCHAPPARGS=`"`" /l*v msi.log"
Write-Host '=== F. .msi, update from inside the app'
Run $msi "/i `"$oldMsi`" /quiet"; Show 'before'
Run $msi $upd; Check (@(Running).Count -ge 1) 'the app started again after the update'; StopApp
Show 'after'; One $pf 2; Check (-not (Test-Path "$pf\Uninstall AgyShell.lnk")) 'no old uninstall shortcut in the folder'; Check (-not (Test-Path "$($places.allMenu)\AgyShell")) 'no empty AgyShell folder in the Start menu'
Check (-not (Test-Path "$env:ProgramFiles\Scribely Studio")) 'no second folder'
Write-Host '=== F2. uninstall'
Run $msi "/x `"$newMsi`" /quiet"; Show 'after'; None

Write-Host '=== G. .msi, update when the person had deleted the desktop shortcut'
Run $msi "/i `"$oldMsi`" /quiet"; Remove-Item "$($places.allDesk)\AgyShell.lnk"
Run $msi $upd; $null = Running; StopApp; Show 'after'; One $pf 1; Run $msi "/x `"$newMsi`" /quiet"; None

Write-Host '=== H. .msi on a clean computer'
Run $msi "/i `"$newMsi`" /quiet"; Show 'after'; One "$env:ProgramFiles\Scribely Studio" 2; Run $msi "/x `"$newMsi`" /quiet"; None
}

if ($failed) { Get-Content msi.log -ErrorAction SilentlyContinue | Select-String 'INSTALLDIR|AGYSHELL|DESKTOPSHORTCUT|UseAgyShellDir|KeepDesktop|RemoveFile' | Select-Object -First 60; exit 1 }
Write-Host 'WINDOWS OK'
