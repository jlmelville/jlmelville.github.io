# Rebuilding Paper neighbors

The homepage serves the files in `bibliography/`. The canonical citations, annotations and
headings come from [sneer](https://github.com/jlmelville/sneer). The current catalog follows
commit `0daa05c`. URLs such as `/bibliography/?paper=damrich2026&by=checked&neighbor=lee2013`
use its BibTeX keys. Use `layout=full` or `layout=both` to show the full-text map alone or alongside the original.
The `by` parameter selects the highlight criterion independently, e.g. `by=fulltext`
for full-text cosine neighbors or `by=references` for shared references. The optional `q` parameter opens a search.

Run these commands from the homepage repository. The catalog builder uses Pandoc and
scikit-learn. The map script pins its Python dependencies and runs with uv.

```sh
python3 tools/bibliography/catalog.py /path/to/sneer --map-input /tmp/map-words.json
uv run tools/bibliography/map.py /tmp/map-words.json bibliography/map.svg
python3 tools/bibliography/search_index.py /path/to/private-source-cache
uv run tools/bibliography/map.py bibliography/papers.json bibliography/full-text-map.svg --full-text-index bibliography/search-index.json
python3 tools/bibliography/check.py
```

`features.json.gz` supplies frozen abstract word counts and OpenAlex cited-work IDs.
If the BibTeX entry supplies an `abstract`, the builder uses that text for the map and wording
comparisons. Its `annotation` can credit the source when the explorer displays the abstract.
An optional `abstract_excerpt` pairs a short passage with its `abstract_source` for the coverage list.
When adding a paper, update this input for abstract or reference comparisons. A title
and bibliography heading are enough for the catalog builder to include a new paper.
`bibliography/connections.json` records the explanations checked against both papers
and the two source links. They are shown in either direction.

The catalog ranks wording and reference matches by cosine similarity using smoothed IDF,
`1 + log((1 + N) / (1 + df))`, over records with data for that comparison. A word’s local
weight is `1 + log(count)`; each distinct cited work has local weight one. For references,
`referenceFrequency` gives the number of bibliography records that cite each shared work.
The browser computes each map-distance ranking from the coordinates in its SVG.
Every record's `wordRanks` array follows the order of the `papers` array. It holds the ranks
of the cosine distances supplied to UMAP, with 1 for closest, 0 for self and equal ranks for
tied distances. The wording list shows up to eight papers with positive cosine similarity.
For the second map the builder pools the search postings by paper before applying logarithmic
term frequency. It keeps word tokens, applies the catalog's word normalization and stop list,
and fits IDF over the papers with indexed text. Only those papers have coordinates on the
full-text map. The rank arrays in `full-text-neighbors.json` follow that file's record order.
Both layouts give UMAP the cosine distance matrix and use the same settings (15 neighbors,
minimum distance 0.1, seed 42). The search box still scores individual passages with BM25.

`search-sources.json` lists the indexed versions, download locations, checksums, and
rights statements where available. The search builder reads a private cache of PDFs,
BioC XML and HTML. It uses Poppler's `pdftotext` and `pdfinfo` for PDFs and Beautiful Soup 4 for HTML. Keep the cache outside the site checkout.
The browser receives unordered term counts and page or section links. A normal PDF
link points to its physical page. For HTML, the label can name a section even when
the publisher only supplies an article-level link. For a publisher landing page, the
index gives the printed page number. A proceedings volume can be restricted to the physical
pages of one paper with `pdf_pages`. For a scan, put page-separated UTF-8 OCR text in
`KEY.ocr.txt` alongside the original PDF. The manifest checks both files before indexing.

To reproduce the four OCR sidecars, run
`python tools/bibliography/ocr.py /path/to/private-source-cache/KEY.pdf MODEL_DIR`
from the repository root.
The build used Poppler 26.11.0, tesserocr 2.13.0 (Tesseract 5.5.4), Pillow 12.3.0
and the [4.1.0 English fast model](https://github.com/tesseract-ocr/tessdata_fast/blob/4.1.0/eng.traineddata).
Keep the image renderings and OCR text private along with the original scans.

Serve the repository root over HTTP to preview the explorer. Open `/bibliography/`,
choose the isotonic regression example, and follow the Lee result to the method on
page 10 and the COIL-20 comparison on page 12. The checked explanation and shared
reference list are independent ways to inspect this pair.
