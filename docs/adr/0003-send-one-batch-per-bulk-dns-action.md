# Send one batch per bulk DNS action

Send one [Cloudflare DNS batch](https://developers.cloudflare.com/dns/manage-dns-records/how-to/batch-record-changes/) per confirmed bulk action so Cloudflare can accept or reject all of its writes in one database transaction. Keep the selection when Cloudflare reports a plan limit so the user can reduce the scope deliberately. A confirmed batch can still propagate through Cloudflare at different times for different records.
