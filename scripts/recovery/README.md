# Daily database backups and recovery

Run on a trusted Linux machine with a persistent user service, Bash, GNU coreutils, OpenSSL 3 and PostgreSQL tools on PATH. The example timer runs at 11:30 pm India time. Adjust it to follow the last shift. No scheduler is enabled by installing the code.

## Prepare

1. Give the backup account read access to all required tables and sequences. Use a direct PostgreSQL endpoint with TLS verification for remote connections. Use a private libpq service named mahadev in ~/.pg_service.conf and a mode 0600 ~/.pgpass. Check the database name before the first run. Keep passwords out of the repository and command line.
2. Use a PostgreSQL client compatible with the database version. Install the owner's public RSA encryption certificate in PEM format and independently verify its SHA-256 fingerprint. Keep a tested copy of the private key and passphrase separately, off the backup machine. Without them recovery is impossible.
3. Create a private mode 0700 archive directory outside the application, preferably on a separate volume. Maintain a second off-site copy with independent access controls. The script neither uploads nor prunes files. Monitor free space and retain older verified copies.
4. Create ~/.config/mahadev/backup.env with permissions 0600, substituting actual values for both placeholders.

```
PGSERVICE=mahadev
DESK_CERT=/absolute/path/to/owner-public.pem
DESK_BACKUP_DIR=/absolute/private/backup/path
```

## Install from this directory

```sh
install -Dm700 desk-backup.sh ~/.local/lib/mahadev/desk-backup.sh
install -m700 failure.sh ~/.local/lib/mahadev/
mkdir -p ~/.config/systemd/user
install -m600 mahadev-failure@.service mahadev-backup.service mahadev-backup.timer ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user start mahadev-backup.service
journalctl --user -u mahadev-backup.service -n 20
```

On the isolated recovery host, use a trusted archive, the corresponding private RSA key in PEM format, and matching PostgreSQL server tools including initdb and pg_ctl. Run as an unprivileged user with space for the restored data.

```sh
export DESK_KEY=/protected/path/to/recovery-key.pem
bash desk-backup.sh drill /absolute/path/to/mahadev-ARCHIVE
```

Compare row counts with the source at backup time. A checksum detects accidental damage only. Never restore an untrusted archive. The drill uses a temporary password-protected loopback database, then removes the test cluster. After a successful drill, enable scheduling on the backup host.

```sh
systemctl --user enable --now mahadev-backup.timer
systemctl --user list-timers mahadev-backup.timer
```

Ensure the user service runs after logout or reboot. Check the latest archive and job status daily, repeat drills regularly and after schema changes.

## Incident recovery

Stop shop writes, preserve the damaged database and identify the latest known-good archive. Run the drill first. Provision an empty replacement database with the required extensions, roles and grants. Configure the recovery shell to point only at that replacement. Verify its identity with psql before restoring.

```sh
set -o pipefail
openssl cms -decrypt -binary -inform DER -in /trusted/archive/database.cms -inkey "$DESK_KEY" | pg_restore --exit-on-error --single-transaction --no-owner --no-privileges --dbname=mahadev_replacement
```

Check register, closing and audit counts, most recent bills, stock, outstanding balances, permissions and sign-in with a matching app version. Reconcile paper bills since the snapshot. Switch the app connection only after owner approval. Keep the original database for rollback. Database dumps exclude external files, external storage, environment settings and cluster roles. Back these up separately. Changes after the last successful backup require separate recovery.

## Monitor the nightly backup

After the first successful backup and restore drill, install the independent 7 am India time check on the backup host.

```sh
install -m600 mahadev-check.service mahadev-check.timer ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user start mahadev-check.service
systemctl --user enable --now mahadev-check.timer
systemctl --user list-timers mahadev-check.timer
journalctl --user -u mahadev-check.service -n 10
```

The check fails if the newest completed archive is missing, incomplete, damaged, future-dated or older than one daily interval. A failed unit appears in systemd. Configure external monitoring for failed or missed runs on the host to receive notifications. No message is sent automatically. Checksum verification does not verify decryption or database contents. Keep running isolated restore drills.

## Owner dashboard reports

Create a private directory on the trusted host and set DESK_RECEIPT_DIR to its absolute path in the check service environment. Use the same variable in the isolated drill shell. A successful check writes check.json and a successful restore writes drill.json. Only the archive digest and timestamps are included. A failure leaves the previous receipt in place. Review failed units separately. Preserve the archive modification time when moving an archive.

In Reports → Owner operations → Devices, offline work & backups, open the two JSON reports from a trusted source. The browser compares digests and the archive age against the daily schedule. Reports are self-reported snapshots and are cleared on reload. They cannot authenticate the host or prove the latest scheduled job ran. Never upload a dump or recovery key. The private records ZIP is a separate export.

## Release and rollback

CI compares the disposable PostgreSQL schema to the Prisma model and rehearses dump, encryption, verification and restore on sample records. Before any production migration, inventory drift on a restored copy, record the deployed revision and validate rollback there. Production retains its existing additive-only schema policy. For this release roll back application code to the preceding verified deployment if needed. Preserve local offline queues and reconcile acknowledgements before resuming writes.

### Failure alerts

Install the alert script and template above even for an existing backup host. Reinstall both service units and reload systemd. Test with `systemctl --user start mahadev-failure@mahadev-check.service` before enabling any external handler. A failure leaves a last-failure timestamp in ~/.local/state/mahadev (or XDG_STATE_HOME), writes to the journal and requests a desktop alert where available. Compare that timestamp with the next successful receipt. The timestamp remains for review.

For remote alerts the owner can provide a private executable ~/.config/mahadev/on-failure taking the job name and UTC timestamp. The alert service does not load database credentials. No remote recipient is configured. Monitor host availability independently since a powered-off machine cannot report failures.

### Weekly isolated verification

On a separate recovery host, install mahadev-drill.service and mahadev-drill.timer alongside the failure template and scripts. Configure private ~/.config/mahadev/drill.env with DESK_BACKUP_DIR, DESK_RECEIPT_DIR, DESK_KEY and PATH pointing to PostgreSQL tools. Supply the latest encrypted archive, preserving modification time. Keep the private key off the backup host. Run `systemctl --user daemon-reload`, test `systemctl --user start mahadev-drill.service`, inspect the receipt and then enable with `systemctl --user enable --now mahadev-drill.timer`. Each Sunday the job checks freshness and digest before restoring into a disposable cluster. A failed run triggers the local alert.
