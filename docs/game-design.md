# Game design

Is it worth using the van’s last free slot on the package in front of you? In Crosstown Rush, everyone in the official subreddit gets the same city for the day. Your goal is to earn as many delivery points as you can in one shift. You can study the map for as long as the daily is open. The shift clock advances only when you act.

## A shift in the van

You start at tick 0 with two cargo slots, one package aboard and zero points. Each road shows its direction and travel cost. Highlighted signs mark the stops you can reach this turn. Each package shows where to collect it, its delivery address and payment, and any alternative address that accepts it for less.

The day's street connections determine where the stops sit and how the streets curve between them. Buildings, courtyards and trees are placed around that network. Everyone gets the same city for the date. A smaller screen gets a layout that fits the same stops and connections. A remix keeps the original city's geography when it changes the timing of a road or the pickup addresses.

Follow the arrowheads from one stop to the next. After a confirmed trip the street keeps a trail in the direction you drove. If both directions exist, each has its own markings. Loading, delivering and waiting leave the trail as it was. Resuming a ranked shift restores the route you actually drove.

Tap a carried package’s main or alternate address to see the earliest route there from your current stop. A blue dashed line marks the streets. The route lists any waits for green and reserves one tick to unload. If you can no longer deliver there, the ticket explains why. The preview updates after each action and costs no ticks. You still decide where to drive and which jobs to take.

| Action | What happens |
| --- | --- |
| Drive | Choose a connected stop by name, on the map or in the list of destinations. The van takes the one-way road to that stop and spends its travel cost. At a signaled crossing you must depart on a listed green tick. Once you leave, you can finish crossing even if the light turns red. |
| Pick up | Spend one tick to load one package at your stop. It takes one free slot. Driving past leaves it there, so consider whether the one-way streets will let you come back. |
| Deliver | At the main address the van automatically hands over the parcel, spends one tick and credits its price. Main-address parcels for the same stop unload together. At an alternate address with another paying trip still available, choose whether to accept the smaller payment or keep the parcel. On the last opportunity, all accepted parcels unload together. |
| Wait for green | At a red crossing, the wait button shows the ticks until the next usable green. One tap advances the clock by that amount. You can still choose another open road. |
| Finish | End the shift immediately and keep the points already earned. Finishing takes no ticks. |

The shift ends automatically when time runs out or when no remaining parcel can earn points from your position. The check includes parcels you could still pick up and crossings that open later. The map stays visible for the last drive. Once the van arrives, the player sees the final delivery and total, then chooses **View results** to open the receipt. On a 42-tick map, arriving at tick 41 leaves one tick to unload. Arriving at tick 42 leaves the parcels aboard. The destination button includes unloading time and warns when the trip ends the shift.

## How delivery points are chosen and counted

**Every package can pay once.** Deliver it to its main address to earn the full amount printed on the map. If the package has a recovery address, you can deliver it there for the smaller printed amount and free the slot immediately. That completes the job. A package still waiting or aboard at the end earns zero.

The generator chooses each package’s full value when it builds the city. These are the whole-point values used in the tested map designs. The starter is already in the van. Larger maps can add jobs at the station and in a second district.

| Package | Possible full payments |
| --- | --- |
| Starter | 55, 70, 85 or 100 |
| Local pickup at the market | 60, 75, 90, 105, 135, 160, 190 or 215 |
| Each cross-town package | 65, 80, 95, 110 or 125 |
| Extra station pickup | 55, 75, 95 or 115 |
| Extra district pickup | 45, 65 or 85 |

For a package with a recovery address, the generator picks 25–55% of its full value and rounds the payment to the nearest whole point, rounding halves up. A 95-point job at 35% pays **33** at its recovery stop. Both amounts are visible before pickup. A local contract can be worth more than two cross-town jobs, so the longest trip need not be the most valuable.

**Your shift score is the sum of the payments for completed deliveries.** Two packages unloaded together earn exactly their two listed payments. Grouping saves a tick. Distance, unused ticks and how quickly you tap contribute zero points. Time matters because it determines which deliveries you can still make.

## The package at the market

On the tutorial map, every full delivery pays 100. You leave Depot carrying A for Exchange. At Market, B is waiting for Library. Exchange has two more packages, C and D, for Harbor. If you miss the green from Bridge to Harbor, Shelter accepts either package for 40.

| Your route | Last delivery | Shift score |
| --- | --- | ---: |
| Pick up B at Market, unload A at Exchange, then deliver B to Library. | Tick 30 | 100 + 100 = **200** |
| Pass B at Market. At Exchange, unload A and load C and D. Reach Bridge at tick 25, cross to Harbor and unload both together. | Tick 39 | 100 + 100 + 100 = **300** |
| Take the same two packages to Bridge, then choose the shorter road to Shelter. Both parcels pay their alternate price there and the shift closes. | Tick 37 | 100 + 40 + 40 = **180** |

The Shelter route finishes two ticks earlier. Harbor earns 120 more points because both parcels reach their main address.

## Where the next city comes from

1. **Set the day’s difficulty.** Monday, Wednesday and Saturday are introductory. Tuesday, Friday and Sunday are regular. Thursday is the challenge. The daily shows its difficulty before you start. The official server uses the UTC date and its private seed to build that day's puzzle. Everyone who starts it gets the same roads, packages, payments and green windows.
2. **Build a street layout around a choice.** In one layout, the exchange forks toward either the local address or the bridge. In another, the street past the local address rejoins the exchange, giving you a chance to earn locally and still catch the green. In a third, a road leads from the recovery stop to the local address. A van carrying one cross-town package and one local package can use both stops on the same trip.
3. **Vary the connections, jobs and crossing.** The generator can connect two branches of a fork with a one-way street. That can let a courier deliver on one branch and cross to the other. It can also add or remove a shortcut past an intermediate stop. It varies travel costs, payments and the times when a crossing is green. Some schedules offer a second green later in the shift. One extra pickup can cost the last usable departure.
4. **Play the candidate before selecting it.** The game checks that each package can reach its full address on at least one legal route. Different jobs may require different routes. It finds the highest achievable score, checks that another choice can still earn a worthwhile result, and looks for a reachable partial delivery. The light must change what a player can earn from at least one reachable position. A candidate that cannot demonstrate these things is skipped.
5. **Check recent days and prepare a reserve.** The generator checks the last 30 days for identical puzzles and the last seven for repeated decisions, including which packages travel together, when waiting helps and which fork changes the result. It selects a map that passes those checks. If the ordinary search comes up short, it can build a reserve from a route already known to play at that difficulty and verify the new version. Once the day opens, its city is fixed.

### What makes a day easier or harder?

A typical daily uses **8–11 stops, 8–15 one-way roads, 4–5 packages including the starter, one signaled crossing and 42, 48 or 54 ticks**. Introductory layouts use 7–8 stops and 3–4 packages. Denser layouts tested for harder puzzles reach 11–14 stops and 5–6 packages. A compact map can still pose a difficult decision.

To judge a candidate, the generator compares a simple courier who loads available cargo and heads for the nearest delivery with the best score achievable on that map. On an introductory day that courier should earn at least 85% of the maximum. The regular range is 60% to under 85%, and the challenge range is 40% to under 60%. These percentages help select maps. Players earn the whole points printed on their jobs.

Designers can change the price of the local job, reconnect its street or move the last green departure to tune that decision. On one eight-stop map, going straight from the market to the exchange caps the score at 180. Visiting the library first earns 60, then the starter pays 70 at the exchange and two recovery drops pay 43 and 50 at the shelter. That makes **223**, the best score on the map. Across 384 simulated maps, taking the market package paid more on 212, passing it paid more on 169, and three tied when both routes were played as well as possible.

## One official attempt

Opening the Reddit post gives you a separate tutorial and a choice to start. Starting your ranked shift reveals the full daily map and uses that account’s one official attempt for the UTC day. If you close the post while the shift is open, you can return to your last confirmed action. You cannot rewind a move. Once you finish, every further run on that map is practice.

At the finish you can see which deliveries earned your points. The game replays your confirmed moves against the official map to calculate your ranked score. A first run of 200 followed by a practice run of 300 leaves **200** in the standings. Practice lets you test exactly where those other 100 points were within reach.

The daily closes at midnight UTC. A finish received before that cutoff counts once its route is verified. An unfinished shift expires without a ranked result. Equal official scores share a place, including when one player finished in fewer ticks. Two players on 300 and one on 200 place first, first and third. The archive keeps the original map and its final standings so you can return to an old puzzle and compare routes.

## A winner’s remix

After the standings are final, every player in first, second or third place can publish one remix of the archived city. Everyone tied at one of those places gets the same opportunity. For example, four players tied for first can each make a remix. Edits tested in the simulator include moving a green window one or two ticks earlier or later, changing a road’s travel time by one tick, or swapping the pickup sites of two packages that start outside the van.

Before offering the reward, the game checks that the map admits at least one worthwhile edit. The author chooses their change and demonstrates a route. The modified city must still support its deliveries and offer a reason to rethink the original route. In one tested remix, moving the green two ticks earlier displaced a 320-point run. The new best route earned 291 and called at the shelter and the library. Players can try the remix as a separate bonus puzzle. Its scores stay out of the official daily standings.
