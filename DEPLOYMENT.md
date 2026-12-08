# Deploy Crosstown Rush to Reddit

Crosstown Rush runs as a Devvit interactive post. Its inline cover opens the expanded game. Reddit hosts the client, runs the game server and provides the installation’s Redis storage. You need no separate web host, database connection string or daily post bot. Use one dedicated subreddit for the live game so every player competes on the same map.

## Build and verify locally

Use Node.js 22.13 or newer, npm, Python 3.11 or newer for the map tests, and Chrome or Chromium for the browser walkthrough. Run these commands from the repository root with the checked-in lockfile.

```sh
npm ci
npm test
python3 -m unittest discover -s tests
npm run check:reddit
npm run test:browser
```

`npm run build:reddit` builds the inline cover and expanded view in `dist/client/` and the CommonJS server in `dist/server/index.cjs`. `npm run check:reddit` also checks the Devvit package and the source archive locally. The browser test uses the built client, a temporary database and a local server. Set `CHROME_BIN` to the executable path if Chrome is outside your search path.

`npm run dev` builds the client and serves the local game at [127.0.0.1:4173](http://127.0.0.1:4173). Restart the command after source edits. `npm start` serves a previously built client. Set `PORT` to change the port and `CROSSTOWN_DB` to choose a separate local save. Both local commands use the local server and a development calendar, even when the client was built with the Reddit command.

The Reddit build generates maps at runtime when run from a clean checkout. If `.local/ranked/season.json` exists, the build embeds that private calendar in the server instead. You can set `CROSSTOWN_RANKED_CATALOG` to a file outside the repository to select one explicitly. Use the same calendar and environment when checking, playtesting and publishing, since Devvit rebuilds for submission. Keep the seed key and local database private. [Prepare and verify a calendar](scripts/preparation/README.md)

## Connect the owner account and test community

1. Use the Reddit developer account that owns the app and moderates the target community. Confirm that the account owns the slug in `devvit.json` (`crosstown-rush` in this checkout). For a new app, register the name through the Developer Portal first. If the portal's setup wizard asks you to initialize a template, do that in an empty directory and return to this existing project. A different registered slug must also be used in `devvit.json` and in the install commands below. [Developer Portal](https://developers.reddit.com/new)
2. In the commands below, replace `TEST_SUBREDDIT` with a small test community you moderate, `OFFICIAL_SUBREDDIT` with the dedicated live community, and `VERSION` with the approved Devvit version. The two subreddits have separate saves and standings. Keep moderator access to both. [Reddit playtesting guide](https://developers.reddit.com/docs/guides/tools/playtest)
3. Sign in and start the playtest. The project pins the Devvit CLI and SDK together. The CLI builds, installs and watches the test version and prints the playtest link. Keep that terminal running.

```sh
npx devvit login
npx devvit whoami
npm run playtest -- TEST_SUBREDDIT
```

4. After the test install, use a second terminal in the project directory to set the community. At the interactive prompt enter the test community’s name without `r/`.

```sh
npx devvit settings set officialSubreddit
```

5. In the test subreddit’s moderator menu choose **Open or create Crosstown Rush**, then use the CLI’s playtest link to view the test version. The menu reopens the existing game post on later visits. Install and upgrade events warm the daily map. The menu creates the player-facing post.

`officialSubreddit` is shared by every installation of the same app. Switching it redirects access to the game API to the named community. Use the test value before launch. Once live, keep the value pointed at the official community. A concurrent full staging game needs its own registered app slug and setting.

## Check the installed game

| Try it on Reddit | Expected result |
| --- | --- |
| Open the post on mobile and desktop as a regular player. | The illustrated cover opens the expanded game. Both training routes are available before ranked play. The cover fits the feed without inner scrolling. |
| Open the post logged out. | The tutorials work. **Sign in with Reddit** opens Reddit’s account prompt. Signing in by itself leaves the ranked attempt available. |
| Start ranked as a signed-in player, take a road, close the post and return. | The shift resumes on the confirmed stop with the same fuel and cargo. Another account starts its own attempt on the same city. |
| Make a delivery, refuel on a pump map, and finish. | The receipt shows delivery payments and fuel spending. The earnings appear once in standings. Replaying in practice leaves that score in place. |
| Use the moderator menu twice and inspect the menu with a regular account. | The moderator reaches one persistent game post. Ordinary players have no post-creation or remix-removal action. |
| Reopen the same post after midnight UTC. | A new daily starts. The previous day enters the archive and becomes final once on-time actions settle. An eligible player can demonstrate and publish one remix. A moderator can remove that remix by date and ID. |

Record the test post permalink and version shown by Devvit. These checks exercise Reddit identity, installation-scoped storage and the embedded mobile and web views. The local simulation and Chromium suite can be rerun without spending a real account’s ranked attempt.

## Submit the single-community release

The root README supplies the player and moderator overview for review. In the Developer Portal, use **Crosstown Rush** as the display name. Suggested short description: “Plan a courier route on a new city map every day. Deliver parcels, pay for fuel and compare your first shift with the community.” Provide the test post permalink for reviewers. The repo contains the [privacy policy](docs/privacy.md) and [terms of play](docs/terms.md). They are bundled in the game. For portal policy URL fields, publish the same texts at two publicly readable pages you control, such as the official community’s wiki, and verify both links while logged out. Monitor that community’s modmail for support.

Submit the tested source for **unlisted** review. This matches the single official community. The command builds and uploads a new version and its source for Reddit’s review. Reddit assigns the next patch version by default. `package.json` records the package version independently. Use `--version X.Y.Z` only when a particular unused stable Devvit version is intended.

```sh
npx devvit publish
```

A separate `npx devvit upload` is useful when you want a private installable build. It does not submit a release for review and is optional before `publish`. Record the actual approved version from the Developer Portal. [Launch guide](https://developers.reddit.com/docs/guides/launch/launch-guide) · [Devvit CLI](https://developers.reddit.com/docs/guides/tools/devvit_cli) · [App review requirements](https://developers.reddit.com/docs/devvit_rules)

## Open the live game

Install the approved version on the official subreddit. Set `officialSubreddit` to the live name at the prompt. Verify the post with a regular account after this change.

```sh
npx devvit install OFFICIAL_SUBREDDIT crosstown-rush@VERSION
npx devvit settings set officialSubreddit
npx devvit logs OFFICIAL_SUBREDDIT crosstown-rush --since 30m
```

Use **Open or create Crosstown Rush** in the live subreddit and save the post permalink. That is the player link. The archive starts accumulating when dates open in this installation. Test accounts, past test maps and test scores stay in the test community. The moderator can reopen the same post after upgrades or create a replacement after deletion.

## Daily operation and updates

- **Daily map.** The midnight UTC job and the first request can open the date. On a fresh build the installation generates a private random seed in Redis and saves one verified map for the day. If you deliberately provide a server-only launch calendar, check that it covers the launch date. Within its prepared period a missing or exhausted day can be unavailable. Generation takes over after the last prepared date. [Calendar preparation](scripts/preparation/README.md)
- **Moderation.** Open the published bonus map from the archive to find its remix ID. Enter the original UTC date and ID in **Remove a Crosstown Rush remix**. A removed remix disappears from the archive. The official map and its standings remain available.
- **If dispatch cannot open.** If training works but ranked play reports the wrong community, check the global setting, the installed version and the post’s subreddit. For an unavailable daily, inspect the installation logs for map qualification errors. At a UTC rollover the previous standings may be provisional while the server completes on-time moves. Reopen the archive or refresh it after the scheduled maintenance pass.
- **Updates.** Playtest the change, submit the new version for review, then run the same `install` command with its approved version to upgrade the existing installation. Verify an already-opened map, a saved shift and the existing post after updating. Retain the prior approved version and source revision for diagnosis. An older build must understand stored rules and actions before it can serve those records safely.
