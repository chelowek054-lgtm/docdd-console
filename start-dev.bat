@echo off
cd /d "%~dp0"
echo Запуск DocDD Console в dev-режиме...
call npm run start:built
pause
