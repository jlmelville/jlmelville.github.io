"""Build the standalone Atlas and the homepage illustration from the benchmark."""

import argparse
import base64
import csv
import json
import subprocess
import tempfile
import textwrap
from pathlib import Path
from statistics import median

from profiles import add_profiles

HERE = Path(__file__).resolve().parent
SITE = HERE.parents[1]
GRADIENT = 1e-6
OBJECTIVE = 1e-6


def read(path):
    with path.open(encoding="utf-8", newline="") as source:
        return list(csv.DictReader(source))


def score(run, problem):
    gradient = int(float(run["returned_ginf"]) <= GRADIENT)
    objective = None
    if problem["reference_status"] == "applicable":
        ref = float(problem["reference"])
        error = abs(float(run["returned_f"]) - ref)
        objective = int(error <= OBJECTIVE * max(1, abs(ref)))
    return gradient, objective, int(run["g"]), float(run["H"]), float(run["Hv"])


def point(item, position, scores):
    key = item["id"]
    assert position["id"] == key
    eligible = [(g, o) for g, o, *_ in scores if o is not None]
    return dict(
        id=key,
        name=item["name"],
        gradient=sum(row[0] for row in scores),
        objective=sum(o for _, o in eligible) if eligible else None,
        dimension=int(item["n"]) if "n" in item else None,
        matched=sum(g for g, _ in eligible) if eligible else None,
        total=len(scores),
        eligible=len(eligible),
        family=position.get("family"),
        code=position.get("code", f'funconstrain::funconstrain_problem("{key}")'),
        calls=median(row[2] for row in scores),
        h=median(row[3] for row in scores),
        hv=median(row[4] for row in scores),
        PCA=[round(float(position[k]), 12) for k in ("px", "py")],
        UMAP=[round(float(position[k]), 12) for k in ("ux", "uy")],
    )


def maps(directory):
    subprocess.run(
        ["Rscript", "--vanilla", "map.R", str(directory), str(GRADIENT)],
        cwd=HERE,
        check=True,
    )
    opts = read(HERE / "optimizers.csv")
    probs = read(HERE / "problems.csv")
    runs = {(r["setting"], r["problem"]): r for r in read(HERE / "runs.csv")}
    # The same grid drives the links in both directions.
    grid = [[score(runs[o["id"], p["id"]], p) for o in opts] for p in probs]
    data = {}
    for view, items, rows in (("optimizer", opts, zip(*grid)), ("problem", probs, grid)):
        positions = read(directory / f"{view}.csv")
        data[view] = [point(*args) for args in zip(items, positions, rows, strict=True)]
    data["gradient"] = [[s[0] for s in row] for row in grid]
    data["objective"] = [None if row[0][1] is None else [s[1] for s in row] for row in grid]
    assert len(runs) == 4982 and data["objective"].count(None) == 6
    for key, expected in [("gradient", 3969), ("objective", 3493)]:
        assert sum(sum(row) for row in data[key] if row) == expected
    add_profiles(data, runs, directory)
    return data


def encode(data):
    # One point or row per line keeps changes to the embedded JSON readable.
    blocks = []
    for key, values in data.items():
        rows = [
            json.dumps(v, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
            for v in values
        ]
        blocks.append(f'  "{key}": [\n    ' + ",\n    ".join(rows) + "\n  ]")
    return "{\n" + ",\n".join(blocks) + "\n}"


def asset(path):
    return base64.b64encode((SITE / path).read_bytes()).decode("ascii")


def inline(path):
    return textwrap.indent((SITE / path).read_text(encoding="utf-8").rstrip(), "      ")


def map_script():
    # Keep the two modules in the same scope without a file: import or a build dependency.
    imports, _, view = inline("site/map-view.js").partition("\n\n")
    if "import { createViewport } from './map-geometry.js';" not in imports:
        raise ValueError("Expected the geometry import at the start of map-view.js")
    return inline("site/map-geometry.js") + "\n\n" + view


def render(data):
    font = "stix-two-text-latin.woff2"
    license_text = (SITE / "site/STIX-LICENSE.txt").read_text(encoding="utf-8").strip()
    css = (SITE / "site/profile.css").read_text(encoding="utf-8")
    css = css.replace(font, "data:font/woff2;base64," + asset("site/" + font))
    css = css.replace(") format('woff2')", ")\n    format('woff2')")
    profile = (
        "      /* Begin site/profile.css */\n"
        f"      /*\n{license_text}\n*/\n"
        + textwrap.indent(css, "      ")
        + "      /* End site/profile.css */"
    )
    page = (HERE / "page.html.in").read_text(encoding="utf-8")
    payload = encode(data)
    assert "<" not in payload
    return (
        page.replace("{{profile}}", profile)
        .replace("{{mapCss}}", inline("site/map-view.css"))
        .replace("{{mapJs}}", map_script())
        .replace("{{icon}}", "data:image/png;base64," + asset("images/favicon.png"))
        .replace("{{atlas}}", payload)
    )


def miniature(data):
    """Show the two PCA views with Meyer selected, without loading the app."""
    index = next(i for i, p in enumerate(data["problem"]) if p["id"] == "meyer")
    hits = data["objective"][index]
    assert sum(hits) == 40 and not any(data["gradient"][index])
    svg = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 336 146" font-family="system-ui, sans-serif" font-weight="600" font-size="15">',
        '<path d="M168 10V136" stroke="#c5cbd2"/>',
    ]
    for view, cx in (("optimizer", 82), ("problem", 254)):
        items = data[view]
        xs, ys = zip(*(p["PCA"] for p in items))
        scale = 146 / (max(xs) - min(xs))
        x0, y0 = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
        order = (
            sorted(range(len(items)), key=hits.__getitem__)
            if view == "optimizer"
            else range(len(items))
        )
        for i in order:
            x = cx + (xs[i] - x0) * scale
            y = 73 - (ys[i] - y0) * scale
            xy = f'cx="{x:.1f}" cy="{y:.1f}"'
            if view == "optimizer":
                fill, line = ("#bf491b", "#7a300d") if hits[i] else ("white", "#7c8d88")
                svg.append(
                    f'<circle {xy} r="3.5" fill="{fill}" stroke="{line}" stroke-width=".8"/>'
                )
            elif items[i]["objective"] is None:
                svg.append(
                    f'<path d="M{x:.1f} {y - 4:.1f}l4 4-4 4-4-4Z" fill="white" stroke="#465e66"/>'
                )
            else:
                share = items[i]["objective"] / items[i]["total"]
                shade = ("#fbefc3", "#d2bc63", "#8ab08a", "#157579", "#092c50")[round(4 * share)]
                svg.append(
                    f'<circle {xy} r="4" fill="{shade}" stroke="#194355" stroke-width=".6"/>'
                )
                if i == index:
                    svg += [
                        f'<circle {xy} r="8" fill="none" stroke="#bf491b" stroke-width="2"/>',
                        f'<path d="M{x + 8:.1f} {y:.1f}h32" stroke="#bf491b"/>',
                        f'<text x="{x + 45:.1f}" y="{y + 5:.1f}" fill="#9f431f">Meyer</text>',
                    ]
    svg += [
        '<circle cx="60" cy="109" r="4" fill="#bf491b" stroke="#7a300d"/>',
        f'<text x="70" y="114" fill="#9f431f">{sum(hits)} matches</text>',
        "</svg>",
    ]
    return "\n".join(svg) + "\n"


def saved_data(path):
    page = path.read_text(encoding="utf-8")
    _, marker, rest = page.partition('<script id="atlas-data" type="application/json">')
    if not marker:
        raise SystemExit(f"Missing atlas-data in {path}")
    return json.loads(rest.partition("</script>")[0])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--repack", action="store_true", help="reuse the data in the saved page")
    mode.add_argument(
        "--check", action="store_true", help="check both outputs with the saved data"
    )
    args = parser.parse_args()
    output = SITE / "optimizer-atlas"
    if args.repack or args.check:
        data = saved_data(output / "index.html")
    else:
        with tempfile.TemporaryDirectory() as tmp:
            data = maps(Path(tmp))
        output.mkdir(exist_ok=True)
    for name, content in (("index.html", render(data)), ("meyer.svg", miniature(data))):
        path = output / name
        expected = content.encode("utf-8")
        if args.check:
            if path.read_bytes() != expected:
                raise SystemExit(
                    f"{name} is stale. Run python3 study/optimizer-atlas/build.py --repack"
                )
        else:
            path.write_bytes(expected)


if __name__ == "__main__":
    main()
