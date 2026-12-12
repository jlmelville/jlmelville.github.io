"""Pandoc 3.1 can represent quoted annotation text as nested inline nodes."""

import unittest

from pandoc_text import inline_text


class AnnotationTest(unittest.TestCase):
    def test_quoted_formatting_and_links(self):
        link = {"t": "Link", "c": [["", [], []], [{"t": "Str", "c": "source"}], ["#paper", ""]]}
        inner = {"t": "Quoted", "c": [{"t": "SingleQuote"}, [link]]}
        outer = {
            "t": "Quoted",
            "c": [
                {"t": "DoubleQuote"},
                [{"t": "Emph", "c": [{"t": "Str", "c": "Read"}]}, {"t": "Space"}, inner],
            ],
        }
        links = []
        self.assertEqual(inline_text([outer], links), "“Read ‘source’”")
        self.assertEqual(
            links,
            [
                {
                    "label": "source",
                    "url": "https://jlmelville.github.io/sneer/references.html#paper",
                }
            ],
        )
