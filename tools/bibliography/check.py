"""Check the links between both maps, their rankings, the search index and the checked connections."""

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
with gzip.open(ROOT.parent / "tools/bibliography/features.json.gz", "rt", encoding="utf-8") as source:
    features = json.load(source)["papers"]
frequency = Counter(work for key in papers for work in set(features.get(key, {}).get("refs", [])))
def check_map(filename, records):
    ids = [r["id"] for r in records]
    position = {key: i for i, key in enumerate(ids)}
    svg = ElementTree.parse(ROOT / filename)
    points = [p.get("data-key") for p in svg.iter() if p.get("data-key")]
    assert Counter(points) == Counter(ids) and len(position) == len(ids)
    svg_ids = {e.get("id") for e in svg.iter() if e.get("id")}
    for el in svg.iter():
        if clip := el.get("clip-path"):
            assert clip.removeprefix("url(#").removesuffix(")") in svg_ids
    for i, record in enumerate(records):
        ranks = record["wordRanks"]
        assert len(ranks) == len(ids) and ranks[i] == 0
        assert all(1 <= rank < len(ids) for j, rank in enumerate(ranks) if j != i)
        matches = record["neighbors"]["words"]
        assert len({m["id"] for m in matches}) == len(matches)
        assert all(m["terms"] for m in matches)
        listed = [ranks[position[m["id"]]] for m in matches]
        assert listed == sorted(rank for rank in ranks if rank)[:len(listed)]
    return svg_ids


abstract_ids = check_map("map.svg", catalog["papers"])
full_records = read("full-text-neighbors.json")
full_ids = check_map("full-text-map.svg", full_records)
assert abstract_ids.isdisjoint(full_ids)
for key, paper in papers.items():
    assert paper["publication"]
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
assert set(index["sources"]) == set(manifest) == {r["id"] for r in full_records}
assert set(manifest) <= papers.keys()
for term, key, label, fragment in [
    ("fragmented", "lee2014", "p. 169 (publisher)", ""),
    ("objects", "lee2015", "p. 257 (publisher)", ""),
    ("genotypes", "debodt2025", "p. 12", "#page=12"),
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
