"""Offline candidate grammar v1. Bands control element counts, not player difficulty.

All generated roads are directed. Districts compose at the market, exchange and
bridge. Some candidates intentionally favor an early delivery over crossing town.
This is a mechanical candidate source, not a calendar or a playability certificate.
"""
from collections import defaultdict
from hashlib import sha256
from heapq import heappop, heappush
from itertools import permutations, product
import json
from math import factorial, prod
from random import Random


BANDS = ('core', 'standard', 'dense')
MOTIFS = ('terminal-fork', 'market-feeder', 'recovery-connector')
START, MARKET, HUB = 'Depot', 'Market', 'Exchange'
GATE, LOCAL, FAR, RESCUE = 'Bridge', 'Library', 'Harbor', 'Shelter'


def generate(seed: int, band: str) -> dict:
    """Build a deterministic candidate in the specified element band."""
    if band not in BANDS:
        raise ValueError(f'Unknown candidate band {band!r}')
    rng = Random(f'courier-grammar-v1/{band}/{seed}')
    level = BANDS.index(band)
    horizon = rng.choice(((42, 48), (42, 48, 54), (48, 54, 60))[level])
    motif = rng.choice(MOTIFS)
    nodes = [START, MARKET, HUB, GATE, LOCAL, FAR, RESCUE]
    roads = {}

    def ticks(low, high):
        return (rng.randint(low, high) * horizon + 21) // 42

    def road(src, dst, cost):
        roads[src, dst] = {'src': src, 'dst': dst, 'cost': cost, 'windows': []}

    def signal(src, dst, windows):
        roads[src, dst]['windows'] = windows

    first, middle, bridge = ticks(4, 6), ticks(6, 9), ticks(6, 8)
    road(START, MARKET, first)
    road(MARKET, HUB, middle)
    road(HUB, GATE, bridge)
    road(GATE, FAR, ticks(9, 12))
    road(GATE, RESCUE, ticks(6, 9))
    if motif == 'market-feeder':
        # B can be delivered before A, at a cost to the bridge window.
        road(MARKET, LOCAL, ticks(5, 8))
        road(LOCAL, HUB, ticks(6, 9))
    else:
        road(HUB, LOCAL, ticks(8, 12))
        if motif == 'recovery-connector':
            # A van carrying both local and cross-town cargo can salvage then deliver.
            road(RESCUE, LOCAL, ticks(3, 5))

    fastest_hub = first + middle
    if level >= 1:
        # Express approach saves ticks at the cost of bypassing the market.
        nodes.append('Station')
        express = first + middle - rng.randint(1, 3)
        first_leg = max(2, express // 2)
        road(START, 'Station', first_leg)
        road('Station', HUB, express - first_leg)
        fastest_hub = express

    if level >= 2:
        # A second district can take traffic after either side of the hub.
        # Its two primary delivery sites make a different order feasible.
        nodes.extend(['Foundry', 'Park', 'Square'])
        road(HUB, 'Foundry', ticks(4, 6))
        road('Foundry', 'Park', ticks(4, 7))
        road('Park', RESCUE, ticks(3, 5))
        road(GATE, 'Square', ticks(3, 5))
        road('Square', 'Park', ticks(2, 4))
        road('Park', FAR, ticks(6, 10))

    # Subdivide roads without changing their total travel cost. At every new
    # stop add a usable connection to another district, not a decorative vertex.
    split_ports = [(GATE, RESCUE, LOCAL), (HUB, GATE, RESCUE),
                   (MARKET, HUB, GATE)]
    rng.shuffle(split_ports)
    market_shortcut = None
    extra = rng.randint(0, (1, 3, 3)[level])
    for i, (src, dst, neighbor) in enumerate(split_ports[:extra]):
        via = ('Arcade', 'Quay', 'Gardens')[i]
        nodes.append(via)
        original = roads.pop((src, dst))['cost']
        left = rng.randint(1, original - 1)
        road(src, via, left)
        road(via, dst, original - left)
        road(via, neighbor, ticks(5, 10))
        if (src, dst) == (MARKET, HUB):
            market_shortcut = roads[via, neighbor]

    count = rng.choice(((3, 4, 4, 4), (4, 5, 5), (5, 6, 6))[level])
    early_long = count == 3 or rng.randrange(5) == 0
    long_origin = MARKET if early_long else HUB
    # If picking up at Market is required, use the market route as the reference.
    reference_hub = first + middle if early_long else fastest_hub
    bridge_tick = reference_hub + 1 + (1 if count == 3 else 2) + bridge
    close = bridge_tick + rng.choice((0, 1, 1, 2, 3, 4))
    green = [[rng.choice((0, max(0, bridge_tick - rng.randint(3, 7)))), close]]
    if rng.randrange(4) == 0:
        later = close + ticks(4, 8)
        green.append([later, min(horizon + 1, later + ticks(2, 5))])
    signal(GATE, FAR, green)

    if level and (level == 2 or rng.randrange(2)):
        # A second light regulates the faster approach, sometimes making the
        # all-green market approach more attractive after a loading action.
        station_t = roads[START, 'Station']['cost']
        signal('Station', HUB, [[max(0, station_t - 2), station_t + rng.randint(1, 4)],
                                [station_t + 7, horizon]])
    if level == 2 and rng.randrange(2):
        park_t = fastest_hub + roads[HUB, 'Foundry']['cost'] + roads['Foundry', 'Park']['cost']
        signal('Park', FAR, [[park_t + rng.randint(0, 3), horizon - ticks(4, 6)]])

    def parcel(id_, origin, drop, value, recovery=None):
        partial = (value * rng.randint(25, 55) + 50) // 100 if recovery else 0
        return dict(id=id_, origin=origin, drop=drop, value=value,
                    recovery=recovery, partial=partial)

    # In some cities the local contract pays above two ordinary long deliveries.
    local_value = rng.choice((60, 75, 90, 105, 135, 160, 190, 215))
    parcels = [parcel('A', START, HUB, rng.choice((55, 70, 85, 100))),
               parcel('B', MARKET, LOCAL, local_value),
               parcel('C', long_origin, FAR, rng.choice((65, 80, 95, 110, 125)), RESCUE)]
    if count >= 4:
        split_drops = rng.randrange(5) == 0
        parcels.append(parcel('D', HUB, RESCUE if split_drops else FAR,
                              rng.choice((65, 80, 95, 110, 125)), FAR if split_drops else RESCUE))
    if count >= 5:
        late_options = ('Foundry', 'Park') if level == 2 else (LOCAL, GATE, RESCUE)
        late_drop = rng.choice(late_options)
        if late_drop == LOCAL and motif == 'market-feeder':
            # The express line joins downstream of the library in this motif.
            late_drop = GATE
        parcels.append(parcel('E', 'Station', late_drop, rng.choice((55, 75, 95, 115))))
    if count == 6:
        origin = rng.choice(('Foundry', 'Square'))
        parcels.append(parcel('F', origin, rng.choice(('Park', FAR)), rng.choice((45, 65, 85)), RESCUE))

    board = dict(nodes=nodes, edges=list(roads.values()), parcels=parcels,
                 start=START, H=horizon, motif=motif, band=band)
    if market_shortcut is not None and not can_score_after(board, market_shortcut):
        # With no cargo or later pickup useful across the bridge, the market
        # shortcut serves the library where its local parcel actually goes.
        market_shortcut['dst'] = LOCAL
    return board


def can_score_after(board, road):
    """Can a run traverse this road and earn additional points afterwards?

    Test one parcel at a time. The starter leaves room for any other parcel, so
    a positive future drop always has a single-parcel witness. Other paid actions
    can be replaced with waits. Earliest arrival dominates in each state because
    waiting is legal. This proves opportunity, not that the road is optimal.
    """
    outgoing = defaultdict(list)
    for edge in board['edges']:
        outgoing[edge['src']].append(edge)
    target = road['src'], road['dst']
    horizon = board['H']
    for i, parcel in enumerate(board['parcels']):
        start = (board['start'], i == 0, False)
        queue = [(0, start)]
        earliest = {start: 0}
        while queue:
            t, state = heappop(queue)
            if earliest[state] != t:
                continue
            node, carrying, used = state
            if carrying and used and node in (parcel['drop'], parcel['recovery']):
                return True  # All queued arrivals leave a tick for the drop.
            choices = []
            if not carrying and node == parcel['origin']:
                choices.append((t + 1, (node, True, used)))
            for edge in outgoing[node]:
                depart = t
                if edge['windows']:
                    depart = min((max(t, a) for a, b in edge['windows'] if t < b), default=horizon)
                dst = edge['dst']
                choices.append((depart + edge['cost'], (dst, carrying, used or (node, dst) == target)))
            for end, after in choices:
                if end < earliest.get(after, horizon):
                    earliest[after] = end
                    heappush(queue, (end, after))
    return False


class CanonicalizationUnknown(ValueError):
    """An exact key could not be computed within the deterministic budget."""


def _palette(signatures):
    ordered = {value: i for i, value in enumerate(sorted(set(signatures.values())))}
    return {n: ordered[value] for n, value in signatures.items()}


def mechanical_bytes(board, permutation_limit=20000):
    """Exact canonical form for the v1 map schema; ignores IDs and display fields.

    Node partitions refine under directed labeled roads and parcel endpoint
    roles. Exhaustively minimize over each unresolved cell, never using the
    caller's ID order to break a tie. Unknown is raised before excessive search.
    Only parcel zero is distinguished by list position (the starter). Arrays
    of roads, intervals and other parcels can be reordered without effect.
    """
    nodes = list(board['nodes'])
    edge_rows = [(e['src'], e['dst'], e['cost'], tuple(sorted(map(tuple, e['windows']))))
                 for e in board['edges']]
    parcel_rows = [(i == 0, p['origin'], p['drop'], p['recovery'], p['value'], p['partial'])
                   for i, p in enumerate(board['parcels'])]
    ports = defaultdict(list)
    for src, dst, cost, windows in edge_rows:
        ports[src].append((0, dst, cost, windows))
        ports[dst].append((1, src, cost, windows))
    incidences = defaultdict(list)
    for starter, origin, drop, recovery, value, partial in parcel_rows:
        for role, node in enumerate((origin, drop, recovery)):
            if node is not None:
                incidences[node].append((role, starter, value, partial, origin, drop, recovery))
    colors = {n: int(n == board['start']) for n in nodes}
    while True:
        signatures = {}
        for n in nodes:
            roads = tuple(sorted((kind, colors[v], cost, w) for kind, v, cost, w in ports[n]))
            cargo = tuple(sorted((role, starter, v, p, colors[a], colors[b],
                                  -1 if c is None else colors[c])
                                 for role, starter, v, p, a, b, c in incidences[n]))
            signatures[n] = colors[n], roads, cargo
        refined = _palette(signatures)
        same_partition = len(set(refined.values())) == len(set(colors.values()))
        colors = refined
        if same_partition:
            break
    cells = defaultdict(list)
    for node, color in colors.items():
        cells[color].append(node)
    groups = [cells[c] for c in sorted(cells)]
    if prod(factorial(len(group)) for group in groups) > permutation_limit:
        raise CanonicalizationUnknown('UNKNOWN: exact mechanical labeling exceeds permutation budget')
    best = None
    for groups_order in product(*(permutations(group) for group in groups)):
        labels = {n: i for i, n in enumerate(n for group in groups_order for n in group)}
        edge_code = sorted((labels[a], labels[b], cost, w) for a, b, cost, w in edge_rows)
        parcel_code = sorted((starter, labels[a], labels[b], -1 if c is None else labels[c], v, p)
                             for starter, a, b, c, v, p in parcel_rows)
        wire = ('courier-mechanics-v1', len(nodes), board['H'], labels[board['start']], edge_code, parcel_code)
        encoded = json.dumps(wire, separators=(',', ':')).encode('ascii')
        if best is None or encoded < best:
            best = encoded
    return best


def mechanical_key(board):
    """SHA-256 of mechanical_bytes. Retain canonical bytes for exact comparisons."""
    return sha256(mechanical_bytes(board)).hexdigest()
