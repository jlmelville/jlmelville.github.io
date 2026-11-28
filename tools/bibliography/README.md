# Rebuilding Paper neighbors

The homepage serves the files in `bibliography/`. The canonical citations, annotations and
headings come from [sneer](https://github.com/jlmelville/sneer). The initial explorer used
commit `b3e808a`. URLs such as `/bibliography/?paper=damrich2026&by=checked&neighbor=lee2013`
use its BibTeX keys. The optional `q` parameter opens a search.

Run these commands from the homepage repository. The catalog builder uses Pandoc and
scikit-learn. The map script pins its Python dependencies and runs with uv.

```sh
python3 tools/bibliography/catalog.py /path/to/sneer --map-input /tmp/map-words.json
uv run tools/bibliography/map.py /tmp/map-words.json bibliography/map.svg
python3 tools/bibliography/search_index.py /path/to/private-source-cache
python3 tools/bibliography/check.py
```

`features.json.gz` supplies frozen abstract word counts and OpenAlex cited-work IDs.
When adding a paper, update this input for abstract or reference comparisons. A title
and bibliography heading are enough for the catalog builder to include a new paper.
`bibliography/connections.json` records the explanations checked against both papers
and the two source links. They are shown in either direction.

`search-sources.json` lists the indexed versions, download locations, checksums, and
rights statements where available. The search builder reads a private cache of PDFs
and BioC XML and needs Poppler's `pdftotext`. Keep that cache outside the site checkout.
The browser receives unordered term counts and page or section links. A normal PDF
link points to its physical page. For HTML, the label can name a section even when
the publisher only supplies an article-level link.

Serve the repository root over HTTP to preview the explorer. Open `/bibliography/`,
choose the isotonic regression example, and follow the Lee result to the method on
page 10 and the COIL-20 comparison on page 12. The checked explanation and shared
reference list are independent ways to inspect this pair.
