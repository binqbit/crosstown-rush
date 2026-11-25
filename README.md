# Crosstown Rush

Crosstown Rush is a daily courier puzzle for Reddit. Everyone gets the same city map and one van with two cargo slots. Choose which packages to pick up and tap the next stop. Your van delivers automatically at the main address. A road into a dead end shows what it will pay before you commit.

The clock advances when you act, not while you think. Take the nearby package for a reliable score, or leave room for a higher-value run across town. Compare routes on the daily leaderboard, then return to old maps for practice or to try a separate challenge shaped by a top player.

## Play locally

Use Node.js 22.13 or newer and npm. From the project directory run:

```sh
npm ci
npm run dev
```

Open [Crosstown Rush on localhost](http://127.0.0.1:4173). The tutorial is available immediately. Starting the daily assigns the browser its ranked attempt. The local server stores moves, scores and published remixes in `.local/couriers.sqlite`. Keeping the browser cookie lets you resume after restarting the server. The development calendar includes reproducible sample puzzles from November 23 through December 25, 2026. After that, the server generates each new UTC day's puzzle automatically.

## Run on Reddit

Build the game with `npm run build:reddit`. The Devvit post opens the game in an expanded view. Ranked play uses the account supplied by Reddit. The official installation keeps its own private generator seed and saves each day's verified map in Redis, so everyone plays the same city and can return to it in the archive. A new installation can generate its first map immediately. You can also supply a private calendar for specific launch dates. [Optional calendar preparation](scripts/preparation/README.md)

Sign in with `npx devvit login` using a developer account that moderates the test community. Run `npm run playtest -- SUBREDDIT` to install the test build there. After installation, set the global `officialSubreddit` to that community’s name with `npx devvit settings set officialSubreddit` in a second terminal. The moderator menu action **Open or create Crosstown Rush** creates the game post. The same post opens each new UTC day and provides access to the archive. [Reddit’s Devvit documentation](https://developers.reddit.com/docs/capabilities/devvit-web/devvit_web_overview)

## Verify the game

```sh
npm test
python3 -m unittest discover -s tests
npm run build
npm run test:browser
```

The browser check uses Chrome or Chromium and a temporary local database. Set `CHROME_BIN` to the browser executable if it is outside your search path. It plays a shift, restores a confirmed route, improves the score in practice and publishes a remix. It also opens a generated city for two couriers and advances the test clock to check that the next daily opens.

## Docs

- [Game design](docs/game-design.md) explains the rules, a worked route and how daily maps are chosen.
- [Concept](docs/concept.md): the game, the daily competition, and why a top finish matters.
- [How It Works](docs/how-it-works.md): from opening a map to replaying a community remix.
- [Architecture](docs/architecture.md): how daily maps, verified results, and remixes fit together.
