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

The Admin Panel tab uses a Cloudflare Worker to authenticate editors and commit level
JSON files to this repository. The username, password, session signing key, and
GitHub token must be Cloudflare Worker secrets; do not put them in the website
JavaScript or commit them to the repository. The provided password is weak; set
a unique, randomly generated password before making the editor available.

1. Create a fine-grained GitHub token restricted to `ESIList/ESIList` with
   **Contents: Read and write** permission.
2. In `worker/wrangler.toml`, set `ADMIN_ALLOWED_ORIGIN` to the exact HTTPS
   origin serving the website. Do not include a path or trailing slash. Change
   the rate limiter `namespace_id` to an integer unique to your Cloudflare account.
3. From the repository root, authenticate Wrangler and set the service secrets:

   ```powershell
   npx wrangler@latest login
   npx wrangler@latest secret put ADMIN_USERNAME --config worker/wrangler.toml
   npx wrangler@latest secret put ADMIN_PASSWORD --config worker/wrangler.toml
   npx wrangler@latest secret put SESSION_SECRET --config worker/wrangler.toml
   npx wrangler@latest secret put GITHUB_TOKEN --config worker/wrangler.toml
   ```

   Set `ADMIN_USERNAME` to `ESILIST`, choose a strong `ADMIN_PASSWORD`, and use
   at least 32 random characters for `SESSION_SECRET`. Provide the token from
   step 1 as `GITHUB_TOKEN`.
4. Deploy the Worker:

   ```powershell
   npx wrangler@latest deploy --config worker/wrangler.toml
   ```

5. Copy the deployed `workers.dev` URL into `recordsApiUrl` in
   `js/admin/config.js`, then publish the website.

The login has an approximate limit of five attempts per IP per minute per
Cloudflare location; it is not a substitute for a strong password. The editor
has five sections: **Verifications** manages runs and progress for levels not
yet on the list, while **Records** shows every listed level, including levels
without records, and manages its completions and progress. **Achievements**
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
