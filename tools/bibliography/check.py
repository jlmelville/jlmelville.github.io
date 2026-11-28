"""Check the links between the map, catalog, search index and Damrich–Lee example."""

from collections import Counter
import gzip
import json
from pathlib import Path
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[2] / "bibliography"


def read(name):
    return json.loads((ROOT / name).read_text())


catalog = read("papers.json")
papers = {p["id"]: p for p in catalog["papers"]}
position = {p["id"]: i for i, p in enumerate(catalog["papers"])}
with gzip.open(ROOT.parent / "tools/bibliography/features.json.gz", "rt", encoding="utf-8") as source:
    features = json.load(source)["papers"]
frequency = Counter(work for key in papers for work in set(features.get(key, {}).get("refs", [])))
points = [p.get("data-key") for p in ElementTree.parse(ROOT / "map.svg").iter() if p.get("data-key")]
assert Counter(points) == Counter(papers.keys())
for key, paper in papers.items():
    ranks = paper["wordRanks"]
    assert paper["publication"] and len(ranks) == len(papers) and ranks[position[key]] == 0
    assert all(1 <= rank < len(papers) for i, rank in enumerate(ranks) if i != position[key])
    listed = [ranks[position[match["id"]]] for match in paper["neighbors"]["words"]]
    assert listed == sorted(rank for rank in ranks if rank)[:len(listed)]
    neighbors = paper["neighbors"]
    assert any(neighbors.values()), key
    for mode, matches in neighbors.items():
        assert len(matches) == len({m["id"] for m in matches})
        for match in matches:
            assert match["id"] in papers and match["id"] != key
            if mode == "references":
                assert len(set(match["shared"])) == match["count"]
                counts = [catalog["referenceFrequency"][work] for work in match["shared"]]
                assert counts == [frequency[work] for work in match["shared"]]
                assert counts == sorted(counts)
            else:
                assert match.get("terms") or match.get("label")

checked = read("connections.json")
assert all(c["a"] in papers and c["b"] in papers and len(c["sources"]) == 2 for c in checked)
case = next(c for c in checked if c["a"] == "damrich2026" and c["b"] == "lee2013")
assert any(s["url"].endswith("#page=12") for s in case["sources"])

index = read("search-index.json")
manifest = json.loads((ROOT.parent / "tools/bibliography/search-sources.json").read_text())
assert set(index["sources"]) == set(manifest) <= papers.keys()
for term, key, label, fragment in [
    ("fragmented", "lee2014", "p. 169 (publisher)", ""),
    ("objects", "lee2015", "p. 257 (publisher)", ""),
    ("frey", "chen2009", "p. 9", "#page=9"),
    ("trustworthiness", "venna2001", "p. 6", "#page=6"),
    ("variances", "narayan2021", "Fig. 2", "#F2"),
    ("usps", "nam2004", "p. 6", "#page=6"),
    ("localr", "melville2022-leopold", "Conclusions", "#conclusions"),
]:
    expected = [key, manifest[key]["url"] + fragment, label]
    assert any(index["units"][i][:3] == expected for i in index["terms"][term][::2]), expected
assert {u[2] for u in index["units"] if u[0] == "strickert2012"} == {
    f"p. {page}" for page in range(68, 73)
}
matches = set(index["terms"]["isotonic"][::2]) & set(index["terms"]["regression"][::2])
locations = {(index["units"][i][0], index["units"][i][1]) for i in matches}
for page in (10, 12):
    assert any(key == "lee2013" and url.endswith(f"#page={page}") for key, url in locations)
assert any(key == "damrich2026" for key, _ in locations)
print(f"{len(papers)} papers, {len(index['sources'])} indexed texts, {len(checked)} checked pairs.")
