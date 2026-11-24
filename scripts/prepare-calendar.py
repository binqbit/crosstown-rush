#!/usr/bin/env python3
"""Append deterministic, fully certified UTC dates to the server's map catalog.

Examples:
  python3 scripts/prepare-calendar.py --start 2026-11-23 --days 33
  python3 scripts/prepare-calendar.py --days 30
  python3 scripts/prepare-calendar.py --check
"""
import argparse
from concurrent.futures import ProcessPoolExecutor
from datetime import date, timedelta
from hashlib import sha256
import hmac
import fcntl
import json
import os
from pathlib import Path
import sys
import tempfile

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent / 'preparation'))
from engine import Engine
from generation import mechanical_bytes
from metrics import measure
from qualification import behavior, daily_board, edits, exclusion, inspect_edit


CATALOG = Path(__file__).resolve().parents[1] / 'src/content/season.json'
PRIVATE_ROOT = CATALOG.parents[2] / '.local/ranked'
CHANNELS = ('primary', 'reserve')
VERSION = 1
BUDGET = 200_000
DATE_LIMIT = 128
STOCK_LIMIT = 1024
CYCLE = ('entry', 'regular', 'entry', 'challenge', 'regular', 'entry', 'regular')
BANDS = {'entry': ('core',), 'regular': ('core', 'standard', 'standard', 'standard'),
         'challenge': ('core', 'standard', 'dense', 'dense')}


def encode(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=False, allow_nan=False).encode()


def digest(value):
    return sha256(encode(value)).hexdigest()


def seed_for(day, channel, index, key):
    fields = ['crosstown-calendar', VERSION, day, channel, index]
    if key is None:
        return int(digest(fields)[:16], 16)
    return int.from_bytes(hmac.digest(key, encode(fields), 'sha256')[:16], 'big')


def evaluate(args):
    day, channel, index, difficulty, key = args
    # Supplemental stock is independent of the specific date. Its composition
    # is frozen per calendar month, role, and tier before dates are allocated.
    scope = f'{day[:7]}/{difficulty}' if channel.endswith('-stock') else day
    seed = seed_for(scope, channel, index, key)
    band = BANDS[difficulty][seed % len(BANDS[difficulty])]
    board = daily_board(seed, band)
    row = measure(board, seed, BUDGET)
    if exclusion(row, difficulty):
        return None
    return board, row


def edit_label(edit):
    if edit['kind'] == 'origins':
        return 'Swap the pickup stops for packages ' + ' and '.join(edit['parcels'])
    road = ' → '.join(edit['road'])
    old, new = edit['before'], edit['after']
    if edit['kind'] == 'road':
        return f'{road}: change the drive from {old} to {new} ticks'
    return f'{road}: change green departures {old[0]}–{old[1]-1} to {new[0]}–{new[1]-1}'


def package(board, row, difficulty, channel, index):
    parent_code = mechanical_bytes(board)
    parent_route = row['witnesses']['optimal']
    seen, choices = set(), []
    # Keep every distinct passing edit. The author can choose and play any of them.
    for change in edits(board):
        reason, result = inspect_edit(board, parent_code, parent_route, row['seed'], BUDGET, seen, change)
        if reason != 'accepted':
            continue
        child, edit, measured, _ = result
        choices.append(dict(id=digest([VERSION, child]), label=edit_label(edit), edit=edit,
                            optimum=measured['optimum'], route=measured['witnesses']['optimal']))
    if not choices:
        return None
    return dict(id=digest([VERSION, board]), board=board, difficulty=difficulty,
                key=row['key'], profile=behavior(row), optimum=row['optimum'], route=parent_route,
                source=[channel,index], edits=choices)


def choose(pool, day, channel, difficulty, used, recent, key):
    streams = [(channel, DATE_LIMIT), (channel + '-stock', STOCK_LIMIT)]
    for stream, limit in streams:
        for offset in range(0, limit, 8):
            jobs = [(day, stream, i, difficulty, key) for i in range(offset, min(offset + 8, limit))]
            for index, candidate in enumerate(pool.map(evaluate, jobs), offset):
                if candidate is None:
                    continue
                board, row = candidate
                if row['key'] in used or tuple(behavior(row)) in recent:
                    continue
                entry = package(board, row, difficulty, stream, index)
                if entry is not None:
                    return entry
    return None


def recent_choices(days, day, window):
    for offset in range(1, window + 1):
        pair = days.get((day - timedelta(days=offset)).isoformat(), {})
        yield from (entry for entry in pair.values() if entry is not None)


def prepare(days, day, pool, key):
    used = {m['key'] for m in recent_choices(days, day, 30)}
    recent = {tuple(m['profile']) for m in recent_choices(days, day, 7)}
    tier = CYCLE[day.weekday()]
    pair = {}
    for channel in CHANNELS:
        selected = choose(pool, day.isoformat(), channel, tier, used, recent, key)
        if selected is not None:
            used.add(selected['key'])
        pair[channel] = selected
    return pair


def validate_catalog(catalog):
    if catalog.get('version') != VERSION or not isinstance(catalog.get('days'), dict):
        raise ValueError('unsupported catalog version')
    days = catalog['days']
    sequence = sorted(date.fromisoformat(key) for key in days)
    if any((b - a).days != 1 for a, b in zip(sequence, sequence[1:])):
        raise ValueError('catalog contains a gap')
    for day in sequence:
        pair = days[day.isoformat()]
        if set(pair) != set(CHANNELS):
            raise ValueError(f'{day}: expected primary and reserve')
        used = {m['key'] for m in recent_choices(days, day, 30)}
        recent = {tuple(m['profile']) for m in recent_choices(days, day, 7)}
        for channel in CHANNELS:
            entry = pair[channel]
            if entry is None:
                continue
            board = entry['board']
            key = sha256(mechanical_bytes(board)).hexdigest()
            if key != entry['key'] or entry['id'] != digest([VERSION,board]):
                raise ValueError(f'{day}: map identity mismatch')
            if key in used or tuple(entry['profile']) in recent:
                raise ValueError(f'{day}: recurring map or route profile')
            used.add(key)
            if entry['difficulty'] != CYCLE[day.weekday()] or not entry['edits']:
                raise ValueError(f'{day}: incorrect difficulty or missing reward')
            g = Engine(board)
            state = g.initial
            for action in entry['route']:
                state = g.step(state, action)
            if not state.terminal or g.score(state) != entry['optimum']:
                raise ValueError(f'{day}: invalid route certificate')


def save_catalog(path, catalog, original):
    payload = json.dumps(catalog, ensure_ascii=False, sort_keys=True, separators=(',', ':')) + '\n'
    path.parent.mkdir(parents=True, exist_ok=True)
    # The directory inode survives replacement of its catalog. POSIX releases
    # the lock even if a preparer exits during publication.
    directory = os.open(path.parent, os.O_RDONLY)
    try:
        fcntl.flock(directory, fcntl.LOCK_EX)
        current = path.read_bytes() if path.exists() else None
        if current != original:
            raise ValueError('catalog changed during preparation; retry against the new history')
        with tempfile.NamedTemporaryFile('w', dir=path.parent, delete=False, encoding='utf-8') as file:
            temp = Path(file.name)
            try:
                file.write(payload)
                file.flush()
                os.fsync(file.fileno())
                temp.chmod(0o600 if catalog.get('provenance') else 0o644)
                temp.replace(path)
                os.fsync(directory)
            finally:
                temp.unlink(missing_ok=True)
    finally:
        os.close(directory)


def verify_entry(job):
    day, entry, key = job
    stream, index = entry['source']
    tier = entry['difficulty']
    evaluated = evaluate((day, stream, index, tier, key))
    if not evaluated or encode(package(*evaluated, tier, stream, index)) != encode(entry):
        raise ValueError(f'{day}: certificate does not reproduce')


def private_key(path, existing):
    if not path.exists() and existing:
        raise ValueError(f'missing preparation key at {path}; restore it before extending or verifying the private catalog')
    parent = path.parent
    parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    if not path.exists():
        # Install a fully written owner-readable key with a create-only link.
        # Two preparations cannot create different keys under the same name.
        with tempfile.NamedTemporaryFile(dir=parent, delete=False) as temp:
            name = Path(temp.name)
            try:
                temp.write(os.urandom(32))
                temp.flush()
                os.fsync(temp.fileno())
                try:
                    os.link(name, path)
                except FileExistsError:
                    pass
            finally:
                name.unlink(missing_ok=True)
    if not path.is_file() or path.stat().st_mode & 0o077:
        raise ValueError('the private map preparation key must be readable only by its owner')
    key = path.read_bytes()
    if len(key) != 32:
        raise ValueError('invalid private map preparation key')
    return key


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--start', type=date.fromisoformat, help='first UTC day; defaults to the next unprepared date')
    parser.add_argument('--days', type=int, default=30)
    parser.add_argument('--workers', type=int, default=min(os.cpu_count() or 1, 8))
    parser.add_argument('--output', type=Path, help='catalog path; defaults to tracked sample or .local/ranked/season.json')
    parser.add_argument('--private', action='store_true', help='use a private, unpublished selection of puzzles')
    parser.add_argument('--key-file', type=Path, help='32-byte private preparation key; defaults to .local/ranked/seed.key')
    parser.add_argument('--check', action='store_true', help='recompute every stored map and certified edit from its seed')
    args = parser.parse_args()
    if args.days < 1 or args.workers < 1:
        parser.error('days and workers must be positive')
    args.output = args.output or (PRIVATE_ROOT / 'season.json' if args.private else CATALOG)
    if args.private and args.output.resolve() == CATALOG.resolve():
        parser.error('choose a private catalog path outside the tracked sample')
    if args.key_file and not args.private:
        parser.error('--key-file requires --private')
    original = args.output.read_bytes() if args.output.is_file() else None
    if args.check and original is None:
        parser.error('no prepared maps to verify')
    if original is None and args.start is None:
        parser.error('supply --start for an empty catalog')
    catalog = json.loads(original) if original is not None else dict(version=VERSION, days={})
    key = None
    if bool(catalog.get('provenance')) != args.private and original is not None:
        parser.error('private and sample catalogs must be prepared separately')
    if args.private:
        key = private_key(args.key_file or PRIVATE_ROOT / 'seed.key', existing=original is not None)
        provenance = dict(kind='private-ranked-v1', keyId=sha256(key).hexdigest())
        if original is not None and catalog.get('provenance') != provenance:
            parser.error('private catalog does not match the preparation key')
        catalog['provenance'] = provenance
    days = catalog['days']
    validate_catalog(catalog)
    if args.check:
        if not days:
            parser.error('no prepared maps to verify')
        jobs = ((day, entry, key) for day, pair in sorted(days.items()) for entry in pair.values() if entry is not None)
        with ProcessPoolExecutor(max_workers=args.workers) as pool:
            for _ in pool.map(verify_entry, jobs):
                pass
            for day, pair in days.items():
                if any(entry is None for entry in pair.values()):
                    rebuilt = prepare(days, date.fromisoformat(day), pool, key)
                    if encode(rebuilt) != encode(pair):
                        raise ValueError(f'{day}: unavailable slot does not reproduce')
        complete = sum(all(pair.values()) for pair in days.values())
        print(f'Verified {len(days)} dates, {complete} full pairs and every certified edit.')
        return
    first_gap = date.fromisoformat(max(days)) + timedelta(days=1) if days else None
    start = args.start or first_gap
    if start is None:
        parser.error('supply --start for an empty catalog')
    if first_gap and (start > first_gap or start < date.fromisoformat(min(days))):
        parser.error('extend contiguously from the existing catalog')
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        for n in range(args.days):
            day = start + timedelta(days=n)
            if day.isoformat() in days:
                continue
            days[day.isoformat()] = pair = prepare(days, day, pool, key)
            for channel, selected in pair.items():
                message = f'{len(selected["edits"])} edits ({selected["source"]})' if selected else 'UNAVAILABLE'
                print(day, channel, message, flush=True)
    validate_catalog(catalog)
    if original is None or catalog != json.loads(original):
        save_catalog(args.output, catalog, original)


if __name__ == '__main__':
    main()
