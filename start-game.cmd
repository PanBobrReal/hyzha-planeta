@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1
title Хижа планета
set "PORT=3000"
set "HP_TEST="
echo Залиште це вікно відкритим до завершення партії.
node.exe server.js --open
if errorlevel 1 pause
