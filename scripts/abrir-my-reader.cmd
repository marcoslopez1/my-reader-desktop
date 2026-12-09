@echo off
rem Arranca My Reader desde el código (npm run dev). Lo usa "Open My Reader.vbs", que lo
rem ejecuta con la consola oculta; también se puede abrir directamente para ver la consola.
setlocal
cd /d "%~dp0.."

where npm >nul 2>nul
if errorlevel 1 (
  echo No se encuentra npm. Instala Node.js desde https://nodejs.org
  exit /b 1
)

rem npm install solo si faltan dependencias o package-lock.json ha cambiado desde la última vez.
set "STAMP=node_modules\.launcher-lock.json"
set "NEED_INSTALL=0"
if not exist "%STAMP%" set "NEED_INSTALL=1"
if "%NEED_INSTALL%"=="0" (
  fc /b package-lock.json "%STAMP%" >nul 2>nul || set "NEED_INSTALL=1"
)
if "%NEED_INSTALL%"=="1" (
  echo [%date% %time%] Instalando dependencias...
  call npm install || exit /b 1
  copy /y package-lock.json "%STAMP%" >nul
)

echo [%date% %time%] Arrancando My Reader...
call npm run dev
exit /b %errorlevel%
