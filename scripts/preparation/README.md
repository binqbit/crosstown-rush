# Preparing daily maps

The Reddit build generates ranked maps automatically. On first use, the official installation creates a private seed in Redis. The midnight UTC job or the first request of the day opens a verified map and saves it for everyone. The same map stays in the archive. Local play uses SQLite and starts with a reproducible sample from November 23 through December 25, 2026 UTC, then generates new dates.

## Optionally prepare launch dates in advance

From the repository root, use Python 3.11 or newer on Linux or macOS. The preparation tools use the standard library. Supply the intended first UTC day when starting an empty calendar.

```sh
python3 scripts/prepare-calendar.py --private --start 2026-11-23 --days 33
python3 scripts/prepare-calendar.py --private --check
CROSSTOWN_VERIFY_CATALOG=.local/ranked/season.json node --test tests/calendar.test.js
```

The first command creates an owner-readable 32-byte random key at `.local/ranked/seed.key` and a server-only catalog at `.local/ranked/season.json`. The catalog includes a fingerprint of the key and a route certificate for each map. Back up both files privately to reproduce these prepared dates. The runtime generator uses a separate seed stored with the installation.

Run `npm run build:reddit` to include the private calendar. Set `CROSSTOWN_RANKED_CATALOG` if you keep it elsewhere. With the default calendar absent, the installation generates maps starting on its first day. With a calendar present, generation takes over after the last prepared date. To extend an offline catalog deliberately, run `python3 scripts/prepare-calendar.py --private --days 30` and verify it again. The compiler skips previously prepared dates and writes a complete batch atomically. Cities that players have already opened stay fixed in storage.

## Reproduce the public sample

```sh
python3 scripts/prepare-calendar.py --start 2026-11-23 --days 33 --output /tmp/crosstown-sample.json
cmp src/content/season.json /tmp/crosstown-sample.json
python3 scripts/prepare-calendar.py --check
python3 tests/test_preparation.py
node --test tests/calendar.test.js tests/rules.test.js
```

Choose an empty output path for a full regeneration. Changing `--workers` controls preparation speed. Selection always respects candidate index order.

## What the offline compiler checks

The compiler assembles a street layout and certifies it against the action rules, cargo capacity, posted green departures and shift limit. It computes the maximum score, checks each primary address, finds a profitable alternative and a path to partial delivery, and compares simple courier strategies with optimal play. It also checks alternate actions on an optimal route for zero-score traps. Cases whose exact search exhausts its budget are excluded.

The current weekly rotation uses introductory maps on Monday, Wednesday and Saturday, regular maps on Tuesday, Friday and Sunday, and a challenge on Thursday. The compiler tests up to 128 dated candidates in order for each of the primary and reserve slots. If that stream is exhausted, it searches an independently seeded stock of up to 1,024 candidates of the same difficulty. This stock is fixed for the calendar month and the slot. Both maps for a day are screened against both maps from earlier dates, with 30 days for mechanical duplicates and seven for repeated play patterns. An exhausted slot is recorded as unavailable. A qualified reserve can cover its date. If both slots are empty, the game skips that day and preparation continues with the next. An interrupted or invalid write leaves the earlier catalog intact.

Each selected map must admit at least one certified remix. The compiler enumerates the allowed changes to a road duration, green window or pair of pickup sites. It keeps each distinct change that passes the playability checks and displaces the demonstrated best route even after adjusting its waits. The game server receives only those choices. The player who proposes a remix demonstrates a route themselves. The JavaScript calendar test separately explores all reachable states on every selected primary, reserve and bonus map and compares their best scores with the Python certificates.
