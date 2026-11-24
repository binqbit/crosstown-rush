# Architecture

Crosstown Rush separates **what everyone plays**, **what counts in the official standings**, and **what a player can remix**.

| Component | Responsibility |
| --- | --- |
| Daily map library | Prepares and checks maps with different route decisions, then fixes the official map before its day starts. |
| Run rules | Apply the same travel, cargo, signal, delivery, and scoring rules throughout the experience. |
| Result verification | Reconstructs a submitted route and derives its score from the official map. A legal route is not proof of who found it. |
| Daily standings and archive | Keep each day's results separate and retain the matching original map for later practice. |
| Remix workshop | Accepts bounded proposals from eligible players after a day closes, checks that they are playable, and keeps them separate from official maps and results. |

The daily map library sends one fixed map to players. A played route goes through result verification before it can enter the standings. At close, the original map and its results move into the archive. A top player can use that archived map as the starting point for a new bonus challenge, but the workshop cannot rewrite the original.

The client lays out each directed street and fits buildings and greenery into the free space around it. The date and street network determine the appearance at each screen size. The player’s trail comes from the confirmed moves in their own shift. Returning to a saved shift restores that trail, including the direction of each trip.

## Keeping the ranked shift

The server records the account’s first start and confirms moves in order. Each action includes the number of already confirmed moves. Repeating a request after a lost reply recovers the same shift, including when a second tab already advanced it. The server derives points by replaying the route with the rules attached to the city.

The intake record binds a complete action to its account, date, sequence and receipt time. At UTC midnight, intake for the old day closes. Its standings can stay provisional while the server processes actions accepted before the cutoff. Finalization freezes the score needed for an editing reward. Every account ranked first through third, including ties, can publish one certified edit with its own demonstrated route.

## Preparing each date

The preparation tool selects a primary and a reserve, calculates their maximum scores, and checks each allowed remix before the day opens. Ranked builds use a privately seeded calendar. Only the tutorial and interface are distributed in the browser bundle. When the server opens a day, it stores the selected city for that installation. Returning players and archived shifts load this stored city even after a new build. [Calendar preparation](../scripts/preparation/README.md)

## Stored player data

The official installation stores Reddit account IDs, displayed usernames, confirmed moves, scores and published remixes so players can resume a shift and receive their editing reward. A scheduled job checks stored accounts in batches and removes their game records when Reddit no longer returns the account. A moderator can remove a published remix using its date and the remix ID shown in the archive. [Reddit storage](https://developers.reddit.com/docs/capabilities/server/redis)
