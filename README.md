# James Melville’s homepage

The homepage, [Writing](https://jlmelville.github.io/writing/) and
[Paper neighbors](https://jlmelville.github.io/bibliography/) are static pages. From the repository
root, run `python3 -m http.server 8000 --bind 127.0.0.1` and open
[the local homepage](http://127.0.0.1:8000/). The exhibits load their scripts and data over HTTP.

## Check a change

Use Node 22.22+ (22.x) or Node 24.8+, npm and Python 3.10 or later. From the repository root on
macOS, Linux or WSL, install the web tools and put the two formatters for Python and R in a virtual
environment. You can run the checks without installing R or rebuilding any of the studies.

```sh
npm ci
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r tools/requirements-check.txt
npm run check
npx playwright install chromium --only-shell
npm run test:browser
```

In a new shell, run `. .venv/bin/activate` before checking or formatting. On a fresh Linux machine
use `npx playwright install --with-deps chromium` to include system libraries.

`npm run check` runs five steps. You can repeat any one of them.

| Command                | What it checks                                                                                                    |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `npm run format:check` | Prettier for the web files and documentation, Ruff for Python and Air for R. Run `npm run format` to apply fixes. |
| `npm run lint`         | JavaScript, CSS, HTML and Python, including embedded scripts and styles in LEOPOLD and the Optimizer Atlas.       |
| `npm run typecheck`    | Strict TypeScript checks on the shared map JavaScript and checks of both pages that use it.                       |
| `npm run test:catalog` | Paper IDs, rankings, map points, references, reading notes and search coverage.                                   |
| `npm run test:unit`    | Map geometry, shared links, search spellings, parsers, files, fragments, the LEOPOLD ZIP and both Atlas outputs.  |

Run `npm run test:browser` separately. Playwright starts a loopback server. To check just the
published examples against the data, run `npm run test:browser -- tests/experiments.spec.js`.
`tests/site.spec.js` covers keyboard navigation, focus, history, retries, search, automated
accessibility checks and reflow at 320, 768 and 1280 CSS pixels. CI retains failed test traces for
seven days. Open an extracted trace with `npx playwright show-trace path/to/trace.zip`.

CI runs the full browser suite in Chromium and the map tests in Firefox and WebKit too. To check
the [shared map library](site/map-view.md), Paper neighbors and the Atlas in all three engines,
including the Atlas opened from an isolated file with networking disabled, run

```sh
npx playwright install --with-deps chromium firefox webkit
npm run test:maps -- --browser=all
```

GitHub Pages uses GitHub Actions as its publishing source. Pushes and pull requests run the checks.
When the checks pass on a push to `main`, CI uploads an archive of that commit. The deployment job
then publishes the archive. A failed check leaves the previous deployment live.

## Edit or regenerate

| Output                                                      | Source                                                                                                                                                                               |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Homepage and exhibits                                       | `index.html` and `site/`. The pages use `site/profile.css` for the font, colors, masthead, and focus styles.                                                                         |
| Austen passages and map                                     | `Rscript study/austen.R` writes `study/austen-data.js`. The two opening rankings in `index.html` are transcribed from that file and styled in `site/opening.css`.                    |
| Force crossover chart and timing curves                     | `Rscript study/crossover.R` writes `study/crossover-data.js` and `images/crossover.svg`.                                                                                             |
| Detailed force inspector                                    | `Rscript study/forces.R` writes `study/forces-data.js`.                                                                                                                              |
| Standalone LEOPOLD explorer, ZIP, and density illustrations | `Rscript tools/build-leopold.R` updates the embedded data and exports the assets.                                                                                                    |
| The Optimizer Atlas and Meyer preview                       | `python3 study/optimizer-atlas/build.py --repack` refreshes the interface. Omit `--repack` to [refit the maps](study/optimizer-atlas/README.md).                                     |
| Paper catalog, map, passage index, and checked notes        | See the [bibliography rebuild guide](tools/bibliography/README.md) for source revisions, versions, and the private-cache requirement for full-text indexing.                         |
| Bibliography sharing image                                  | Export `bibliography/map.svg` with `uv run --with cairosvg cairosvg bibliography/map.svg --output-width 1200 -o images/paper-map.png`. The homepage shares the LEOPOLD illustration. |

Run the R generators from the repository root with the packages used in the scripts. Each writes a
`study/*-provenance.txt` file with the seed, generator checksum, checkout revision when available,
package versions, and R session. Installing a development package from its exact Git revision with
a tool that records `RemoteSha` makes that revision available to the generator. The historical run
details link to the published generator and identify what was recorded at the time.

Edit the LEOPOLD interface directly in `docs/leopold.html` outside the marked `profile.css` block.
The R generator replaces only the `leopold-data` script contents. After formatting changes to the
interface, shared stylesheet or font, run `node tools/pack-leopold.js`. It embeds the shared
styles, font and license and refreshes the offline ZIP without refitting the models. The regular
checks compare the archive contents with the standalone page.

Paper neighbors imports [the map library](site/map-view.md) directly. The Atlas embeds the same
JavaScript and CSS for offline use. Repack the Atlas after editing `site/map-view.js`,
`site/map-geometry.js`, `site/map-view.css`, its [template](study/optimizer-atlas/page.html.in),
the shared stylesheet or the font.

## Update the writing archive

Edit `writing/index.html` directly. The filter uses the text of the list, and the whole archive
works without JavaScript. Choose the homepage picks separately in `index.html`, with a short
introduction for each.

Every few months, check the project article indexes for new essays, derivations and experiments.
For smallvis look under `package/articles/`, for sneer use the documentation index, and for drnb
use the published notebooks. Prefer a stable article link over a development or redirect URL. Leave
out routine package help and anything still awaiting an edit.

Copy a list item into its year, newest first. Use the original article date when available.
Otherwise start with `git log --follow --format="%as %h %s" -- path/to/source` in the source
repository. Look for earlier filenames or a combined article if the first commit is a migration. A
source date approximates when the piece appeared. Keep its place when revising it.

Keep the month label and `datetime="YYYY-MM"` in sync. Add a year heading and its jump link when
needed. Check the destination in a browser and run the site checks above.

## Measure a reader interaction

With the preview server running, use `node tools/measure.js http://127.0.0.1:8000`. The script uses
Chromium at a 390 × 844 viewport, 4× CPU slowdown, 80 ms network latency, and 10 Mbit/s download.
Each page gets a fresh browser context. A second passage or search uses the data already in memory.

In one local run on December 11, 2026, the homepage took 0.5 s. The comparison of the first two
passages is in that HTML. Opening the interactive Austen map took another 4.0 s and choosing a
neighbor took 0.1 s. The bibliography took 1.2 s. The first full-text search took 3.8 s and the
second took 0.1 s. Python’s preview server sent the uncompressed data. The script reports elapsed
interaction time and resource bytes, excluding the HTML navigation. Production compression and
visitor hardware affect these figures.
