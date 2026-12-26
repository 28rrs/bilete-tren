@echo off
setlocal
cd /d "%~dp0"
set "TARGET=%~dp0porneste.bat"
set "WORKDIR=%~dp0"

powershell -NoProfile -ExecutionPolicy Bypass -Command "$ws = New-Object -ComObject WScript.Shell; $desktop = [Environment]::GetFolderPath('Desktop'); $lnk = $ws.CreateShortcut((Join-Path $desktop 'Bilete CFR Elevi.lnk')); $lnk.TargetPath = '%TARGET%'; $lnk.WorkingDirectory = '%WORKDIR%'; $lnk.Description = 'Porneste aplicatia Bilete CFR Elevi'; $lnk.Save(); Write-Host 'Scurtatura a fost creata pe Desktop: Bilete CFR Elevi.lnk'"
pause
endlocal
