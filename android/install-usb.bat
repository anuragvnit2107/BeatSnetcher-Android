@echo off
setlocal enabledelayedexpansion

echo === BeatSnetcher USB Installer (Windows) ===
echo Make sure USB Debugging is ON in Developer Options on your Android phone.
echo.

where adb >nul 2>nul
if errorlevel 1 (
  echo [ERROR] adb not found in PATH. Install Android Platform Tools or open the /android folder in Android Studio.
  pause
  exit /b 1
)

echo Checking connected Android devices via USB...
adb devices
echo.

cd /d "%~dp0.."
call npm run android:sync
if errorlevel 1 (
  echo [ERROR] Failed to build web assets.
  pause
  exit /b 1
)

cd /d "%~dp0"
if exist gradlew.bat (
  call gradlew.bat installDebug
) else (
  where gradle >nul 2>nul
  if errorlevel 1 (
    echo [INFO] Open the "android" folder in Android Studio and click Run (green Play icon) to install directly to your USB phone.
    pause
    exit /b 1
  )
  call gradle installDebug
)

if errorlevel 1 (
  echo [ERROR] APK install failed. Check USB Debugging prompt on your phone screen.
  pause
  exit /b 1
)

echo Launching BeatSnetcher on your phone...
adb shell am start -n com.beatsnetcher.app/.MainActivity
echo Done!
pause
