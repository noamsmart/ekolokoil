# Ekolokoil – משחק אקולוקו ישראל
Sanitized source snapshot of the deployed game, website, admin and forum as of 2026-12-22. This is a sanitized development source repository, not a live database backup.

## Layout
- `services/game/`: Node.js game server, static catalogs, quest and quiz data, Hebrew i18n, and email templates.
- `services/admin/`: admin service and interface.
- `services/forum/`: forum service (no posts or account data).
- `web/`: public website/runtime source bundle, storybook and site code. Bundle modules are compiled artifacts as deployed, not original pre-build source. Binary assets are restored using the checked manifest and script below.
- `manifests/`: inventory of included file checksums and omitted large public static packs.

## Development
Use Node 24 (the server uses node:sqlite and node:zlib). Use a clean development data directory; the game creates its DB. Never point the development environment at live production data. Set admin and forum service `GAME_DIR` to the game data directory and set `ADMIN_DIR`/`FORUM_DIR` to private local data directories outside version control. Set `EKO_ADMIN_USERS` or `EKO_FORUM_MODERATORS` to explicitly authorized development users. Email delivery requires separately configured authorized relay settings. Do not invoke mail or enable production routing in a local test.
Game defaults to port 3005; admin 3006; forum 3007. Configure a local reverse proxy for /nx/, /admin/ and forum routing as appropriate. No production configuration is included.

## Restore binary website assets
The initial online commit includes all audited text source. The 334 binary website assets (fonts, images, audio, WebAssembly) are not committed in this transfer. Run `python3 scripts/fetch_binary_assets.py` to restore them from the public site with exact size and SHA-256 verification. The script is safe to rerun; it refuses mismatched downloads. `manifests/binary-assets.tsv` records the source snapshot. The full inventory checksum manifest covers the source files and these restored assets.

## Large assets
This initial snapshot excludes active content release `f269c76d1a788e3d5820c6b5822ffbcf816aabe92eff33a5d40e2207da509ff3` (about 1.66 GB), the bake cache and origins-tc packs. The exact public paths, with byte counts, are listed in `manifests/public-content-files.tsv` relative to the site's root. Retrieve selected files from https://ekolokoil.com/ using their exact inventory paths, check size, and store them beneath `web/` (or sync through the owner's server using an authenticated tool). Prior content releases are intentionally omitted. Full offline game rendering requires these assets. Archived blog, private uploads, mutable state, debugging probes, account-derived login fixture and live records were excluded. The static subset of methods.json is retained; private/account-shaped responses are omitted. Catalog customer-owned fields are emptied.

Public export hardening: privileged test endpoints and username-based development exemptions were removed from the exported server. The local source differs from live production; no production patch or runtime security review is implied.

This is an initial reproducible source inventory, not a tested production deployment. No original artwork was redrawn or changed.
