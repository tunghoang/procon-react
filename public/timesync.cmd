@echo off
rem Procon26: point this PC's clock at the contest server and sync now.
rem   timesync.cmd                 use procon26.vku.edu
rem   timesync.cmd 172.26.0.1      use another time server (name or IP)
rem   timesync.cmd undo            back to Windows' default (time.windows.com)
rem Asks for Administrator rights by itself. ASCII only, CRLF line endings.
setlocal
set "SERVER=%~1"
if "%SERVER%"=="" set "SERVER=procon26.vku.edu"

net session >nul 2>&1
if errorlevel 1 (
  echo Asking for Administrator rights...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -ArgumentList '%SERVER%' -Verb RunAs"
  exit /b
)

set "NTP=HKLM\SYSTEM\CurrentControlSet\Services\W32Time"
sc config w32time start= auto >nul
net start w32time >nul 2>&1

if /i "%SERVER%"=="undo" (
  w32tm /config /manualpeerlist:"time.windows.com,0x9" /syncfromflags:manual /update
  reg add "%NTP%\TimeProviders\NtpClient" /v SpecialPollInterval /t REG_DWORD /d 604800 /f >nul
  net stop w32time >nul 2>&1
  net start w32time >nul 2>&1
  echo Restored time.windows.com.
  pause
  exit /b
)

echo Time server: %SERVER%
rem Accept a correction of any size: a standalone PC refuses more than 15 h by default.
reg add "%NTP%\Config" /v MaxPosPhaseCorrection /t REG_DWORD /d 0xFFFFFFFF /f >nul
reg add "%NTP%\Config" /v MaxNegPhaseCorrection /t REG_DWORD /d 0xFFFFFFFF /f >nul
rem Re-sync every 15 minutes instead of once a week (flag 0x1 = use this interval).
reg add "%NTP%\TimeProviders\NtpClient" /v SpecialPollInterval /t REG_DWORD /d 900 /f >nul
w32tm /config /manualpeerlist:"%SERVER%,0x9" /syncfromflags:manual /reliable:no /update
net stop w32time >nul 2>&1
net start w32time >nul 2>&1

set /a TRY=0
:resync
set /a TRY+=1
w32tm /resync /rediscover >nul 2>&1
if not errorlevel 1 goto synced
if %TRY% geq 5 goto failed
timeout /t 2 /nobreak >nul
goto resync

:synced
echo.
echo OK: synced with %SERVER%.
w32tm /query /source
echo Offset to the server (should be close to 0s):
w32tm /stripchart /computer:%SERVER% /samples:3 /dataonly
echo.
pause
exit /b 0

:failed
echo.
echo FAILED: no answer from %SERVER%. Check the network cable and that
echo "nslookup %SERVER%" answers, then run this again.
pause
exit /b 1
