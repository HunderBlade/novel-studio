@echo off
if exist "%~dp0dist\NovelStudio\NovelStudio.exe" (
  start "" "%~dp0dist\NovelStudio\NovelStudio.exe"
) else (
  echo Khong tim thay dist\NovelStudio\NovelStudio.exe.
  echo Hay build lai bang: cd apps\desktop-shell ^&^& uv run pyinstaller --noconfirm --distpath ../../dist --workpath ../../build ../../packaging/NovelStudio.spec
  pause
)
