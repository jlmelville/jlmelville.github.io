"""Build the browser's word-count index from a private cache of PDFs and BioC XML.

Usage: python3 search_index.py CACHE --output ../../bibliography/search-index.json
Name each downloaded file KEY.pdf or KEY.xml using the keys in search-sources.json.
For a BioC record, 'download' is the extraction API and 'url' is the reading copy.
The optional rights fields record the source's license or copyright notice.
A missing field means the manifest does not establish a license. Check the
source terms before acquiring it. To index a revised edition, check its page
locators and update the digest in the manifest. This command works offline.
"""

import argparse
import hashlib
import json
import re
import subprocess
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path
from xml.etree import ElementTree

HERE = Path(__file__).resolve().parent
DASHES = str.maketrans({c: "-" for c in "‐‑‒–—−"})
SPELLINGS = {
    r"\bfit[\s-]*sne\b": "fitsne",
    r"\bt[\s-]*sne\b": "tsne",
    r"\bnon[\s-]*metric\b": "nonmetric",
    r"\bcoil[\s-]*20\b": "coil20",
}
REFERENCES = re.compile(r"(?:(?:\d+\.?|[ivx]+\.)\s+)?(?:references(?: and notes)?|bibliography)", re.I)
APPENDIX = re.compile(r"(?i:appendi(?:x|ces)\b|supplement(?:ary|al)?\b)|A(?:\.\d+)?\s+[A-Z][A-Z -]{3,}$")


def terms(text):
    text = unicodedata.normalize("NFKD", text.lower().translate(DASHES))
    text = "".join(c for c in text if not unicodedata.category(c).startswith("M"))
    text = re.sub(r"(?:https?://|www\.)\S+|\S+@\S+", " ", text)
    for pattern, word in SPELLINGS.items():
        text = re.sub(pattern, word, text)
    # Join typographical line breaks in ordinary words after handling hyphenated names.
    text = re.sub(r"([a-z])- *\n *([a-z])", r"\1\2", text)
    return Counter(re.findall(r"[^\W_]{2,}", text))


def pdf_units(path, source):
    raw = subprocess.run(
        ["pdftotext", "-q", "-raw", "-enc", "UTF-8", str(path), "-"],
        check=True, stdout=subprocess.PIPE, encoding="utf-8",
    ).stdout
    if source.get("starts_at"):
        # The Science reprints share a physical page with the preceding paper.
        start = raw.index(source["starts_at"])
        raw = "\f" * raw[:start].count("\f") + raw[start:]
    pages = [part.strip().splitlines() for part in raw.rstrip("\f").split("\f")]
    margins = Counter(line.strip() for page in pages for line in set(page[:4] + page[-4:]))
    in_references = False
    for number, lines in enumerate(pages, 1):
        body = []
        for i, line in enumerate(lines):
            line = line.strip()
            if REFERENCES.fullmatch(line) or re.sub(r"\s+", "", line).lower() == "references":
                in_references = True
                continue
            if in_references and len(line) < 100 and APPENDIX.match(line):
                in_references = False
            if in_references:
                continue
            is_margin = i < 4 or i >= len(lines) - 4
            if is_margin and margins[line] >= max(3, len(pages) * 0.6):
                continue
            body.append(line)
        counts = terms("\n".join(body))
        if counts:
            yield source["url"] + f"#page={number}", f"p. {number}", counts


SECTION_NAMES = {
    "ABSTRACT": "Abstract", "INTRO": "Introduction", "RESULTS": "Results",
    "DISCUSS": "Discussion", "METHODS": "Methods", "SUPPL": "Supplement",
}


def bioc_units(path, source):
    groups = defaultdict(Counter)
    for passage in ElementTree.parse(path).iter("passage"):
        meta = {element.get("key"): element.text for element in passage.findall("infon")}
        section = meta.get("section_type")
        fragment = ""
        if section in SECTION_NAMES:
            label = SECTION_NAMES[section]
        elif section in {"FIG", "TABLE"} and "caption" in meta.get("type", ""):
            ident = meta.get("id", "")
            if not re.fullmatch(r"[FT]\d+", ident):
                continue
            fragment = "#" + ident
            label = ("Fig. " if section == "FIG" else "Table ") + ident[1:]
        else:
            continue
        counts = terms(passage.findtext("text", ""))
        groups[source["url"] + fragment, label].update(counts)
    for (locator, label), counts in groups.items():
        if counts:
            yield locator, label, counts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--manifest", type=Path, default=HERE / "search-sources.json")
    parser.add_argument("--output", type=Path, default=HERE.parent.parent / "bibliography" / "search-index.json")
    args = parser.parse_args()
    manifest = json.loads(args.manifest.read_text())
    sources, units, postings = {}, [], defaultdict(list)
    for key, source in sorted(manifest.items()):
        is_pdf = source["format"] == "pdf"
        path = args.cache / f"{key}.{'pdf' if is_pdf else 'xml'}"
        if hashlib.sha256(path.read_bytes()).hexdigest() != source["sha256"]:
            raise ValueError(f"Source version differs from manifest: {path.name}")
        reader = pdf_units if is_pdf else bioc_units
        start = len(units)
        for locator, label, counts in reader(path, source):
            unit = len(units)
            units.append([key, locator, label, sum(counts.values())])
            for term, count in counts.items():
                postings[term].extend([unit, count])
        if len(units) == start:
            raise ValueError(f"No searchable material for {key}")
        sources[key] = {
            "url": source["url"], "kind": "pdf" if is_pdf else "html",
            "units": len(units) - start,
        }
    # Insertion order could otherwise reveal the order in which rare words appeared.
    index = {"version": 1, "sources": sources, "units": units, "terms": dict(sorted(postings.items()))}
    args.output.write_text(json.dumps(index, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{len(sources)} papers, {len(units)} pages or sections, {len(postings)} terms")


if __name__ == "__main__":
    main()
