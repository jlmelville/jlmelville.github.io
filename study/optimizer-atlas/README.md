# The Optimizer Atlas

[Open the linked maps](https://jlmelville.github.io/optimizer-atlas/) or open
[`optimizer-atlas/index.html`](../../optimizer-atlas/index.html) offline.

Use **Find** on either map and choose **Show on map** to highlight a group. For example, open
[Meyer](https://jlmelville.github.io/optimizer-atlas/#problem=meyer&color=objective) and search the
settings for `memory 5`. Three of those five settings met the objective target. Switch to gradient
success and the same five stay highlighted. Neither search changes the selected point. The searches
last for the visit. Links continue to carry the selection, score and projection.

## Update the interface

Edit [page.html.in](page.html.in) for the Atlas interface. The
[map library](../../site/map-view.md) also serves Paper neighbors. The Atlas embeds
`site/map-geometry.js`, `site/map-view.js` and `site/map-view.css` along with the site stylesheet,
font, font license, icon and results. The caption lives in the homepage
[index.html](../../index.html).

From the repository root, use Python 3.10 or later to refresh the page and Meyer illustration with
the fitted data already in `optimizer-atlas/index.html`. This works offline without R.

```sh
python3 study/optimizer-atlas/build.py --repack
```

`npm run test:unit` runs `python3 study/optimizer-atlas/build.py --check` to compare both outputs
byte for byte against a fresh rendering of the embedded data. After changing the benchmark inputs,
scoring rules, neighbor calculations or projections, run the full rebuild below.

## Rebuild the maps

From the website repository root, use Python 3.10 or later (standard library), R and the R package
`uwot`. The published build used R 4.6.2, uwot 0.2.5, Matrix 1.7-6 and OpenBLAS 0.3.34 on macOS.
The build reads only files in this checkout and runs without network access.

```sh
python3 study/optimizer-atlas/build.py
git diff --exit-code -- optimizer-atlas/
```

The first command refits PCA and UMAP for both maps, scores the runs, and writes the standalone
page and the homepage illustration, `optimizer-atlas/meyer.svg`. The second checks for differences
from the committed files. Different numerical libraries can change coordinates, especially UMAP.

## What the dots measure

[runs.csv](runs.csv) has one row per setting and problem. Each run started at the problem's default
point. Of the 4,982 runs, 4,215 stopped before the initial limit of 1,000 iterations. The 767 that
reached it were rerun from the start with a limit of 5,000. Each row records just the retained run.

- `source_budget`, `attempts` and `stop` give the actual limit, iteration count and exit reason.
- `f`, `g`, `H` and `Hv` count function, gradient, Hessian and Hessian–vector evaluations over the
  whole run. Each joint call contributes to both `f` and `g`. The `joint` column counts these
  calls.
- `selected` identifies the iterate returned by mize, with zero for the starting point.
  `returned_f` and `returned_ginf` are the objective and gradient infinity norm evaluated at that
  point. The returned point can differ from the last iterate. Scoring it adds no calls to the
  counts.

[map.R](map.R) uses five numbers per run. It takes base-10 logs of `f`, `g`, `1 + H` and `1 + Hv`.
The fifth number counts orders of magnitude above the gradient tolerance,
`log10(returned_ginf / 1e-6)` clipped to [0, 3], with zero for any success. The optimizer map
weights problems equally. The problem map gives each family in [settings.R](settings.R) equal total
weight, split among its settings. Both maps use centered columns.

[profiles.py](profiles.py) finds the closest neighbors by Euclidean distance in those weighted
measurements and in each projection. It keeps exact ties. A neighbor's rank is one plus the number
of points closer to the selected point in the measurements. For a pair with nonzero distance, the
example shows the original values for one measurement that contributes the most to their squared
distance after transformation and weighting. Two settings can agree on all five measurements across
the entire benchmark and still take different numbers of iterations.

[optimizers.csv](optimizers.csv) and [problems.csv](problems.csv) give the point order, labels and
coordinates of an earlier layout. PCA uses those coordinates only for orientation and scale. UMAP
starts there and fits a new layout using exact neighbors, one thread and seed 42. The warm start
preserves continuity with the earlier maps. Exit codes, iteration counts and objective values are
absent from the five measurements.

[build.py](build.py) scores the returned point twice. Gradient success means
`returned_ginf <= 1e-6`. Objective success means
`abs(returned_f - reference) <= 1e-6 * max(1, abs(reference))`. Six problems lack an applicable
reference at the tested dimension and stay unscored for that criterion. The homepage links to
[Meyer](https://jlmelville.github.io/optimizer-atlas/#problem=meyer&color=objective), where 40
settings met the objective target and none met the gradient target.

## Optional solver replay

The saved results suffice for both maps. To rerun the optimizers, install the benchmark revisions
of [mize](https://github.com/jlmelville/mize/tree/7dc5b2addd02b2f51bff051750f8121d1ec7ad69) and
[funconstrain](https://github.com/jlmelville/funconstrain/tree/080a85aba99d419def8f641d59f2cfb198ac5e01)
in a separate R library. The latter includes the corrected rank-one problems. For example, from
this directory on macOS or Linux, with network access for the two downloads only, run

```sh
scratch=$(mktemp -d)
export R_LIBS="$scratch"
Rscript --vanilla -e 'install.packages(c(
  "https://github.com/jlmelville/mize/archive/7dc5b2addd02b2f51bff051750f8121d1ec7ad69.tar.gz",
  "https://github.com/jlmelville/funconstrain/archive/080a85aba99d419def8f641d59f2cfb198ac5e01.tar.gz"
), lib=Sys.getenv("R_LIBS"), repos=NULL, type="source")'
Rscript --vanilla replay.R meyer > "$scratch/meyer.csv"
awk -F, 'NR == 1 || $2 == "meyer"' runs.csv | diff -u - "$scratch/meyer.csv"
```

[replay.R](replay.R) accepts one or more problem IDs or `all` for the full benchmark. It writes CSV
to standard output. Redirect it to a new file to preserve the original results. Small
floating-point differences can change a line search and subsequent iterates.

The Atlas code and benchmark data use the [0BSD license](LICENSE). STIX Two Text has its own
[font license](../../site/STIX-LICENSE.txt).
