# Architecture

Crosstown Rush separates **what everyone plays**, **what counts in the official standings**, and **what a player can remix**.

| Component | Responsibility |
| --- | --- |
| Daily map generator | Builds and checks routes at the day's difficulty and saves one official city when the date opens. |
| Run rules | Apply the same travel, cargo, signal, delivery, and scoring rules throughout the experience. |
| Result verification | Reconstructs a submitted route and derives its score from the official map. A legal route is not proof of who found it. |
| Daily standings and archive | Keep each day's results separate and retain the matching original map for later practice. |
| Remix workshop | Accepts bounded proposals from eligible players after a day closes, checks that they are playable, and keeps them separate from official maps and results. |

The daily map library sends one fixed map to players. A played route goes through result verification before it can enter the standings. At close, the original map and its results move into the archive. A top player can use that archived map as the starting point for a new bonus challenge, but the workshop cannot rewrite the original.

The client lays out each directed street and fits buildings and greenery into the free space around it. The date and street network determine the appearance at each screen size. The player’s trail comes from the confirmed moves in their own shift. Returning to a saved shift restores that trail, including the direction of each trip.

## Keeping the ranked shift

The server records the account’s first start and confirms decisions in order. A trip, its automatic deliveries and any automatic finish are saved together. Waiting for a light records the ticks it used. Each request carries the number of confirmed steps. Retrying one returns the same outcome, including when a second tab has already advanced. The server calculates points from the recorded route. When resuming an older unfinished shift, it keeps the confirmed steps and settles any pending handover or finish.

The intake record binds a complete action to its account, date, sequence and receipt time. At UTC midnight, intake for the old day closes. Its standings can stay provisional while the server processes actions accepted before the cutoff. Finalization freezes the score needed for an editing reward. Every account ranked first through third, including ties, can publish one certified edit with its own demonstrated route.

## Preparing each date

The midnight UTC job or the first request opens the daily. The server uses its installation's private seed, the date and recent puzzle history to generate routes for the scheduled difficulty. It checks candidate cities and their remixes before selecting a map. An operator can optionally prepare a private calendar for launch dates. After its last date, the server continues automatically. Only the tutorial and interface ship in the browser bundle.

Opening a date saves its official city atomically. Two simultaneous starts receive the same map. Returning players and archived shifts load that saved city even after a new build. [Calendar preparation](../scripts/preparation/README.md)

## Stored player data

The official installation stores Reddit account IDs, displayed usernames, confirmed moves, scores and published remixes so players can resume a shift and receive their editing reward. A scheduled job checks stored accounts in batches and removes their game records when Reddit no longer returns the account. A moderator can remove a published remix using its date and the remix ID shown in the archive. [Reddit storage](https://developers.reddit.com/docs/capabilities/server/redis)
