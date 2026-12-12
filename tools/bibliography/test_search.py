"""The browser query and index builder must agree on spellings."""

import json
import unittest
from pathlib import Path

from search_index import terms


class SearchTest(unittest.TestCase):
    def test_spellings(self):
        fixtures = Path(__file__).resolve().parents[2] / "tests/spellings.json"
        for text, expected in json.loads(fixtures.read_text(encoding="utf-8")):
            with self.subTest(text=text):
                self.assertEqual(list(terms(text)), expected)
