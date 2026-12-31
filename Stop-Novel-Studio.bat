@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "try { Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:4310/api/system/shutdown' -ContentType 'application/json' -Body '{}' -TimeoutSec 3 | Out-Null; Write-Host 'Da tat novel-studio an toan.' } catch { Write-Host 'Khong thay server novel-studio dang chay tai cong 4310.' }"
timeout /t 2 >nul
