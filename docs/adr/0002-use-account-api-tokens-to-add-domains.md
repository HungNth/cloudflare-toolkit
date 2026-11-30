# Use Account API Tokens to add domains

Use a scoped Account API Token to add a domain to its owning Cloudflare account, and continue to support User API Tokens for delegated DNS access. Identify the target account from the connection's visible domains and ask for the Account ID when adding a domain through a connection with no visible domains, so routine setup can use the token's existing zone permissions. Toolkit creates the Full setup zone and presents its nameservers, while the Cloudflare Dashboard handles importing existing DNS records before the user changes nameservers at the registrar.

Cloudflare remains the source of nameservers and status so a user can reopen the domain after changing nameservers and refresh its activation state.

**Amendment.** Users can also import an existing zone file from the Toolkit's DNS Records page. The setup guidance points there so users can import and review records for the pending domain before changing nameservers. Cloudflare processes the import through its zone import API.
