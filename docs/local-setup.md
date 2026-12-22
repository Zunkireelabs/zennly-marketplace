# Running zennly.io and bookX on your Mac

Both run here with their own local databases and made-up studios. Nothing connects to a live or staging database.

## Before the first time

- OrbStack open (these scripts never start it)
- `supabase` CLI, Node 22 or newer, and Homebrew `bash` and `libpq`
- The bookX repo at `~/Projects/bookX` (another place: set `BOOKX_REPO`)
- No `.env` or `.env.local` of your own in this folder. **Never copy the main folder's: it points at the live database.**

## Start

```sh
scripts/local/start.sh
```

The first time takes a few minutes: it makes a bookX copy at `~/Projects/bookX-wt/zennly-app-local`, builds both databases,
installs packages and writes `.env`. Later starts are quick and keep your data.

| What | Where |
| --- | --- |
| Website | http://localhost:3101 |
| Sign-in codes (no real email is sent) | http://127.0.0.1:57424 |

Sign in with any `.test` address, for example `asha@sample.test`, then read the code on the sign-in codes page.
Booking confirmations are not emailed; the website's output says so.

Studios: **Nuad Thai Spa** and **Sami's Brow and Lashes**, with sample services, team, prices and hours.

## Stop

`Ctrl-C` stops the website. To stop the databases too (data is kept):

```sh
scripts/local/stop.sh
```

## Reset

Deletes both local databases and `.env`. The next start builds them again.

```sh
scripts/local/reset.sh
```

It only deletes the `zennly-app-bookx` and `zennly-app-market` projects.

## When it fails

| What you see | What to do |
| --- | --- |
| `OrbStack is not running` | Open OrbStack, then start again. |
| `Safety check failed` | The `STOP` line names a setting that points somewhere else, or a real email key. Remove it from that file, or `unset` it in your shell. |
| `.env exists and was not written by this script` | Move that file away. |
| `bookX database is half built` | `scripts/local/reset.sh`, then start again. |
| `FAILED: ...` | The lines above it are the tool's own error. The full output is in `scripts/local/.run/last.log` (it can hold local keys: don't paste it anywhere). |
| Port already in use | Something else uses 3101, 5742x or 5842x. Stop it, if it is yours. |
| Everything is slow or containers stop | OrbStack may be out of memory. Stop what you don't need. |
| A booking page says online booking isn't available | The bookX database or its functions are not up. Run `scripts/local/start.sh` again. |

## Good to know

- The local database ports are open to your Wi-Fi network with well-known local passwords. They hold made-up data
  only; keep it that way, and stop them on a network you don't trust.
- The website still fetches some things from the internet while running (Google fonts, the npm package list, maps and
  photos in the browser). None of these is a database.
- `scripts/local/check-env.mjs` is the safety check. Every script runs it first.
