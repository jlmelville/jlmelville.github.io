# James Melville’s homepage

The homepage and [Paper neighbors](https://jlmelville.github.io/bibliography/) are static pages.
From the repository root, run `python3 -m http.server 8000 --bind 127.0.0.1` and open
[the local homepage](http://127.0.0.1:8000/). The exhibits load their scripts and data over HTTP.

## Check a change

Use Node 22.22+ (22.x) or Node 24.8+, npm, and Python 3. Run the following commands from the
repository root on Linux or WSL.

```sh
npm ci
npm run check
npx playwright install --with-deps chromium
npm run test:browser
```

`npm run check` verifies formatting, JavaScript, CSS, HTML, local links, the LEOPOLD download, and
bibliography data and parser fixtures. `npm run format` formats authored code. The browser tests
start a loopback server and exercise keyboard selection, focus, hover, history, retries, search,
accessibility, and reflow at 320, 768, and 1280 CSS pixels. Each Playwright test gets a fresh
Chromium context. Tests hold individual requests to exercise slow loading and advance the browser
clock for tooltip dismissal. CI retains traces from failed tests for seven days. Open an extracted
trace with `npx playwright show-trace path/to/trace.zip`.

GitHub Pages uses GitHub Actions as its publishing source. Pushes and pull requests run the checks.
When the checks pass on a push to `main`, CI uploads an archive of that commit. The deployment job
then publishes the archive. A failed check leaves the previous deployment live.

## Edit or regenerate

| Output                                                      | Source                                                                                                                                                                               |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Homepage and exhibits                                       | `index.html` and `site/`. Both pages use `site/profile.css` for the font, colors, masthead, and focus styles.                                                                        |
| Austen passages and map                                     | `Rscript study/austen.R` writes `study/austen-data.js`.                                                                                                                              |
| Force crossover chart and timing curves                     | `Rscript study/crossover.R` writes `study/crossover-data.js` and `images/crossover.svg`.                                                                                             |
| Detailed force inspector                                    | `Rscript study/forces.R` writes `study/forces-data.js`.                                                                                                                              |
| Standalone LEOPOLD explorer, ZIP, and density illustrations | `Rscript tools/build-leopold.R` updates the embedded data and exports the assets.                                                                                                    |
| Paper catalog, map, passage index, and checked notes        | See the [bibliography rebuild guide](tools/bibliography/README.md) for source revisions, versions, and the private-cache requirement for full-text indexing.                         |
| Bibliography sharing image                                  | Export `bibliography/map.svg` with `uv run --with cairosvg cairosvg bibliography/map.svg --output-width 1200 -o images/paper-map.png`. The homepage shares the LEOPOLD illustration. |

Run the R generators from the repository root with the packages used in the scripts. Each writes a
`study/*-provenance.txt` file with the seed, generator checksum, checkout revision when available,
package versions, and R session. Installing a development package from its exact Git revision with
a tool that records `RemoteSha` makes that revision available to the generator. The historical run
details link to the published generator and identify what was recorded at the time.

Edit the LEOPOLD interface directly in `docs/leopold.html`. The generator replaces only the
`leopold-data` script contents. After an interface-only edit, run
`zip -qjX docs/leopold.zip docs/leopold.html` to refresh the offline download. The regular checks
compare the archive contents with the standalone page.

## Measure a reader interaction

With the preview server running, use `node tools/measure.js http://127.0.0.1:8000`. The script uses
Chromium at a 390 × 844 viewport, 4× CPU slowdown, 80 ms network latency, and 10 Mbit/s download.
Each page gets a fresh browser context. A second passage or search uses the data already in memory.

One local run on November 29, 2026 measured 0.5 s for the homepage, 4.6 s for the first Austen
passage, and 0.1 s for the next passage. Opening the bibliography took 1.3 s. The first full-text
search took 4.0 s and the second took 0.1 s. Python’s preview server sent the uncompressed data.
The script reports elapsed interaction time and resource bytes, excluding the HTML navigation.
Production compression and visitor hardware affect these figures.
