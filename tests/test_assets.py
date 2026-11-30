"""Check that local page resources and the offline download ship together."""

from html.parser import HTMLParser
from pathlib import Path
import unittest
from urllib.parse import unquote, urlsplit
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]


class ResourceLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.paths = []

    def handle_starttag(self, tag, attrs):
        for name, value in attrs:
            if name not in {"src", "href", "data-src"} or not value:
                continue
            url = urlsplit(value)
            if url.path and not url.scheme and not url.netloc:
                self.paths.append(unquote(url.path))


class SiteAssetsTest(unittest.TestCase):
    def test_local_references(self):
        for page in ["index.html", "bibliography/index.html", "docs/leopold.html"]:
            parser = ResourceLinks()
            source = ROOT / page
            parser.feed(source.read_text(encoding="utf-8"))
            for path in parser.paths:
                with self.subTest(page=page, path=path):
                    self.assertTrue((source.parent / path).exists())

    def test_standalone_download(self):
        with ZipFile(ROOT / "docs/leopold.zip") as archive:
            self.assertEqual(archive.namelist(), ["leopold.html"])
            self.assertEqual(archive.read("leopold.html"), (ROOT / "docs/leopold.html").read_bytes())
