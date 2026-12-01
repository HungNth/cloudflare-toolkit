# Cloudflare Toolkit

Cloudflare Toolkit is a Chrome extension for people who use Cloudflare.

## Language

**Cloudflare Dashboard**

Cloudflare's web console for managing Cloudflare accounts and services.

**Cloudflare account**

The Cloudflare workspace that holds **Domains** and can own **Account API Tokens**. A new account can have zero domains.

**Toolkit dashboard**

The workspace in Cloudflare Toolkit where a user sees domains across Cloudflare accounts and manages their DNS records.

**Domain**

A DNS zone managed in a **Cloudflare account**. For example, `example.com` can be a domain with a DNS record for `www.example.com`.

**DNS record**

An entry in the DNS data of a **Domain**, such as an A, CNAME, or MX record.

**Content**

The data a **DNS record** publishes, such as the IPv4 address of an A record or the text of a TXT record.

**Zone file**

A text file in BIND format containing **DNS records** for a **Domain**. A Cloudflare zone file can also carry record comments, tags, and **Proxy status**.

**Proxy status**

The Cloudflare proxy setting on an eligible **DNS record**, with two values, **Proxied** and **DNS only**.

**Mixed**

A selection whose eligible **DNS records** include both **Proxied** and **DNS only** records.

**Bulk DNS action**

One action on selected **DNS records** in a **Domain** that sets their **Proxy status** or deletes them.

**Add domain**

Onboarding a domain the user already owns into a selected **Cloudflare account** with Full setup.

**Domain status**

The state Cloudflare reports for a **Domain**. A new Full setup domain is **Pending** while Cloudflare waits for the nameserver change and **Active** once Cloudflare verifies the change.

**Paused**

A **Domain** with Cloudflare's reverse proxy temporarily disabled. Cloudflare continues to serve DNS, and each **DNS record** retains its configured **Proxy status** for when proxying resumes.

**Remove from Cloudflare**

Removal of a **Domain** from its **Cloudflare account**. The domain registration stays with its registrar.

**Connection**

Access to Cloudflare through one **User API Token** or one **Account API Token**.

**Vault**

The password-protected collection of saved **Connections** on a Chrome profile, including their API tokens and **Management emails**.

**Vault password**

The password that unlocks a profile's **Vault**. Each **Toolkit backup** uses the Vault password in effect when the user exported it.

**Toolkit backup**

A password-encrypted copy of a profile's **Vault** and saved Toolkit preferences, used to restore them on the same or another Chrome profile.

**User API Token**

A token that acts on behalf of a Cloudflare user and can grant scoped access across their **Cloudflare accounts**.

**Account API Token**

A token owned by a single **Cloudflare account**, with access defined by its policies.

**Management email**

The contact email a user assigns to a **Connection** of either token type. The **Cloudflare account** name identifies the account that holds each **Domain**.
