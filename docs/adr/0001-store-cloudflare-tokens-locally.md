# Keep Cloudflare API tokens in a local encrypted vault

People managing several Cloudflare accounts can unlock their saved connections with one password each time they restart Chrome. The Toolkit stores scoped Cloudflare API tokens encrypted on the device. If the user loses the password, they must add the tokens again.

Closing the dashboard tab keeps the vault unlocked for the current Chrome session. Locking it manually or restarting Chrome requires the password again before any Toolkit tab can show domains or management emails.
