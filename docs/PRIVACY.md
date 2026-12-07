# Browser Bridge privacy policy

_Last updated: 7 December 2026_

Browser Bridge is a Chrome extension, with a companion program called `browser-bridge-agent`, that lets AI agents running on your own computer read and act on web pages, each in its own "Agent · name" tab group.

## The short version

- Browser Bridge has **no servers, no accounts, no ads, no analytics and no tracking**.
- The extension talks only to the `browser-bridge-agent` program on **your own computer** (address 127.0.0.1).
- What happens to page content after that depends on the AI agent you use (see "Your AI agent" below).

## What the extension handles

When an AI agent asks, and only for tabs in that agent's own tab group on sites you have approved, the extension reads:

- page text, the page's structure (buttons, links, form fields and their labels), and screenshots;
- console messages and network request details, for debugging;
- the URL and title of the agent's tabs.

It passes these to `browser-bridge-agent` on your computer, which passes them to the agent that asked.

When an agent uploads a file, Chrome reads that file from your disk and sends it to the website, exactly as if you had picked it. Files outside the folders you list in Settings need your approval each time, and key, credential and browser-profile files are always refused. Browser Bridge itself never copies, stores or transmits file contents anywhere else.

The extension never reads your other tabs, never reads password, card-number or one-time-code fields, and never acts on banking, payment, crypto, account or password-manager sites.

## What is stored, and where

Everything is stored locally, in Chrome's extension storage and in a folder on your computer:

| Data | Where | Why |
| --- | --- | --- |
| Pairing token | Extension storage and `~/.browser-bridge/token` | So the extension and the local program recognise each other |
| Approved sites | Extension storage | So you are not asked again |
| Activity log (time, agent name, tool, site, short description, result) | Extension storage, last 500 entries | So you can see what each agent did. Typed text and form values are never stored. |
| Settings (site mode, prompts, upload folders, pause state, port) | Extension storage | Your choices |

You can clear the log from the Activity log page, remove approved sites in Settings, and remove everything by uninstalling the extension and deleting the `~/.browser-bridge` folder.

## The support card

The popup may show a small card with links to the project's GitHub page, a donation page and a sign-up page for news about future paid features, at most once per browser session. Nothing is sent anywhere unless you click a link, which then opens that page in a normal tab. You can turn the card off in Settings.

## Your AI agent

Browser Bridge gives page content to the AI agent you connected (for example Google Antigravity, Claude Code or Cursor). That agent may send it to its AI model provider to decide what to do next. Those services are governed by their own privacy policies, not this one. Approve only sites you are comfortable sharing with your agents.

## Sharing and selling

Browser Bridge does not sell, rent or share any data with anyone, and does not use data for advertising, credit decisions or any purpose other than letting your own agents work in your browser.

## Changes and contact

If this policy changes, the date above will change. Questions: open an issue on the project's GitHub page, or use the contact details on the Chrome Web Store listing.
