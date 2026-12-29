# Backup and restore

A backup is the **database and the `server/storage` folder together**. These steps were tested on 29 December 2026: all tables and videos came back identical. Commands are for Windows PowerShell, in the project folder. `server/backups` is not in Git.

## Back up
```powershell
$day = Get-Date -Format yyyy-MM-dd
New-Item -ItemType Directory -Force server\backups\$day
C:\xampp\mysql\bin\mysqldump.exe -u root --single-transaction --routines --result-file=server\backups\$day\db.sql training_crm
if (Test-Path server\storage) { Copy-Item server\storage server\backups\$day\storage -Recurse }
Get-Content server\backups\$day\db.sql -Tail 1
```
The last line must say `Dump completed`. Add `-p` after `root` if the database has a password. Then copy the folder to another disk. Keep `server/.env` separately, for example in a password manager.

## Restore
Restore into a **new** database, so the current one stays as it is.
```powershell
C:\xampp\mysql\bin\mysql.exe -u root -e "CREATE DATABASE training_crm_restored CHARACTER SET utf8mb4"
cmd /c "C:\xampp\mysql\bin\mysql.exe -u root training_crm_restored < server\backups\<date>\db.sql"
```
1. Stop the app.
2. In `server/.env` set `DB_NAME=training_crm_restored` and `LOCAL_STORAGE_PATH` to the restored storage folder.
3. Start the app and play one old video.

## Before migration 005
The database as it was before the 90-day update: `server/backups/training_crm-before-005.sql`. To go back without restoring, `npm run db:rollback` in `server/` undoes migration 005. It removes the pause history and new lesson fields, and the older app version is needed afterwards.
