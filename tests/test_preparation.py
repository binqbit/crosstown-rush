"""Exercise calendar exhaustion and publication without generating a second season."""
from datetime import date
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location('calendar_compiler', ROOT / 'scripts/prepare-calendar.py')
compiler = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(compiler)


class PreparationTests(unittest.TestCase):
    def test_exhaustion_does_not_block_later_dates(self):
        sample = json.loads(compiler.CATALOG.read_text())['days']
        first = min(sample)
        good = sample[first]
        history = {'2000-01-01': dict(primary=None, reserve=None)}
        with patch.object(compiler, 'choose', side_effect=[None, good['reserve']]):
            fallback = compiler.prepare(history, date(2000, 1, 2), pool=None, key=None)
        self.assertIsNone(fallback['primary'])
        self.assertEqual(fallback['reserve']['id'], good['reserve']['id'])
        history['2000-01-02'] = fallback
        choices = list(compiler.recent_choices(history, date(2000, 1, 3), 30))
        self.assertEqual(choices, [good['reserve']])
        with patch.object(compiler, 'DATE_LIMIT', 0), patch.object(compiler, 'STOCK_LIMIT', 0):
            self.assertEqual(compiler.prepare(history, date(2000, 1, 3), None, None),
                             dict(primary=None, reserve=None))

    def test_key_reuse_and_atomic_append(self):
        with tempfile.TemporaryDirectory() as folder:
            keyfile = Path(folder) / 'key'
            key = compiler.private_key(keyfile, existing=False)
            self.assertEqual(compiler.private_key(keyfile, existing=True), key)
            self.assertEqual(keyfile.stat().st_mode & 0o777, 0o600)
            self.assertNotEqual(compiler.seed_for('2026-11-24', 'primary', 0, key),
                                compiler.seed_for('2026-11-24', 'primary', 0, None))
            artifact = Path(folder) / 'season.json'
            catalog = dict(version=1, days={}, provenance=dict(kind='private-ranked-v1', keyId='sample'))
            compiler.save_catalog(artifact, catalog, original=None)
            before = artifact.read_bytes()
            self.assertEqual(artifact.stat().st_mode & 0o777, 0o600)
            with self.assertRaisesRegex(ValueError, 'catalog changed'):
                compiler.save_catalog(artifact, catalog, original=None)
            self.assertEqual(artifact.read_bytes(), before)


if __name__ == '__main__':
    unittest.main()
