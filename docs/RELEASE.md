# Release checklist

Publishing needs your own accounts, so these steps are done by you. Everything they upload is prepared by the scripts below.

## 0. Prepare (every release)

```powershell
pnpm install
pnpm build
$env:E2E_CHANNEL = "msedge"; pnpm test:e2e
node scripts/package-extension.mjs
$env:E2E_CHANNEL = "msedge"; node scripts/store-assets.mjs
```

Bump the version in all three places first: `packages/extension/static/manifest.json`, `packages/mcp-server/package.json` and `VERSION` in `packages/mcp-server/src/index.ts`.

## 1. Publish the server to npm

One-time: create an account at [npmjs.com](https://www.npmjs.com/signup) and turn on two-factor authentication.

```powershell
npm login
cd packages/mcp-server
pnpm publish --access public
```

Use `pnpm publish` (not `npm publish`): it replaces the `workspace:*` references in `package.json` with real versions. Check the result:

```powershell
npx -y browser-bridge-agent@latest
```

It should print `bridge listening on ws://127.0.0.1:17345` and the pairing code to the terminal. Press Ctrl+C to stop.

### Update the MCP Registry listing

After a new server version is on npm, set the same version in `packages/mcp-server/server.json` (both `version` fields), then, from `packages/mcp-server`, run these two back to back (the registry login token expires within minutes):

```powershell
mcp-publisher login github
mcp-publisher publish
```

`mcp-publisher` comes from https://github.com/modelcontextprotocol/registry/releases (check the checksum). The package's `mcpName` (`io.github.babarqureshi16/browser-bridge`) must match `name` in `server.json`.

## 2. Publish the extension to the Chrome Web Store

One-time: register at the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole). Google charges a one-time US$5 registration fee and asks you to verify your email.

1. **Host the privacy policy:** make the repository public, then in its **Settings > Pages** choose *Deploy from a branch*, branch `main`, folder `/docs`. The landing page appears at `https://<you>.github.io/browser-bridge/` and the policy at `.../privacy.html`.
2. In the dashboard, click **New item** and upload `release/browser-bridge-extension-<version>.zip`.
3. **Store listing tab:** copy the text and images from `docs/STORE_LISTING.md`.
4. **Privacy practices tab:** copy the single purpose, the permission justifications and the data-usage answers from `docs/STORE_LISTING.md`, and paste the privacy policy link.
5. **Distribution:** choose Public, or Unlisted to share by link while you test.
6. **Notes for reviewers:** paste the text from `docs/REVIEWER_NOTES.md`.
7. Click **Submit for review**.

Review usually takes a few days. Because the extension uses the `debugger` permission and access to all sites, expect a closer review; it can take a few weeks. If the reviewer asks to narrow site access, the fix is to switch to per-site access tied to the existing allowlist.

## 3. After the store approves

- The store version has a different extension ID from your unpacked copy. Pairing works either way, but remove the unpacked copy so only one extension connects.
- If you set `BRIDGE_EXTENSION_ID` in your MCP config, update it to the store ID.
- Update the README and `docs/SETUP.md` with the store link.
