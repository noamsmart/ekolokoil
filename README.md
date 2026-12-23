# Ekolokoil – משחק אקולוקו ישראל
Sanitized source snapshot of the deployed game, website, admin and forum as of 2026-12-22. This is a sanitized development source repository, not a live database backup.

## Layout
- `services/game/`: Node.js game server, static catalogs, quest and quiz data, Hebrew i18n, and email templates.
- `services/admin/`: admin service and interface.
- `services/forum/`: forum service (no posts or account data).
- `web/`: public website/runtime source bundle, storybook and site code. Bundle modules are compiled artifacts as deployed, not original pre-build source. Binary assets and large game packs are restored from the checksummed GitHub Release below.
- `manifests/`: source snapshot checksums and original static inventory. Release attachment manifests are authoritative for the published asset packs.

## Development
Use Node 24 (the server uses node:sqlite and node:zlib). Use a clean development data directory; the game creates its DB. Never point the development environment at live production data. Set admin and forum service `GAME_DIR` to the game data directory and set `ADMIN_DIR`/`FORUM_DIR` to private local data directories outside version control. Set `EKO_ADMIN_USERS` or `EKO_FORUM_MODERATORS` to explicitly authorized development users. Email delivery requires separately configured authorized relay settings. Do not invoke mail or enable production routing in a local test.
Game defaults to port 3005; admin 3006; forum 3007. Configure a local reverse proxy for /nx/, /admin/ and forum routing as appropriate. No production configuration is included.

## Download the game asset packs

The [public game assets release](https://github.com/noamsmart/ekolokoil/releases/tag/assets-2026-12-22-f269c76) contains six **release attachments**, totaling 4,820,732,656 compressed bytes and 29,205 verified public asset files (5,597,597,171 bytes after extraction). They include the active game content release `f269c76d1a788e3d5820c6b5822ffbcf816aabe92eff33a5d40e2207da509ff3`, bake and origins-tc packs, and the 334 previously missing website binaries.

**Use the named release attachments, not GitHub's automatically generated Source code ZIP/tar.gz.** The release tag `assets-2026-12-22-f269c76` is pinned to source commit `30d5f82b0c417a3f7d8c39410c71e8d3ad8a9c74`. The current `main` branch contains newer source and game assets that supersede matching older archive paths. Restore the current branch with the following Bash commands (Git, curl, Python 3.11+ and sha256sum):

```bash
git clone https://github.com/noamsmart/ekolokoil.git
cd ekolokoil
git switch main

downloads="$(mktemp -d)"
base="https://github.com/noamsmart/ekolokoil/releases/download/assets-2026-12-22-f269c76"
for file in ekolokoil-assets-{01,02,03,04,05}.tar.gz \
  ekolokoil-website-binaries.tar.gz asset-checksums.tsv \
  website-binary-checksums.tsv release-info.json SHA256SUMS; do
  curl --fail --location --retry 3 --output "$downloads/$file" "$base/$file" || exit 1
done

(cd "$downloads" && sha256sum --check SHA256SUMS) || exit 1
python3 scripts/restore_release_assets.py "$downloads" || exit 1
```

The archives contain `web/` paths. The restore script verifies each attachment and each archived member, adds missing assets, preserves all Git-tracked current files, and refuses conflicting untracked files. For the exact original historical source version, check out `30d5f82b0c417a3f7d8c39410c71e8d3ad8a9c74` in a separate clean clone, verify the attachments, and extract the six tar.gz archives into that repository root with GNU tar (`--no-same-owner --no-same-permissions`). After download, the included files can be restored without requesting anything from the production site. The two TSV files contain exact per-file SHA-256, byte counts, archive names and paths. Keep the download directory until you have verified the extracted files; do not commit the archives or restored cache packs to Git.

All archive and member checksums were verified before publication; room 101's 44 art files were also extracted and verified in a network-isolated test. This confirms asset restoration, not a full offline gameplay/rendering test. The release intentionally excludes account/player databases, private or ambiguous uploads, review-excluded asset paths and credential-shaped values, mutable state, historical blog archives, stale content copies, and debugging probes. Prior content releases and an account-derived login fixture are omitted. The source retains the static subset of methods.json; private/account-shaped responses are omitted and catalog customer-owned fields are emptied. Some review-excluded art may require separate authorized recovery.

Public export hardening: privileged test endpoints and username-based development exemptions were removed from the exported server. The local source differs from live production; no production patch or runtime security review is implied.

This is an initial reproducible source inventory, not a tested production deployment. No original artwork was redrawn or changed.

## Quest and quiz expansion
The current public source includes the deployed level-adaptive quest catalog and 25 additional Hebrew quiz banks. The server changes are delivered as the narrowly scoped, independently verified `patches/quest-expansion-public.patch`, not a new export of the complete production server or internal method records. After cloning the current branch and restoring release assets as described above, apply the patch once to the checked-out sanitized baseline **before starting the development server**:

```bash
git apply --check patches/quest-expansion-public.patch
git apply patches/quest-expansion-public.patch
node --check services/game/server.mjs
printf '%s  %s\n' '468178ebd2e6d88fdf0e814654f0ed7367f8b0b1038bd5839de519b7df777253' 'services/game/server.mjs' | sha256sum --check
```

The resulting public development adaptation loads all 57 quiz catalog entries from the independently reviewed `services/game/data/quiz-list.json` at startup and preserves the previously sanitized `methods.json` unchanged. The source checksum manifest describes the checked-in baseline and patch before application; the separate checksum above verifies the patched server. The production server hash intentionally differs. No additional internal method configuration, private account data, or live server configuration is published.

## Pet lifecycle, quest wire format and tutorial transition
After restoring the release assets and applying `patches/quest-expansion-public.patch` as above, apply the separately scoped public server updates in order. The first adds the verified native pet lifecycle and strict quest-wire fields; the second completes the native tutorial room transition and publishes the current journal. The complete production server and internal method configuration are intentionally not republished.

```bash
git apply --check patches/pet-quest-wire-public.patch
git apply patches/pet-quest-wire-public.patch
git apply --check patches/tutorial-transition-public.patch
git apply patches/tutorial-transition-public.patch
git apply --check patches/beginner-basketball-public.patch
git apply patches/beginner-basketball-public.patch
git apply --check patches/beginner-xp-public.patch
git apply patches/beginner-xp-public.patch
git apply --check patches/storage-quiz-xp-public.patch
git apply patches/storage-quiz-xp-public.patch
git apply --check patches/collection-pet-release-public.patch
git apply patches/collection-pet-release-public.patch
git apply --check patches/neta-seed-rewards-public.patch
git apply patches/neta-seed-rewards-public.patch
git apply --check patches/tutorial-durable-public.patch
git apply patches/tutorial-durable-public.patch
git apply --check patches/chat-mute-public.patch
git apply patches/chat-mute-public.patch
node --check services/game/server.mjs
printf '%s  %s\n' '3652d3496df4763f97aa0aff2f489e45df60c458a863df3561a5518d5168f093' 'services/game/server.mjs' | sha256sum --check

# After restoring the checksummed assets, update the exact public client callback
# and the two new native pet-art entries without replacing the full asset manifest.
python3 scripts/apply_pet_client_overlay.py --check
python3 scripts/apply_pet_client_overlay.py
python3 scripts/apply_tutorial_client_overlay.py --check
python3 scripts/apply_tutorial_client_overlay.py
python3 scripts/apply_storage_quiz_pet_client_overlay.py --check
python3 scripts/apply_storage_quiz_pet_client_overlay.py
python3 scripts/apply_collection_pet_science_client_overlay.py --check
python3 scripts/apply_collection_pet_science_client_overlay.py
python3 scripts/apply_sunshine_manifest_overlay.py --check
python3 scripts/apply_sunshine_manifest_overlay.py
python3 scripts/apply_lake_manifest_overlay.py --check
python3 scripts/apply_lake_manifest_overlay.py
python3 scripts/apply_sandworm_manifest_overlay.py --check
python3 scripts/apply_sandworm_manifest_overlay.py
python3 scripts/apply_science_manifest_overlay.py --check
python3 scripts/apply_science_manifest_overlay.py
python3 scripts/apply_quest_icon_manifest_overlay.py --check
python3 scripts/apply_quest_icon_manifest_overlay.py
python3 scripts/apply_quest_icon_cache_overlay.py --check
python3 scripts/apply_quest_icon_cache_overlay.py
python3 scripts/apply_quest_icon_flash_overlay.py --check
python3 scripts/apply_quest_icon_flash_overlay.py
python3 scripts/apply_sandworm_avatar_cache_overlay.py --check
python3 scripts/apply_sandworm_avatar_cache_overlay.py
python3 scripts/apply_sandworm_idle_overlay.py --check
python3 scripts/apply_sandworm_idle_overlay.py
python3 scripts/apply_leadership_hud_overlay.py --check
python3 scripts/apply_leadership_hud_overlay.py
python3 scripts/apply_fable_client_overlay.py --check
python3 scripts/apply_fable_client_overlay.py
python3 scripts/apply_turtle_manifest_overlay.py --check
python3 scripts/apply_turtle_manifest_overlay.py
python3 scripts/apply_neta_seed_client_overlay.py --check
python3 scripts/apply_neta_seed_client_overlay.py
python3 scripts/apply_neta_manifest_overlay.py --check
python3 scripts/apply_neta_manifest_overlay.py
python3 scripts/apply_mobile_tutorial_parity_overlay.py --check
python3 scripts/apply_mobile_tutorial_parity_overlay.py
```

The client overlay is idempotent, validates the expected baseline/result SHA256 of the native TsWorld bundle, verifies the two tracked native artwork files against their manifest hashes, and refuses conflicting manifest records or unrelated bundles. The intermediate pet client SHA256 is `0195de8f903259a073895b86be486b894389db9c85f6f9fe1354a3d346f71cf5`. The separately verified three-block tutorial client overlay must follow it; the final client SHA256 is `b0fb33c301a485b8c46e3421231e48dfbfc809ad0b00c3b1aa4df57560c6e211`. The tutorial overlay is idempotent and refuses a different client build. The public manifest is supplemented with two artwork rows; it may differ from the full live manifest due to previously restored source overlays. The source manifest checksums describe the checked-in baseline before these documented patches. All server patches were applied in sequence and syntax checked in an isolated public checkout; the client overlay was tested against the original public bundle and a scoped manifest copy. This is not a live account/player backup.

The checked-in static room-grid update also aligns 21 native door activation points with the corresponding room artwork; the updated grid is included directly, so no separate server patch is required for the door alignment.

The latest Bongo Sunshine rename is included directly in the reviewed site, native room records, NPC metadata and existing published quiz banks. The small Sunshine manifest overlay validates and updates exactly three room asset rows, without exporting the full production manifest. The basketball patch applies after the tutorial server patch and lowers the beginner quest target to one basket while introducing gentler early native gauge movement; corresponding quest and localization data are included directly. The final public patched-server checksum above intentionally differs from production due to retained public sanitizations.

The lake portal removal is included directly in the two native room descriptors and corresponding server room/grid records. Its verified manifest overlay updates only the two relevant asset rows. The final beginner XP patch reduces the first ten level thresholds, retaining the original reward calculation and later level curve; apply it after the basketball patch. No historical artwork or private player progression records were modified in this source export.

## Storage expansion, educational quiz rewards, XP reset and new native pet
The latest scoped public server patch adds category-safe paginated storage and paid expansions, resets the activity bar on a level-up, and awards education quiz rewards only once after a complete passing attempt. The seven-bundle client overlay validates every expected baseline and result checksum, applies exactly 60 bounded changes and refuses mismatched files. It requires the four current primary tracked public bundles; three alternate client builds are optional because they are not included in the reviewed source/release archives. If they are present, each is patched only against its exact verified prior build. The overlay was tested with all seven exact public pre-release builds and separately checked with the four restored primary bundles. No full alternative bundle or private server/methods export was added.

The reviewed native sandworm artwork and public static pet catalogs are included directly; the small sandworm manifest overlay adds only its two verified native artwork rows. See [Custom animal adoption policy](docs/CUSTOM-PET-ADOPTION.md): newly created custom species (including otter 1100 and sandworm 3050) are adoptable from level 1, with ordinary in-game price and native adoption quiz, without an extra pioneer requirement. Legacy species remain unchanged unless separately specified.

## Public science lab
The science lab at `/fun/science` (and `/fun/science/`) is included as native website HTML, CSS and JavaScript with the updated Fun navigation and two native room sign/link descriptors. The narrow science manifest overlay validates and updates only those two room asset rows. `deploy/science-route-map.entries.conf` contains the two verified public website path-map entries; place them inside the existing authorized website path-to-file map, not as an independent server/location block. No full shared production nginx configuration is included. Both routes and the static JS/CSS were verified HTTP 200 with exact release hashes.

## Collection help, Mist Peaks side quests, pet early release and science navigation
The latest scoped server patch adds a bounded owner-specific natural floor recycling opportunity for eligible beginner collection tasks, with real pickup and per-task/item accounting, plus the confirmed early pet release procedure without adult farewell reward or refund. The static catalog adds twelve Mist Peaks side quests (317 total at this release), their native localized groups/stages and updated hints, and removes three disabled pet game offers. Previously approved custom pet level-1 adoption policy remains in force. No player records or release credentials are included.

The subsequent client overlay contains exactly 25 scoped edits across the reviewed six pet-release and two WorldScene science-click bundles. It validates exact before/after checksums, requires four restored primary builds and marks four alternative/phone UI builds optional when not supplied by the reviewed public source archive. All eight outputs were tested against their exact scoped pre-release baselines; the primary public source remains recoverable, and no whole untracked client bundle or production config is published. The science click fix opens the verified public science URL and refreshes the relevant room descriptors without replacing other navigation.

The current approved native quest icon sheet and quest-artwork catalog map 317 tasks to story-book and side-leaf symbols (208 story, 109 side). The narrow quest-icon manifest overlay updates only the exact native panel asset row and validates the tracked file size and Git blob hash. Preserve existing native animation and symbol IDs; no other manifest or player quest state is included.

The quest icon cache overlay updates the two MapPanel variants with the exact native icon asset revision marker. The tracked primary MapPanel is required; the untracked alternative is optional and checked if supplied. Refresh the client after restoring to load the revised book/leaf icon sheet.

The quest icon flash-prevention overlay follows the cache revision overlay and passes the native quest group type to the panel artwork selector. It preselects the book or leaf frame for newly mapped quest groups, preserves valid legacy groups, and suppresses undefined interim frames. Both exact variant outputs were syntax-checked, checksum-verified against the scoped live release, and checked for idempotence. The alternate build remains optional.

The corrected native sandworm crawl animation replaces the two actual tracked `ANI_3050.json` assets. The manifest overlay now accepts the exact previous rows or adds the corrected rows on a fresh restore, validating the new art's sizes and Git blob hashes. The Avatar loader overlay changes only the species-3050 cache revision in both known builds (primary required, alternate optional); other species are unchanged. Both artwork files, both loader outputs and the scoped manifest output were checked against the live release hashes.

The final sandworm refinement preserves the approved crawl and adds opening/closing mouth animation. The same two overlays now accept the exact original or previous crawl-only versions and produce the final approved asset revision; no additional patch step is required. Both input versions and fresh manifest restoration were tested, including final SHA256 and idempotence.

## Approved classic website, native turtle, and fable activity
The reviewed 117 classic-modern site templates include the finalized Fun page and the corrected resident directory; the previously published Help v4 is unchanged. The final Science and Tortoise & Hare pages, art and scripts are directly included. Their existing reciprocal links are restored. Install the two scoped routing-map entries in `deploy/fable-route-map.entries.conf` inside the existing website path-to-file map (not as standalone server blocks). No full production Nginx configuration is included.

Native custom turtle 1300 is included with its approved walk artwork, pet catalog and localization, subject to the existing level-one custom adoption policy. The turtle manifest overlay adds only the two exact verified Git-object-SHA1 artwork rows. The updated lake and science manifest overlays validate the two final room descriptors using the raw SHA1 format of the approved live education-room rows, accepting the known earlier row versions and refusing conflicts; both now converge on the same final two rows. The separate Fable client overlay applies only three bounded edits to each of the two WorldScene variants, after the collection/science overlay, preserving the prior science link. The alternate build is optional if absent in the reviewed source/archive. The exact scoped live manifest and both client output checksums were reproduced with check-only, apply, idempotence, and syntax tests; no whole private manifest, full untracked alternative bundle, or internal configuration is exported.

The continuous-idle sandworm refinement changes only the species-3050 stationary (non-action, non-walking) native animation dispatch in both Avatar variants: five exact insertions each. It plays the existing native stand frames continuously rather than dispatching a random idle gesture, preserving native artwork, other pet behavior and walking/action selection. Run after the approved sandworm Avatar artwork revision overlay. Both output checksums and syntax/idempotence were verified against the live release. No full Avatar bundle is published.

The leadership HUD display-only overlay uses the native field width and compact numeric formatting for large leadership values, with a native hover/touch tooltip for the full value. Both current UIScene variants are patched from exact reviewed prior hashes using three bounded edits each. Original leadership value, panel artwork, backend behavior and all player state remain unchanged. Apply after the earlier UI overlays. Both final hashes, syntax, and idempotence were verified; no full UIScene bundle or account data is published.

## Neta nursery, seed ownership and native side missions
The approved native resident Neta (17038; native sprite 121_Neta_Alala) and nursery room 119, final motion, room layers, static map/room references, six gardening side missions 73314–73319, resident profile/directory and corrected public Garden FAQ are included directly. The active release reports 104 rooms and 323 quests, preserving the preceding mission catalog. The public server patch adds the verified native house seed inventory/reward flow and garden quest progress, scoped to the approved six tasks, with owner/eligibility/room requirements, request idempotence and rollback handling. This patch was applied to the prior sanitized public server and syntax checked; the resulting public source hash above intentionally differs from the live server's approved private-source hash (retained prior sanitization). No full production server, real account records, private settings or database data is included.

After prior public client overlays, apply the exact five-bundle seed/nursery UI and wire overlay, covering the schema source, both TsWorld builds and both WorldScene builds. The three tracked primary public builds are required; two alternatives are optional if absent. All five exact before/after public bundle hashes were reproduced from scoped preimages, node syntax and idempotence passed. The native room/NPC manifest overlay checks exact tracked bytes and recorded hash algorithm (new room rows use raw SHA1 while NPC rows use Git-object SHA1), updates exactly 18 approved rows in native order; it reproduced the exact live manifest SHA256 `54375e1c4302535aaa42727e34c88b3cdae0141a63a30208bae66220fce24dba` from its exact prior live manifest. No whole client bundles or full manifest added to public repository. The earlier worm and leadership HUD overlays remain in their existing restore order. Garden FAQ linked to approved native resident profile and does not change gameplay.

## Mobile tutorial parity
After the Neta client overlay, the optional alternate mobile TsWorld build receives ten bounded exact edits for authoritative tutorial completion handoff and stale speculative door invalidation. The primary desktop bundle, server, seed inventory and quest rules are unchanged. The script accepts only the previous verified mobile SHA256 `cdd081243f43c6b2451ab4da3afcf0bd6e090821979f495fa3a32b952c89eb4f` or final `dcb3a3e4fc18d08a4a540f376327ebf4ace3da4014acf141d552fa68688c83db`. If the alternate build is absent from the public asset archive, the script skips it; if supplied, conflicting bytes fail closed. Native dispatch, checksum, node syntax and idempotence were verified against the approved live release. No complete alternative bundle was added to this public repo.

## Durable tutorial completion
The final scoped server patch applies after the Neta seed-rewards patch. It prepares the completion flag, gift and home spawn coordinates in a detached draft, requires successful durable persistence before changing actual room presence or inventory, preserves old tutorial departure visibility, and makes a failed save return an error without publishing movement/reward. Successful replay does not repeat the reward or teleport. The four exact approved live diff hunks matched the prior sanitized public server uniquely and produce the public adapted checksum above; the verified live server SHA256 is `6cbd4890ad0449ecae0121ee78a30e5bda8d03dd34ad1ec68185d6abd21b067c`. The two hashes differ because previous public sanitization is preserved. The live release passed failure/retry/replay, SQLite rollback and normal room movement tests; public adaptation passed complete ordered patch application and Node syntax checks. No complete production server, account data, database or private settings are published.

## Durable moderation chat mute
The latest scoped server patch replaces only the native `mod.chatBlock` stub. It verifies moderator rank and lower-ranked online target, accepts the original enumerated UI reasons, rate-limits requests, atomically stores the ten-minute mute while preserving any longer existing mute, and acknowledges/notifies only after the durable write succeeds. Apply after the durable tutorial patch. The approved live server SHA256 is `aa3da6ceef86e64cc6363a51eddb842415496dd3b4e788cb296ba867817833c6`; the public adapted checksum above differs intentionally because prior source sanitization is preserved. The single exact live hunk matched the prior public source uniquely; full ordered patch application and Node syntax checks passed. No moderation records, player identifiers, production database, raw server, configuration or unrelated Sites migration source are included.
