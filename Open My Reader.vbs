' Abre My Reader desde el código del repositorio (npm run dev) sin mostrar la consola.
' Basta con hacer doble clic en este fichero.
'
' - Si faltan dependencias o package-lock.json cambió (por ejemplo, tras un git pull),
'   ejecuta antes npm install.
' - Todo lo que escribe la consola va a launcher.log, en la raíz del repositorio (ignorado por git).
' - Si la app no arranca o termina con error, avisa con una ventana y la ruta del log.
'
' Para ver la consola, ejecuta en su lugar scripts\abrir-my-reader.cmd.
Option Explicit

Dim fso, sh, root, logFile, script, exitCode
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")

root = fso.GetParentFolderName(WScript.ScriptFullName)
logFile = root & "\launcher.log"
script = root & "\scripts\abrir-my-reader.cmd"

sh.CurrentDirectory = root
' 0 = ventana oculta; True = esperar a que la app se cierre para saber cómo terminó.
exitCode = sh.Run("cmd /c """"" & script & """ > """ & logFile & """ 2>&1""", 0, True)

If exitCode <> 0 Then
  MsgBox "My Reader no se pudo abrir o se cerro con un error (" & exitCode & ")." & vbCrLf & vbCrLf & _
    "Detalles en:" & vbCrLf & logFile, vbExclamation, "My Reader"
End If
