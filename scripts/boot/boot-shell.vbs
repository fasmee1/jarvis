' Boot shell: start JARVIS first, then the normal Windows desktop behind it.
' The script stays alive while explorer runs (Windows logs off if the shell exits).
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
root = fso.GetParentFolderName(fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName)))
sh.CurrentDirectory = root
sh.Run """" & root & "\node_modules\electron\dist\electron.exe"" """ & root & """ --boot", 1, False
' Hold the desktop back until the JARVIS window is on screen (30 s at most).
For i = 1 To 300
  If sh.AppActivate("Mee JARVIS") Then Exit For
  WScript.Sleep 100
Next
WScript.Sleep 1500 ' let it paint fullscreen
sh.Run "explorer.exe", 1, True
