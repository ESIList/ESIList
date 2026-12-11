# Welcome to the Geometry Dash Shitty List template!

# FAQ

---

### Website FAQ

Can I use the Shitty List template?

- Sure. Credits to the shitty list are embedded onto this template so keep that in.

The website isn't loading! What can I do?

- Since no webhost is perfect, downtime is expected. You can either wait till the
  website is back online or you can do some behind the scene stuff and run it
  locally.

---

### Usage FAQ

How do I add levels to the list?

- Use one of the provided template json files and modify the details to fill in the details
  accordingly. If there are any errors, the site will not load, or you will get a pop up
  saying which level isn't loading.

How do I add records to the list?

- Again, use one of the given templates, and modify the details accordingly. For mobile
  records, you can add the code `mobile: true` within the braces. Make sure there are no
  excess or missing commas, or the website might not load properly.

What are some common reasons for the website not loading?

- The most common cause is missing commas and inverted commas, or extra commas at the end of
  the last lines within list entries. A good way to find the error-causing lines can be found
  by using `Inspect Element` and going to the `Console` tab.

### Admin Panel setup

The Admin Panel uses a Cloudflare Worker to authenticate the admin and commit
changes to this repository. Public users can create an account with a username
and request access to a leaderboard profile.
An admin must approve each player link in **Player link requests** before the
account can edit that profile. Regular accounts cannot access admin operations;
the Worker checks the session role on every protected request.

1. Create a fine-grained GitHub token restricted to `ESIList/ESIList` with
   **Contents: Read and write** permission.
2. Create the production D1 database and copy its ID into the top-level
   `[[d1_databases]]` entry in `worker/wrangler.toml`:

   ```powershell
   npx wrangler@latest d1 create esilist-account-db
   npx wrangler@latest d1 migrations apply esilist-account-db --remote --config worker/wrangler.toml
   ```

3. In `worker/wrangler.toml`, set `ADMIN_ALLOWED_ORIGIN` to the exact HTTPS
   origin serving the website. Do not include a path or trailing slash. Change
   the rate limiter `namespace_id` to a numeric string unique to your Cloudflare account.
4. From the repository root, authenticate Wrangler and set the service secrets:

   ```powershell
   npx wrangler@latest login
   npx wrangler@latest secret put ADMIN_USERNAME --config worker/wrangler.toml
   npx wrangler@latest secret put ADMIN_PASSWORD --config worker/wrangler.toml
   npx wrangler@latest secret put SESSION_SECRET --config worker/wrangler.toml
   npx wrangler@latest secret put GITHUB_TOKEN --config worker/wrangler.toml
   ```

   Set `ADMIN_USERNAME` to `ESILIST`, choose a strong `ADMIN_PASSWORD`, and use
   at least 32 random characters for `SESSION_SECRET`. Provide the token from
   step 1 as `GITHUB_TOKEN`. Keep all of these values out of the website bundle
   and source control.
5. Deploy the Worker:

   ```powershell
   npx wrangler@latest deploy --config worker/wrangler.toml
   ```

6. Copy the deployed `workers.dev` URL into `recordsApiUrl` in
   `js/admin/config.js`, then publish the website.

After deploying, users can register from **Sign in**, sign in immediately, and
request their exact leaderboard name. Approve a request only after confirming
the player identity through a trusted channel. Approved users can configure
their own profile; those public profile changes are committed to the configured
GitHub branch. Daily roulette victories are counted once per UTC date for
approved, linked accounts and can be used as automatic achievement requirements.
Apply the D1 migrations and deploy the Worker before publishing the website so
the daily completion API is available.

Accounts use a unique username; the system does not collect or send email.
Usernames are case-insensitive and must contain 3-24 letters, numbers, or
underscores. To help a user recover a password, confirm their identity outside
the site, then use **Account recovery** in the Admin Panel to generate a
one-time reset link by username. The link expires after one hour and invalidates
the user's existing sessions after use. Share it privately.

#### Local Admin Panel

The local website can use a separate Worker and local D1 database instead of
the deployed service. Copy `worker/.dev.vars.example` to `worker/.dev.vars`:

```powershell
Copy-Item worker/.dev.vars.example worker/.dev.vars
```

Fill in your own admin username and password, plus a session secret with at
least 32 random characters. Keep `.dev.vars` private; it is ignored by Git. A
GitHub token is only needed if you want local saves to commit changes.

Run these commands from the repository root in separate terminals:

```powershell
npx.cmd --yes wrangler@latest d1 migrations apply esilist-account-db-local --local --config worker/wrangler.toml --env local
npx.cmd --yes wrangler@latest dev --config worker/wrangler.toml --env local --ip 127.0.0.1 --port 8787
python -m http.server 8765 --bind 127.0.0.1
```

Open `http://127.0.0.1:8765` (or `http://localhost:8765`). Local saves use the
`main` branch when a GitHub token is configured, so they create real commits;
change `GITHUB_BRANCH` in
`worker/wrangler.toml`'s local environment if you want to test against another
branch. The local Worker only allows loopback origins on port 8765; the
production origin policy remains HTTPS-only.

The login has an approximate limit of five attempts per IP per minute per
Cloudflare location; it is not a substitute for a strong password. The editor
includes **Verifications**, **Records**, **Changelog**, **Site settings**,
**Player profiles**, **Packs**, and **Achievements**. **Verifications** manages
runs and progress for levels not yet on the list, while **Records** shows every
listed level, including levels without records, and manages its completions and
progress. **Achievements**
manages the public catalog, point values, automatic thresholds, and per-player
grants, revocations, or restored automatic eligibility in `data/_achievements.json`.
Automatic rules can use completed levels (including verified levels), verified
level count, base leaderboard points, or a top-N base leaderboard rank.
An achievement can combine multiple automatic requirements, and all of them
must be met. Rules can also require specific levels, a number of completions
within the current top N, or every level within that top N. Verified levels
count as completed for these requirements. Existing achievements with a single
rule remain supported.
Achievement points are added to level points for the public leaderboard order
and total, while their subtotal remains visible separately on player profiles.
Automatic point and rank rules use the base leaderboard before achievement
points are added, preventing circular eligibility. **Changelog** adds and removes dated updates
displayed on the Changelog page. **Site settings** updates the version label
shown in the header, stored in `data/_site_config.json`.
**Player profiles** configures a player's logo, accent color, cover, title, bio,
HTTPS links, theme, featured achievements and levels, and the visibility and
order of profile sections. Uploaded profile images must be PNG, JPEG, or WebP
files no larger than 512 KB.

The public **Achievements** catalog is available from the **List** menu and
shows each achievement's point value and earning rule. The comparator supports
searching and swapping the selected levels or profiles, and profile comparisons
include earned achievement details.

Creating, moving, or deleting a listed level updates `data/_list.json` and
adds position-history entries for every level whose rank changes. Deleting a
level removes its JSON file from the repository after confirmation. A
verification can also be deleted from **Verifications**; its run file and
`data/runs/_runs.json` entry are removed together. The editor checks that the
relevant index has not changed elsewhere before applying deletions; reload and
retry if another update has landed. Each save is committed directly to the
configured GitHub branch.

Changes to level data or `data/_achievements.json` automatically trigger the
`Update leaderboard snapshots` workflow. It recalculates the current day's
combined player-points snapshot and replaces that date if one already exists,
preserving snapshots from earlier dates. It can also be started manually from the Actions
tab or requested from **Site settings** in the admin page. If another commit
reaches the branch during an update, the workflow recalculates from the latest
branch and retries the snapshot push up to three times. The workflow needs
Actions write permission for repository contents. Historical snapshots from
before achievements were introduced are not retroactively recalculated.

Verification entries can be reordered from their position field. Listed levels
can also be swapped directly, with `Placed [level] at #[position]` history
entries for both. The **Changelog** tab publishes and deletes dated plain-text
entries in `data/_changelog.json`; the Changelog page displays them alongside
its existing release notes.

After changing `worker/index.mjs`, redeploy the Worker with
`npx wrangler@latest deploy --config worker/wrangler.toml`. Publish the website
changes through the configured Cloudflare Pages deployment.

The site uses shareable player and level URLs, such as `/player/Name` and
`/level-name`. Cloudflare Pages uses the root `_redirects` file to serve
`index.html` for these routes on direct visits; local static servers should
provide an equivalent single-page-app fallback.

The Roulette page offers a normal mode (up to 100 random levels with increasing
percentage targets), single-draw (one random level with a random 1–100% minimum
target), and repeatable daily modes.
Session progress and personal statistics are saved locally; a share link
recreates the selected levels and progress in another browser.

---

## More Coming Soon!

## Repo Maintainers:

- Prometheus
- Emonadeo
