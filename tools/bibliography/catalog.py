"""Regenerate the explorer's catalog from sneer's bibliography and frozen word/reference counts.

Requires Pandoc and scikit-learn. Run python3 catalog.py /path/to/sneer.
The optional --map-input writes the same title/abstract word counts used by the text neighbors.
"""

import argparse
from collections import Counter, defaultdict
import gzip
import html
import json
import math
from pathlib import Path
import re
import subprocess
import unicodedata
from urllib.parse import urljoin, urlsplit

import numpy as np
from scipy.stats import rankdata
from sklearn.feature_extraction import DictVectorizer
from sklearn.feature_extraction.text import ENGLISH_STOP_WORDS, TfidfTransformer
from sklearn.metrics.pairwise import cosine_distances

HERE = Path(__file__).resolve().parent
BIBLIOGRAPHY = "https://jlmelville.github.io/sneer/references.html"
# A paragraph following a run of citations sometimes describes only the last paper.
LAST_ONLY = {
    ("yang2009", "vandermaaten2009"),
    ("vladymyrov2012", "vandermaaten2010"),
    ("vandermaaten2013", "yang2013", "vandermaaten2014"),
    ("parviainen2016", "linderman2019-fft"),
    ("pezzotti2016", "pezzotti2017"),
}


def save_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n",
                    encoding="utf-8")


def pandoc(path, source_format, target_format):
    return json.loads(subprocess.check_output([
        "pandoc", "-f", source_format, "-t", target_format, str(path),
    ]))


def inline_text(inlines, links=None):
    parts = []
    for node in inlines:
        kind = node["t"]
        content = node.get("c")
        if kind in {"Space", "SoftBreak", "LineBreak"}:
            parts.append(" ")
        elif kind == "Str":
            parts.append(content)
        elif kind in {"Emph", "Strong"}:
            parts.append(inline_text(content, links))
        elif kind == "Code":
            parts.append(content[1])
        elif kind == "Math":
            formula = content[1]
            for word, symbol in {"alpha":"α", "beta":"β", "gamma":"γ", "theta":"θ"}.items():
                formula = formula.replace("\\" + word, symbol)
            parts.append(formula.replace(r"\mathbf ", "").replace("\\", "").replace("{", "").replace("}", ""))
        elif kind == "Link":
            label = inline_text(content[1])
            parts.append(label)
            if links is not None:
                links.append({"label": label, "url": urljoin(BIBLIOGRAPHY, content[2][0])})
        else:
            raise ValueError(f"Unsupported bibliography inline: {kind}")
    return "".join(parts)


def annotations(path):
    records = defaultdict(list)
    section = topic = anchor = ""
    group, paragraphs, links = [], [], []

    def flush():
        for key in group:
            use_note = tuple(group) not in LAST_ONLY or key == group[-1]
            records[key].append({
                "section": section, "topic": topic, "anchor": anchor,
                "note": " ".join(paragraphs) if use_note else "",
                "links": list(links) if use_note else [],
            })
        group.clear()
        paragraphs.clear()
        links.clear()

    for block in pandoc(path, "markdown", "json")["blocks"]:
        if block["t"] == "Header":
            flush()
            level, attrs, name = block["c"]
            topic = inline_text(name)
            if level == 2:
                section = topic
            anchor = attrs[0]
        elif block["t"] == "Para":
            content = block["c"]
            if len(content) == 1 and content[0]["t"] == "Cite":
                if paragraphs:
                    flush()
                group.extend(c["citationId"] for c in content[0]["c"][0])
            elif group:
                paragraph_links = []
                text = inline_text(content, paragraph_links)
                # This transition introduces the subsequent group of tree approximations.
                if not (group == ["dong2011"] and text.startswith("For the repulsion calculation,")):
                    paragraphs.append(text)
                    links.extend(paragraph_links)
    flush()
    return records


def word_counts(title):
    text = unicodedata.normalize("NFKD", title.casefold())
    text = "".join(c for c in text if not unicodedata.combining(c))
    text = re.sub(r"[‐‑–—]", "-", text)
    for pattern, replacement in [
        (r"\bt[- ]?sne\b", "tsne"), (r"\bfit[- ]sne\b", "fitsne"),
        (r"\bnon[- ]metric", "nonmetric"), (r"\bmulti[- ]dimensional", "multidimensional"),
        (r"\bneighbour", "neighbor"), (r"\bvisualis", "visualiz"),
    ]:
        text = re.sub(pattern, replacement, text)
    return Counter(t for t in re.findall(r"\b[a-z][a-z0-9]+\b", text) if t not in ENGLISH_STOP_WORDS)


def name(person, given=False):
    fields = ("dropping-particle", "non-dropping-particle", "family")
    if given:
        fields = ("given", *fields, "suffix")
    return person.get("literal") or " ".join(person[f] for f in fields if person.get(f))


def format_term(word):
    return {"tsne":"t-SNE", "fitsne":"FIt-SNE", "mds":"MDS", "pca":"PCA", "umap":"UMAP",
            "rna":"RNA", "sne":"SNE", "kl":"KL", "fft":"FFT", "mnist":"MNIST",
            "nerv":"NeRV", "jse":"JSE", "pacmap":"PaCMAP", "lle":"LLE", "dna":"DNA",
            "knn":"kNN", "nonmetric":"non-metric"}.get(word, word)


def make_records(entries, placements, features):
    papers, map_inputs = {}, {}
    for entry in entries:
        key = entry["id"]
        places = placements[key]
        first = places[0]
        notes = list(dict.fromkeys(p["note"] for p in places if p["note"]))
        authors = entry["author"]
        short = name(authors[0])
        if len(authors) == 2:
            short += " & " + name(authors[1])
        elif len(authors) > 2:
            short += " et al."
        title = html.unescape(re.sub(r"<[^>]*>", "", entry["title"]))
        year = entry["issued"]["date-parts"][0][0]
        url = entry.get("URL") or f'https://doi.org/{entry["DOI"]}'
        publication = entry.get("container-title") or entry.get("publisher") or urlsplit(url).netloc
        if entry.get("volume"):
            publication += " " + entry["volume"]
        if entry.get("issue"):
            publication += " (" + entry["issue"] + ")"
        if entry.get("page"):
            publication += ", " + entry["page"].replace("-", "–")
        feature = features.get(key, {})
        abstract_text = entry.get("abstract")
        abstract = word_counts(abstract_text) if abstract_text else feature.get("abstract_terms", {})
        papers[key] = {
            "id": key, "title": title, "authors": ", ".join(name(a, given=True) for a in authors),
            "cite": short, "year": year, "publication": publication, "url": url,
            "topic": first["topic"], "section": first["section"],
            "bibliography": BIBLIOGRAPHY + "#" + first["anchor"], "note": " ".join(notes),
            "noteLinks": [link for p in places for link in p["links"]],
            "hasAbstract": bool(abstract), "refCount": len(feature.get("refs", [])),
        }
        if abstract_text:
            papers[key]["abstract"] = abstract_text
            papers[key]["abstractCredit"] = entry.get("annote", "")
        elif feature.get("abstract_excerpt"):
            papers[key]["abstractExcerpt"] = feature["abstract_excerpt"]
            papers[key]["abstractURL"] = feature["abstract_source"]
        counts = word_counts(title)
        counts.update(abstract)
        map_inputs[key] = {
            "title": title, "abstract_terms": abstract, "terms": dict(counts), "year": year,
            "section": first["section"], "topic": first["topic"],
        }
    return papers, map_inputs


def word_space(papers):
    """The same vectors and cosine distances drive the UMAP and the displayed input ranks."""
    vocabulary = DictVectorizer()
    counts = vocabulary.fit_transform(p["terms"] for p in papers)
    vectors = TfidfTransformer(sublinear_tf=True).fit_transform(counts)
    distances = cosine_distances(vectors)
    distances = (distances + distances.T) / 2
    np.fill_diagonal(distances, 0)
    return vocabulary.feature_names_, vectors, distances


def add_word_neighbors(papers, maps):
    keys = sorted(papers)
    terms, vectors, distances = word_space([maps[k] for k in keys])
    np.fill_diagonal(distances, np.inf)
    ranks = rankdata(distances, axis=1, method="min").astype(int)
    np.fill_diagonal(ranks, 0)
    for i, key in enumerate(keys):
        papers[key]["wordRanks"] = ranks[i].tolist()
        neighbors = []
        for j in np.argsort(distances[i], kind="stable")[:min(8, len(keys)-1)]:
            common = vectors[i].multiply(vectors[j]).tocoo()
            if not common.nnz:
                break
            contributions = sorted(zip(common.data, common.col), key=lambda pair: (-pair[0], terms[pair[1]]))
            neighbors.append({"id": keys[j], "terms": [format_term(terms[col]) for _, col in contributions[:3]]})
        papers[key]["neighbors"]["words"] = neighbors


def reference_neighbors(groups):
    """Cosine similarity of binary, IDF-weighted reference lists."""
    df = Counter(term for counts in groups.values() if counts for term in counts)
    nonempty = sum(bool(counts) for counts in groups.values())
    weights = {term: 1 + math.log((1 + nonempty) / (1 + freq)) for term, freq in df.items()}
    vectors = {}
    for key, counts in groups.items():
        vector = {term: weights[term] for term in counts}
        norm = math.sqrt(sum(x*x for x in vector.values()))
        vectors[key] = {t: x/norm for t, x in vector.items()}
    candidates = {key: [] for key in groups}
    keys = sorted(vectors)
    for i, key in enumerate(keys):
        a = vectors[key]
        for other in keys[i+1:]:
            b = vectors[other]
            common = a.keys() & b.keys()
            if len(common) < 2:
                continue
            strength = {t: a[t] * b[t] for t in common}
            ordered = sorted(common, key=lambda t: (-strength[t], t))
            info = {"shared": ordered, "count": len(ordered)}
            score = sum(strength[t] for t in ordered)
            candidates[key].append((score, other, info))
            candidates[other].append((score, key, info))
    return {key: [{"id": other, **info} for _, other, info in
                  sorted(values, key=lambda v: (-v[0], v[1]))[:8]]
            for key, values in candidates.items()}


def topic_neighbors(papers, placements):
    result = {}
    for key in papers:
        topics = {p["topic"] for p in placements[key]}
        sections = {p["section"] for p in placements[key]}
        candidates = []
        for other in papers:
            if other == key:
                continue
            specific = topics.intersection(p["topic"] for p in placements[other])
            broad = sections.intersection(p["section"] for p in placements[other])
            shared = specific or broad
            if shared:
                label = sorted(shared)[0]
                rank = (not specific, abs(papers[key]["year"] - papers[other]["year"]), other)
                candidates.append((rank, {"id": other, "label": label}))
        result[key] = [entry for _, entry in sorted(candidates)[:6]]
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sneer", type=Path, help="checkout containing docs/references.{bib,md}")
    parser.add_argument("--map-input", type=Path)
    parser.add_argument("--output", type=Path, default=HERE.parents[1] / "bibliography/papers.json")
    args = parser.parse_args()
    with gzip.open(HERE / "features.json.gz", "rt", encoding="utf-8") as inp:
        features = json.load(inp)
    entries = pandoc(args.sneer / "docs/references.bib", "biblatex", "csljson")
    placements = annotations(args.sneer / "docs/references.md")
    keys = {e["id"] for e in entries}
    if set(placements) != keys:
        raise ValueError(f"Cited keys differ between bibliography files: {set(placements) ^ keys}")
    papers, maps = make_records(entries, placements, features["papers"])
    if args.map_input:
        save_json(args.map_input, {"papers": maps})
    references = {key: dict.fromkeys(features["papers"].get(key, {}).get("refs", []), 1) for key in papers}
    refs = reference_neighbors(references)
    topics = topic_neighbors(papers, placements)
    for k, paper in papers.items():
        paper["neighbors"] = {"references": refs[k], "topic": topics[k]}
    add_word_neighbors(papers, maps)
    used_ids = {work for neighbors in refs.values() for pair in neighbors for work in pair["shared"]}
    titles = {key: title for key, title in features["reference_labels"].items() if key in used_ids}
    frequency = Counter(work for refs in references.values() for work in refs if work in used_ids)
    save_json(args.output, {"papers": [papers[k] for k in sorted(papers)], "referenceTitles": titles,
                            "referenceFrequency": dict(sorted(frequency.items()))})


if __name__ == "__main__":
    main()
