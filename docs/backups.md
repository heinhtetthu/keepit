# Backups

## Backup

```bash
./scripts/backup.sh
```

Creates a PostgreSQL dump in `./backups/`.

## Restore

```bash
./scripts/restore.sh ./backups/backup_20261001_120000.sql
```

## Data Persistence

PostgreSQL data is stored in the `postgres_data` Docker volume, which persists across container restarts.

## Recommended Schedule

- Daily automated backups
- 30-day retention
- Test restores monthly

## Copies for a workspace's owner

These backups hold every workspace and are for Keepit's staff. An owner can take their own workspace as an SQL file, or have it sent to administrators on Telegram: [your-data.md](your-data.md#sql-file).

## Closed workspaces

A workspace its owner closed is deleted from the database 30 days later ([your-data.md](your-data.md)), but older backups still hold it until they age out (30 days with the schedule above, as the Privacy Policy says). If you restore a backup taken before the deletion, the workspace comes back as closed with its old `delete_after`, so the next billing worker cycle deletes it again. Its uploaded files are not in the database dump and stay deleted.
