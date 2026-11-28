"""Check the links between the map, catalog, search index and Damrich–Lee example."""

from collections import Counter
import json
from pathlib import Path
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[2] / "bibliography"


def read(name):
    return json.loads((ROOT / name).read_text())


catalog = read("papers.json")
papers = {p["id"]: p for p in catalog["papers"]}
points = [p.get("data-key") for p in ElementTree.parse(ROOT / "map.svg").iter() if p.get("data-key")]
assert Counter(points) == Counter(papers.keys())
for key, paper in papers.items():
    neighbors = paper["neighbors"]
    assert any(neighbors.values()), key
    for mode, matches in neighbors.items():
        assert len(matches) == len({m["id"] for m in matches})
        for match in matches:
            assert match["id"] in papers and match["id"] != key
            if mode == "references":
                assert len(set(match["shared"])) == match["count"]
            else:
                assert match.get("terms") or match.get("label")

checked = read("connections.json")
assert all(c["a"] in papers and c["b"] in papers and len(c["sources"]) == 2 for c in checked)
case = next(c for c in checked if c["a"] == "damrich2026" and c["b"] == "lee2013")
assert any(s["url"].endswith("#page=12") for s in case["sources"])

index = read("search-index.json")
assert set(index["sources"]) <= papers.keys()
matches = set(index["terms"]["isotonic"][::2]) & set(index["terms"]["regression"][::2])
locations = {(index["units"][i][0], index["units"][i][1]) for i in matches}
for page in (10, 12):
    assert any(key == "lee2013" and url.endswith(f"#page={page}") for key, url in locations)
assert any(key == "damrich2026" for key, _ in locations)
print(f"{len(papers)} papers, {len(index['sources'])} indexed texts, {len(checked)} checked pairs.")
