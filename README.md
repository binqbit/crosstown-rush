# Crosstown Rush

Crosstown Rush is a daily courier puzzle for Reddit. Everyone in the official community gets the same city, a van with two cargo slots and one ranked shift per UTC day. Bring home the most money after fuel costs. The challenge is deciding which deliveries fit together before you commit to a one-way street.

## Play a shift

1. Choose **Open game** on the Reddit post. **Play tutorial** gives you a practice van with a parcel already aboard. **Try fuel & deliveries** lets you practice buying fuel. Opening the post or either tutorial leaves your ranked attempt available.
2. At a pickup, use **+** in a free cargo slot. Check the destination, its payment and the fuel needed. You can leave a box behind. Choose the next stop on the map or in the road list. Driving, loading, unloading and waiting at a light burn fuel. Reading the map is free.
3. The van delivers automatically at a parcel’s main address. Some stops accept a smaller payment. On maps with a pump, your starter delivery pays for a refill at $2 per gallon. The shift ends when you finish it or have no more paying deliveries within reach. Choose **View results** to see your receipt.

## The daily competition

Sign in and choose **Start ranked shift** for your one official attempt. Return to the same post to resume your confirmed moves. Finish before midnight UTC to enter that day’s standings. Equal earnings share a place. After finishing, try another route in practice and see what you could have earned. The daily leaderboard keeps your first result.

Each new day has a fresh city. The **Archive** keeps previous cities and standings. After a day closes and its scores are final, everyone in places 1–3, including ties, may publish one remix. Choose an available road, signal or parcel edit and complete a paying route on it. Other players can play the published version from the archive. The original city keeps its own standings.

## Host it on Reddit

The game is designed for one official subreddit. The app owner submits an unlisted version for Reddit review and installs the approved version in the community they moderate. Set the app’s global **officialSubreddit** to the community name. In the subreddit’s moderator menu, choose **Open or create Crosstown Rush**. Share that post with players. It opens the current UTC day automatically, so moderators can keep the same link every day.

To moderate a bonus map, open it from the archive and note its original UTC date and displayed **Remix ID**. Use **Remove a Crosstown Rush remix** in the moderator menu. Players can reach the hosting moderators through **Message the mods** on the subreddit. The game’s **Privacy policy** and **Terms of play** are available from **Daily shift**.

## Run and build from source

With Node.js 22.13 or newer and npm, run the following from the repository root.

```sh
npm ci
npm run dev
```

Open [the local game](http://127.0.0.1:4173) or [the fuel tutorial](http://127.0.0.1:4173/#fuel). The local game keeps a browser-specific courier and a SQLite database in `.local/`. On Reddit, the account comes from Reddit and the official installation keeps game records in Devvit Redis.

`npm run build:reddit` builds the two Reddit views and the game server. `npm run check:reddit` verifies the release package locally. For playtesting, publishing, installing a reviewed version and checking the live post, follow the [Reddit deployment guide](DEPLOYMENT.md).

## Game documentation

- [Concept and motivation](docs/concept.md) explains the delivery choices, practice and the reward for a top finish.
- [How to play](docs/how-it-works.md) follows a player through a shift and into the archive.
- [Game design](docs/game-design.md) covers fuel, scoring, map generation, difficulty and worked routes.
- [Architecture](docs/architecture.md) explains how the official day, account, standings and remixes fit together.
- [Privacy policy](docs/privacy.md) and [terms of play](docs/terms.md) are the same texts available in the game.
