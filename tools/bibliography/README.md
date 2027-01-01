# Rebuilding Paper neighbors

The homepage serves the files in `bibliography/`. The canonical citations, annotations and headings
come from [sneer](https://github.com/jlmelville/sneer). The current catalog follows commit
`0daa05c`. URLs such as `/bibliography/?paper=damrich2026&by=checked&neighbor=lee2013` use its
BibTeX keys. The explorer shows one map, based on titles and available abstracts. `by=words`,
`by=references` and `by=checked` select wording matches, shared citations and reading notes. An
older link to a particular pair still opens that pair on the map. The optional `q` parameter opens
the finder and searches the passage index. The public `papers.json` download also includes topic
matches. The explorer uses only wording, references and reading notes.

**Show on map** highlights the entire result set from the selected list, including papers behind
“Show more”. It keeps the search in the tab’s history while readers explore pairs. Pair links still
open the same comparison for another reader without including search terms. Select the query above
the map to revisit results, or **Fit results** to bring them back into view.

In `map.py`, `LANDMARKS` names the overview papers. `ZOOM_LABELS` adds short names tied to
individual paper IDs. The SVG includes these names on the dots. Zooming in replaces the drawn
overview labels with fixed-size names, then adds years and citations as space permits.

Run these commands from the homepage repository. Pandoc 3.7.0.2 with Python 3.14 and the packages
in `requirements.txt` reproduce the published catalog byte for byte from that source revision.
Pandoc 3.1.11.1 also builds the catalog, with minor differences in title math markup and abstract
paragraph breaks. The map script declares its own Python dependencies.

```sh
uv run --with-requirements tools/bibliography/requirements.txt python tools/bibliography/catalog.py /path/to/sneer --map-input /tmp/map-words.json
uv run tools/bibliography/map.py /tmp/map-words.json bibliography/map.svg
uv run tools/bibliography/search_index.py /path/to/private-source-cache
python3 tools/bibliography/check.py
```

`features.json.gz` supplies frozen abstract word counts and OpenAlex cited-work IDs. If the BibTeX
entry supplies an `abstract`, the builder uses that text for the map and wording comparisons. Its
`annotation` can credit the source when the explorer displays the abstract. An optional
`abstract_excerpt` pairs a short passage with its `abstract_source` for the coverage list. When
adding a paper, update this input for abstract or reference comparisons. A title and bibliography
heading are enough for the catalog builder to include a new paper. `bibliography/connections.json`
records the explanations checked against both papers and the two source links. They are shown in
either direction.

The catalog ranks wording and reference matches by cosine similarity using smoothed IDF,
`1 + log((1 + N) / (1 + df))`, over records with data for that comparison. A word’s local weight is
`1 + log(count)`; each distinct cited work has local weight one. For references,
`referenceFrequency` gives the number of bibliography records that cite each shared work. The
browser computes the map-distance ranking from the plotted coordinates. Every record's `wordRanks`
array follows the order of the `papers` array. It holds the ranks of the cosine distances supplied
to UMAP, with 1 for closest, 0 for self and equal ranks for tied distances. The wording list shows
up to eight papers with positive cosine similarity. UMAP uses 15 neighbors, minimum distance 0.1
and seed 42. The finder scores passages with BM25. The earlier full-text map and its rankings
remain downloadable at their original URLs. The build at commit `4593edf` documents how to
reproduce that experiment.

`search-sources.json` lists the indexed versions, download locations, checksums, and rights
statements where available. The search builder reads a private cache of PDFs, BioC XML and HTML. It
uses Poppler's `pdftotext` and `pdfinfo` for PDFs and Beautiful Soup 4 for HTML. Keep the cache
outside the site checkout. The browser receives unordered term counts and page or section links. A
normal PDF link points to its physical page. For HTML, the label can name a section even when the
publisher only supplies an article-level link. For a publisher landing page, the index gives the
printed page number. A proceedings volume can be restricted to the physical pages of one paper with
`pdf_pages`. For a scan, put page-separated UTF-8 OCR text in `KEY.ocr.txt` alongside the original
PDF. The manifest checks both files before indexing.

To reproduce the four OCR sidecars, run
`uv run tools/bibliography/ocr.py /path/to/private-source-cache/KEY.pdf MODEL_DIR` from the
repository root. The build used Poppler 26.11.0, tesserocr 2.13.0 (Tesseract 5.5.4), Pillow 12.3.0
and the
[4.1.0 English fast model](https://github.com/tesseract-ocr/tessdata_fast/blob/4.1.0/eng.traineddata).
Keep the image renderings and OCR text private along with the original scans.

Serve the repository root over HTTP to preview the explorer. Open `/bibliography/`, search the full
text for “isotonic regression”, and follow the Lee result to the method on page 10 and the COIL-20
comparison on page 12. The checked explanation and shared reference list are independent ways to
inspect this pair.
