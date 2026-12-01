<div align="center">
  <img src="public/icon/logo.svg" width="88" alt="" />

# Cloudflare Toolkit

**English** · [Tiếng Việt](README-vi.md)

![Chrome 140+](https://img.shields.io/badge/Chrome-140%2B-1a73e8?logo=googlechrome&logoColor=white)
[![GitHub Releases](https://img.shields.io/badge/GitHub-Releases-24292f?logo=github)](https://github.com/HungNth/cloudflare-toolkit/releases)

</div>

Manage domains and DNS records from multiple Cloudflare accounts in one Chrome tab. Toolkit keeps API tokens in an encrypted local Vault.

[![Domains dashboard with domain statuses, sample accounts, and management emails](docs/screenshots/dashboard.png)](docs/screenshots/dashboard.png)

[Browse all full-resolution screenshots](docs/screenshots/README.md)

## Install in Chrome

1. [Download the Chrome extension ZIP](https://github.com/HungNth/cloudflare-toolkit/releases/latest/download/cloudflare-toolkit-chrome.zip) and extract it. You can also [build from source](#build-from-source).
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Select **Load unpacked** and choose the folder containing `manifest.json`.
4. Click the **Cloudflare Toolkit** icon in the Chrome toolbar or Extensions menu to open the dashboard.

## Set up the Vault and add a Connection

1. Open Toolkit and choose a Vault password of at least 12 characters, then select **Create vault**. If Toolkit shows **Unlock your vault**, type your password and press Enter. To move a Vault to this profile, select **Restore from backup** and enter the password used to export it.
2. Create a scoped Cloudflare API token with the permissions below.
3. In Toolkit, select **Add connection**. Enter a **Management email** to identify the Connection, paste the API token, and select **Save connection**. Toolkit recognizes `cfat_` as an Account API Token and `cfut_` as a User API Token. For other prefixes, choose **Token type** manually.
4. Open **Domains**. Select a domain and, when several Connections can reach it, choose the Connection to use.

### Cloudflare API token permissions

- **User API Token** can be scoped to specific domains. Create one under **My Profile → API Tokens**. [Open API Tokens](https://dash.cloudflare.com/profile/api-tokens)
- **Account API Token** belongs to one Cloudflare account. Select the account and open **Manage account → Account API tokens**. [Cloudflare Account API Token guide](https://developers.cloudflare.com/fundamentals/api/get-started/account-owned-tokens/)

Select **Create Token** and name it, for example `Cloudflare Toolkit`. If you start with the **Edit zone DNS** template, check that the summary includes **Zone → Zone → Read**.

| Permission           | What it allows                                                         |
| -------------------- | ---------------------------------------------------------------------- |
| `Zone → Zone → Read` | List the domains the token can access.                                 |
| `Zone → Zone → Edit` | Pause, resume, or remove a domain (Zone Write in the API).              |
| `Zone → DNS → Edit`  | View and change DNS records. The API documentation calls it DNS Write. |

Choose **Specific zone** to limit the token to selected domains, or **All zones** to include future domains in that account. Use **Zone → DNS → Read** for read-only DNS access. Select **Continue to summary**, review the permissions and zones, then choose **Create Token**. [Create an API token](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/) · [Cloudflare permission reference](https://developers.cloudflare.com/fundamentals/api/reference/permissions/)

> [!IMPORTANT]
> Cloudflare shows the token value once. Save it in a password manager and keep it out of issues, chat, and source code.

## Manage DNS

[![DNS Records table with sample records and both proxy states](docs/screenshots/dns-records.png)](docs/screenshots/dns-records.png)

- **Find domains and records.** On **Domains**, review each domain’s status (**Active**, **Pending**, or **Paused**), search by domain name, sort the list, or filter by Cloudflare account and management email. In **DNS Records**, search by Type, Name, or Content.
- **Add, edit, or delete.** Choose **Add record** above the table or **Edit** or **Delete** in a row for `A`, `AAAA`, `CNAME`, `MX`, and `TXT` records. Toolkit displays every record type. Use a full domain name or `@` for the domain itself. Check the domain, account, and record contents before confirming a deletion. [Cloudflare DNS records guide](https://developers.cloudflare.com/dns/manage-dns-records/how-to/create-dns-records/)
- **Change several records together.** Select rows to delete them or set **Proxied** or **DNS only** on eligible records. When search is active, the header checkbox selects matching rows.
- **Import or export a zone file.** In **Import and Export**, use **Export** to download the entire zone as `<domain>.txt`. Import accepts BIND zone files up to 256 KiB and lets you toggle **Proxy imported DNS records** between **Proxied** and **DNS only**. For eligible records, an explicit `cf-proxied` tag takes precedence over that setting. [Cloudflare zone-file format](https://developers.cloudflare.com/dns/manage-dns-records/how-to/import-and-export/)

Use **Refresh domain** to reload the open domain’s status and DNS records.

Open the **Domain actions** (`⋯`) menu next to **Refresh domain** to pause or resume Cloudflare. While **Paused**, web traffic goes directly to the origin while Cloudflare continues to serve DNS. To remove the domain from its Cloudflare account, choose **Remove from Cloudflare**. You can export its DNS records before typing the domain name to confirm removal. If your registrar still points to Cloudflare nameservers, DNS resolution can stop.

## Add a domain to Cloudflare

1. In **Domains**, select **Add domain**, choose an **Account API Token** Connection, and enter the apex domain you already own, such as `example.com`. If this Connection has no visible domains, enter the **Account ID** shown in Cloudflare Dashboard. [Find your Account ID](https://developers.cloudflare.com/fundamentals/account/find-account-and-zone-ids/)
2. Select **Create zone** to start **Full setup**. Cloudflare lists Zone Edit or DNS Edit for the create-zone API. [Create Zone API permissions](https://developers.cloudflare.com/api/resources/zones/methods/create/)
3. Before changing nameservers on a live domain, import and verify its existing DNS records. Copy the assigned nameservers from **Domain status** and enter them at your registrar. [Cloudflare Full setup guide](https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/)
4. Select **Refresh domain** to check when Cloudflare changes the status from **Pending** to **Active**.

## Connections, appearance, and backups

- **Connections.** Use **Replace token** when a token expires. After changing token permissions or scope, select **Refresh domains**. **Remove** clears the saved Connection from Toolkit. Revoke the token itself on the Cloudflare **API Tokens** page.
- **Appearance.** Choose **System**, **Dark**, or **Light** in **Settings** or the header’s **Theme** menu. **System** follows your computer and is the default.
- **Vault password.** Use **Lock vault** to lock every Toolkit tab. Closing the tab keeps the Vault open for the current Chrome session. To change the password, go to **Settings → Change vault password** and enter your current password first.
- **Toolkit backups.** Export from **Settings** and confirm your Vault password to save an encrypted copy of Connections and preferences. To restore into an existing Vault, enter the backup’s password to preview it and the current Vault password to confirm replacement. Existing backups use the password they were exported with.

If you forget the Vault password, use **Forgot password? → Clear vault**, then create a Vault and add your Connections again.

## Develop and release

### Build from source

Requires [Node.js](https://nodejs.org/en/download) 22.12.0 or later and [pnpm](https://pnpm.io/installation) 12.23.0.

```sh
git clone https://github.com/HungNth/cloudflare-toolkit.git
cd cloudflare-toolkit
pnpm install --frozen-lockfile
pnpm build
```

Load `.output/chrome-mv3` via **Load unpacked** in `chrome://extensions`. After rebuilding, select **Reload** on the Toolkit card. [Chrome’s unpacked extension guide](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world#load-unpacked)

### Test and package

- `pnpm dev` runs WXT in development mode.
- `pnpm typecheck` checks TypeScript. Run `pnpm build` followed by `pnpm test:chrome` to exercise the extension in Chrome against mocked Cloudflare responses. Set `TOOLKIT_CHROME_PATH` to your Chrome executable when it differs from the test’s default macOS path.
- `pnpm zip` packages the extension. To publish the ZIP on GitHub, update `version` in `package.json` and push the matching tag, for example `v0.2.0`. GitHub Actions builds from that tag and attaches `cloudflare-toolkit-chrome.zip` to its Release.
