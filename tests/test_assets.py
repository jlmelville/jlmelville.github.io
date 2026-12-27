"""Check that local page resources and the offline download ship together."""

import unittest
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]


class ResourceLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = set()
        self.links = []

    def handle_starttag(self, tag, attrs):
        for name, value in attrs:
            if name == "id":
                self.ids.add(value)
            if name not in {"src", "href", "data-src"} or not value:
                continue
            url = urlsplit(value)
            if not url.scheme and not url.netloc:
                self.links.append(url)


class SiteAssetsTest(unittest.TestCase):
    def test_local_references(self):
        pages = {}
        for page in [
            "index.html",
            "writing/index.html",
            "bibliography/index.html",
            "optimizer-atlas/index.html",
            "docs/leopold.html",
        ]:
            parser = ResourceLinks()
            source = ROOT / page
            parser.feed(source.read_text(encoding="utf-8"))
            pages[source] = parser
        for source, page in pages.items():
            for url in page.links:
                with self.subTest(page=source.name, link=url.geturl()):
                    path = unquote(url.path)
                    base = ROOT if path.startswith("/") else source.parent
                    target = (base / path.lstrip("/")).resolve() if path else source
                    if target.is_dir():
                        target /= "index.html"
                    self.assertTrue(target.is_file(), target)
                    if target == ROOT / "optimizer-atlas/index.html" and "=" in url.fragment:
                        # The Atlas stores the selection in the hash. The browser test
                        # verifies the selected point, criterion and resulting counts.
                        self.assertTrue(parse_qs(url.fragment, strict_parsing=True))
                    elif url.fragment and target.suffix == ".html":
                        self.assertIn(unquote(url.fragment), pages[target].ids)

    def test_standalone_download(self):
        with ZipFile(ROOT / "docs/leopold.zip") as archive:
            self.assertEqual(archive.namelist(), ["leopold.html"])
            self.assertEqual(
                archive.read("leopold.html"), (ROOT / "docs/leopold.html").read_bytes()
            )
