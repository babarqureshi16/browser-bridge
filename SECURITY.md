# Security policy

Browser Bridge lets AI agents act in a person's real, signed-in browser, so security reports are taken seriously.

## Reporting a vulnerability

Please **don't open a public issue** for security problems. Use GitHub's private reporting instead: on the repository page, go to **Security > Report a vulnerability**.

Include what an attacker could do, the steps to reproduce, and the version (the extension's version is in `chrome://extensions`).

You'll get a reply as soon as possible. Once a fix is released, you'll be credited in the changelog if you'd like.

## In scope

- A web page (for example through prompt injection) getting the agent past an approval, the blocked-site list, the secret-field refusal or the upload checks.
- Any way for a website or another local program to talk to the local server or the extension without pairing.
- Data leaving the user's computer other than through the agent the user connected.
- The activity log storing typed text, form values or file contents.

## Out of scope

- What the user's own AI agent does with page content after Browser Bridge hands it over.
- Actions the user approved, or that the user's settings allow (for example "Allow all sites" or "Don't ask" for risky actions).
- Sites that ban automation in their terms of service.

## Design notes

- The server listens on `127.0.0.1` only and accepts Chrome extension origins or local programs; both must present the pairing token.
- The pairing token is 32 random bytes, stored in `~/.browser-bridge/token` and in the extension's storage.
- All safeguards run inside the extension, so a compromised or confused agent can't switch them off.
