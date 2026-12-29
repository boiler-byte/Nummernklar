@echo off
setlocal
cd /d "%~dp0"
where py >nul 2>nul
if not errorlevel 1 (
    py -3 start.py
    goto done
)
python --version >nul 2>nul
if errorlevel 1 (
    echo Python 3.8 oder neuer wird zum lokalen Start benoetigt.
    echo Danach diese Datei erneut starten.
    pause
    exit /b 1
)
python start.py
:done
if errorlevel 1 pause
