@echo off
setlocal
cd /d "%~dp0"
title Bilete CFR Elevi

set "VENV_PY=.venv\Scripts\python.exe"

if not exist "%VENV_PY%" (
    echo [1/3] Se pregateste mediul Python local ^(.venv^)...
    where py >nul 2>nul
    if %ERRORLEVEL%==0 (
        py -3 -m venv .venv
    ) else (
        where python >nul 2>nul
        if %ERRORLEVEL% neq 0 (
            echo [EROARE] Nu am gasit Python 3 instalat. Instaleaza Python 3.11+ de pe python.org si bifeaza "Add Python to PATH".
            pause
            exit /b 1
        )
        python -m venv .venv
    )
    if %ERRORLEVEL% neq 0 (
        echo [EROARE] Nu am putut crea mediul .venv.
        pause
        exit /b 1
    )

    echo [2/3] Se instaleaza dependentele din requirements.txt...
    "%VENV_PY%" -m pip install --upgrade pip >nul
    "%VENV_PY%" -m pip install -r requirements.txt
    if %ERRORLEVEL% neq 0 (
        echo [EROARE] Instalarea dependentelor a esuat.
        pause
        exit /b 1
    )
)

echo [3/3] Se porneste aplicatia in Brave...
"%VENV_PY%" run.py %*
if %ERRORLEVEL% neq 0 (
    echo.
    echo Aplicatia s-a oprit cu o eroare ^(cod %ERRORLEVEL%^).
    pause
)
endlocal
