' Crea en el escritorio un acceso directo "My Reader" que abre la app desde el código del
' repositorio (a través de "Open My Reader.vbs"), con el icono de la app.
' Basta con hacer doble clic en este fichero una vez. Si el repositorio cambia de carpeta,
' vuelve a ejecutarlo.
Option Explicit

Dim fso, sh, root, desktop, lnk
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")

root = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
desktop = sh.SpecialFolders("Desktop")

Set lnk = sh.CreateShortcut(desktop & "\My Reader.lnk")
lnk.TargetPath = sh.ExpandEnvironmentStrings("%SystemRoot%\System32\wscript.exe")
lnk.Arguments = """" & root & "\Open My Reader.vbs"""
lnk.WorkingDirectory = root
lnk.IconLocation = root & "\resources\icon.ico,0"
lnk.Description = "Abrir My Reader desde el repositorio"
lnk.Save

MsgBox "Acceso directo creado en el escritorio:" & vbCrLf & desktop & "\My Reader.lnk", vbInformation, "My Reader"
