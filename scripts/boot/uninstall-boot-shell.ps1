# Back to the normal Windows start-up.
$k = 'HKCU:\Software\Microsoft\Windows NT\CurrentVersion\Winlogon'
Remove-ItemProperty -Path $k -Name Shell -ErrorAction SilentlyContinue
'ok'
