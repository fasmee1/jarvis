# Make JARVIS open before the Windows desktop (this user only). Undo: uninstall-boot-shell.ps1
$vbs = Join-Path $PSScriptRoot 'boot-shell.vbs'
$k = 'HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Winlogon'
if (-not (Test-Path $k)) { New-Item -Path $k -Force | Out-Null }
Set-ItemProperty -Path $k -Name Shell -Value ('wscript.exe "' + $vbs + '"')
$lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'JARVIS.lnk'
if (Test-Path $lnk) { Remove-Item $lnk }
'ok'
