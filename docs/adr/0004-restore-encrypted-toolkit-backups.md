# Restore encrypted Toolkit backups under the destination Vault password

A Toolkit backup encrypts saved Connections, including API tokens, and durable preferences (theme and domain sort order) with the source Vault password. Cloudflare owns the live domain and DNS data, and unlock sessions and tab state are temporary.

Restoring to an existing profile requires both the backup password to read the file and fresh verification of the destination Vault password to authorize replacing its contents. This preserves the password the user already uses on that profile. A fresh profile can adopt the backup password during setup.

A successful restore starts a new unlocked Vault session across the profile because open tabs may still refer to Connections that the restore replaced. A failed or canceled restore preserves the original session.
