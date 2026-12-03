# Developer setup

One-time steps to run Zennly Marketplace on your machine. Each person signs in as themselves; tokens and
secrets are never shared in chat or committed.

## 1. Tools

- **Node 24** (`nvm use` reads `.nvmrc`). The app needs Node 22 or newer (production builds on Node 22); the
  Plane scripts in step 4 need 24.
- **Python 3**, only for the helper scripts in `scripts/*.py` (SEO and screenshot checks). Not needed to run the app.
- **git** and access to `Zunkireelabs/zennly-marketplace`.

## 2. Get the code and install

```bash
git clone git@github.com:Zunkireelabs/zennly-marketplace.git ~/Projects/zennly-marketplace
cd ~/Projects/zennly-marketplace
nvm use
npm install        # also runs prisma generate and copies the maplibre worker
```

`npm install` also installs the `marketing` workspace, so one command covers both. It prints a vulnerability
count and a warning about install scripts; both are known and harmless for local setup.

## 3. Environment

```bash
cp .env.example .env
```

`.env` is ignored by git. Fill it in with real values from **Sadin**, through a secure channel (a password
manager or an encrypted message), **never in chat, tickets or commits**. `.env.example` explains each variable.
Use a Supabase project made for Zennly, not one shared with another app. Without the Supabase and book-spa
values, pages that read them will not work.

## 4. Run it

```bash
npm run dev        # http://localhost:3001
```

Other commands: `npm test` (Vitest), `npx eslint src --max-warnings 0` (the lint check CI runs; plain
`npm run lint` also scans `marketing/` and currently fails there), `npm run build`.
Testing from a phone on your network: use your machine's LAN address on port 3001.

## 5. Plane access (scripted, macOS only)

Lets `/project-pm sync` regenerate `tasks/TRACKER.md` in one shell call instead of many Plane MCP turns.
Guide: `~/Projects/zunkireelabs-org/tools/plane/README.md`.

1. Clone `Zunkireelabs/zunkireelabs-org` to `~/Projects/zunkireelabs-org` (the scripts live in `tools/plane/`).
2. Check `node --version` is 24 or newer.
3. Create the vault password in your keychain (generated, never typed, never in a file):

   ```bash
   security add-generic-password -a "$USER" -s mcporter-vault -l "mcporter OAuth vault password" -w "$(openssl rand -base64 32)"
   ```

4. Sign in to Plane as yourself (a browser opens; wait until the command returns):

   ```bash
   ~/Projects/zunkireelabs-org/tools/plane/mcp-run auth plane
   ```

5. Check it works (prints a ticket count):

   ```bash
   ~/Projects/zunkireelabs-org/tools/plane/mcp-run call plane.workitem action=count --no-oauth
   ```

You also need the Plane MCP server configured in Claude Code (`/mcp` → plane → authenticate). Without steps 1–5,
`/project-pm sync` falls back to the Plane MCP.

## How we work

Read `CLAUDE.md`: Plane tickets before work, `feature/ZMKT-n-short-name` branches, PRs to `main` titled
`ZMKT-n: what it does`, push and merge only on Sadin's OK.
