@echo off
rem Prism for Orca: start Orca with Prism applied.
rem   Double-click to run. Extra commands: Prism-Orca.cmd status | remove | stop | inject | shortcut
rem Runs the injector on Orca's own runtime (ELECTRON_RUN_AS_NODE), so Node.js is not required.
setlocal
chcp 65001 >nul
set "HERE=%~dp0"
set "SCRIPT=%HERE%injector\prism-orca.mjs"

set "ORCA_EXE=%PRISM_ORCA_EXE%"
if not defined ORCA_EXE for %%P in (
  "%LOCALAPPDATA%\Programs\orca\Orca.exe"
  "%LOCALAPPDATA%\Programs\Orca\Orca.exe"
  "%ProgramFiles%\Orca\Orca.exe"
) do if not defined ORCA_EXE if exist "%%~P" set "ORCA_EXE=%%~P"

if not defined ORCA_EXE (
  echo 找不到 Orca.exe。请把 PRISM_ORCA_EXE 环境变量设为 Orca.exe 的完整路径后重试。
  echo Orca.exe not found. Set PRISM_ORCA_EXE to its full path and try again.
  pause
  exit /b 1
)

set "ELECTRON_RUN_AS_NODE=1"

if not "%~1"=="" (
  "%ORCA_EXE%" "%SCRIPT%" %* --exe "%ORCA_EXE%"
  exit /b %ERRORLEVEL%
)

"%ORCA_EXE%" "%SCRIPT%" run --exe "%ORCA_EXE%"
if %ERRORLEVEL%==2 (
  echo.
  choice /C YN /M "Orca 正在运行但没有开启注入端口，要重启 Orca 吗 / Restart Orca now"
  if errorlevel 2 exit /b 2
  "%ORCA_EXE%" "%SCRIPT%" run --restart --exe "%ORCA_EXE%"
)
if errorlevel 1 (
  pause
  exit /b 1
)
timeout /t 3 >nul
exit /b 0
