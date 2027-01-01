# /// script
# requires-python = ">=3.11"
# dependencies = ["datamapplot==0.7.3", "umap-learn==0.6.0", "scikit-learn==1.9.1", "matplotlib==3.11.2"]
# ///
"""Render a paper map from the feature JSON produced by the bibliography builder.

Run catalog.py with --map-input features.json, then run:
    uv run map.py features.json map.svg
"""

import argparse
import json
import re
import xml.etree.ElementTree as ET
from collections import Counter
from io import BytesIO
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import numpy as np
from datamapplot.plot_rendering import render_plot
from scipy.stats import gaussian_kde
from umap import UMAP

from catalog import add_word_neighbors, save_json, word_counts, word_space

BG = "#fbfaf4"
INK = "#344e4a"
COLORS = {
    "Embedding Methods": "#137b76",
    "Scaling up": "#ce603d",
    "Reading and comparing maps": "#8162a3",
    "Optimization": "#ac7a18",
    "Evaluation": "#397dab",
    "Perplexity": "#89664e",
    "Costs and divergences": "#ae4e7a",
    "Multiscale Embedding": "#62863f",
}
# These are individual landmarks, so a label always points at the named paper.
LANDMARKS = {
    "damrich2026": "Non-metric MDS",
    "lee2013": "JSE (Lee et al.)",
    "gonzalezmarquez2022": "The MEDLINE map",
    "linderman2019-fft": "FIt-SNE",
    "dehnen2000": "Dehnen’s tree",
    "radovanovic2010": "Hubs in high dimensions",
    "mcinnes2018": "UMAP",
}
# Short names for individual papers that readers can discover at closer scales.
ZOOM_LABELS = {
    **LANDMARKS,
    "agrawal2021": "Minimum-distortion embedding",
    "amid2019": "TriMap",
    "artemenkov2020": "NCVis",
    "belkin2003": "Laplacian Eigenmaps",
    "bohm2022": "Attraction and repulsion",
    "borg2005": "Modern MDS",
    "chan2018": "t-SNE-CUDA",
    "coifman2006": "Diffusion maps",
    "hakkinen2020": "qSNE",
    "hinton2002": "SNE",
    "johnson2022": "EMBEDR",
    "kury2026": "DREAMS",
    "lambert2022": "SQuadMDS",
    "melville2022-leopold": "Leopold",
    "policar2024-software": "openTSNE",
    "roweis2000": "LLE",
    "tang2016": "LargeVis",
    "tenenbaum2000": "Isomap",
    "vanassel2023": "SNEkhorn",
    "vandermaaten2008": "t-SNE",
    "vandermaaten2013": "Barnes-Hut-SNE",
    "wattenberg2016": "How to use t-SNE",
    "zu2022": "SpaceMAP",
}
SVG = "http://www.w3.org/2000/svg"
ET.register_namespace("", SVG)
ET.register_namespace("xlink", "http://www.w3.org/1999/xlink")


def layout(papers):
    _, _, distances = word_space(papers)
    xy = UMAP(
        metric="precomputed",
        n_neighbors=15,
        min_dist=0.1,
        random_state=42,
        n_jobs=1,
        compatibility_layout=True,
    ).fit_transform(distances)
    # Rotate the long axis into the available width; retain all map distances.
    xy = xy - xy.mean(axis=0)
    _, _, axes = np.linalg.svd(xy, full_matrices=False)
    return xy @ axes.T


def label_artwork(svg):
    """Keep the overview and its leaders together so zoom can replace them in one step."""
    group = svg.find(f".//{{{SVG}}}g[@id='paper-points']")
    for dot in group:
        key = dot.get("data-key")
        if key in ZOOM_LABELS:
            dot.set("data-label", ZOOM_LABELS[key])
    axes = svg.find(f".//{{{SVG}}}g[@id='paper-points']/..")
    annotations = list(axes)[list(axes).index(group) + 1 :]
    overview = ET.SubElement(axes, f"{{{SVG}}}g", {"id": "paper-landmarks"})
    for item in annotations:
        axes.remove(item)
        overview.append(item)


def export(fig, ax, ids, papers, output, description, id_prefix):
    # Matplotlib reuses one SVG marker path. Give each marker a circle of its own
    # so the page can highlight a paper and connect it to a paper in another region.
    buf = BytesIO()
    fig.savefig(
        buf, format="svg", dpi=72, bbox_inches="tight", pad_inches=0.16, metadata={"Date": None}
    )
    svg = ET.fromstring(buf.getvalue())
    ns = {"s": SVG}
    group = svg.find(".//s:g[@id='paper-points']", ns)
    marks = group.findall(".//s:use", ns)
    if len(marks) != len(ids):
        raise RuntimeError(f"Expected {len(ids)} plotted paper markers, found {len(marks)}")
    coords = [(mark.attrib["x"], mark.attrib["y"]) for mark in marks]
    group.clear()
    group.set("id", "paper-points")
    for key, paper, (x, y) in zip(ids, papers, coords):
        dot = ET.SubElement(
            group,
            f"{{{SVG}}}circle",
            {
                "data-key": key,
                "data-section": paper["section"],
                "cx": x,
                "cy": y,
                "r": "3.4",
                "fill": COLORS.get(paper["section"], "#68736e"),
                "stroke": BG,
                "stroke-width": ".65",
                "pointer-events": "all",
            },
        )
        ET.SubElement(dot, f"{{{SVG}}}title").text = paper["title"]
    svg.set("preserveAspectRatio", "xMidYMid meet")
    svg.set("role", "img")
    svg.set("aria-label", description)
    svg.attrib.pop("width", None)
    svg.attrib.pop("height", None)
    for name in ("path", "text"):
        for element in svg.findall(f".//s:{name}", ns):
            element.set("pointer-events", "none")
    # Use the homepage serif face, with locally available fallbacks. Keep labels
    # legible where a leader or density contour runs underneath them.
    for element in svg.findall(".//s:text", ns):
        style = element.get("style", "")
        style = re.sub(r"font-family:[^;]+", "font-family: 'STIX Two Text', Georgia, serif", style)
        element.set("style", style + f"; paint-order: stroke; stroke: {BG}; stroke-width: 2px")
    # Scope Matplotlib’s default SVG style when this document is inlined.
    for style in svg.findall(".//s:style", ns):
        style.text = (style.text or "").replace("*{", ".paper-map-art *{")
    svg.set("class", "paper-map-art")
    metadata = svg.find("s:metadata", ns)
    if metadata is not None:
        svg.remove(metadata)
    label_artwork(svg)
    # Both SVGs can appear in the same HTML document.
    if id_prefix:
        for element in svg.iter():
            if element.get("id"):
                element.set("id", id_prefix + element.get("id"))
            if element.get("clip-path"):
                clip = element.get("clip-path").replace("url(#", "url(#" + id_prefix)
                element.set("clip-path", clip)
    ET.ElementTree(svg).write(output, encoding="utf-8", xml_declaration=True)


def full_text_inputs(index, records):
    counts = {key: Counter() for key in index["sources"]}
    owners = [unit[0] for unit in index["units"]]
    for term, postings in index["terms"].items():
        if not re.fullmatch(r"[a-z][a-z0-9]+", term):
            continue
        for word in word_counts(term):
            for unit, count in zip(postings[::2], postings[1::2]):
                counts[owners[unit]][word] += count
    return {
        p["id"]: {"title": p["title"], "section": p["section"], "terms": counts[p["id"]]}
        for p in records
        if p["id"] in counts
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("features", type=Path)
    parser.add_argument("svg", type=Path)
    parser.add_argument(
        "--full-text-index",
        type=Path,
        help="Aggregate indexed passages by paper; use papers.json as the first argument",
    )
    args = parser.parse_args()
    catalog = json.loads(args.features.read_text())["papers"]
    description = "Map of neighbor embedding papers based on their titles and available abstracts"
    if args.full_text_index:
        catalog = full_text_inputs(json.loads(args.full_text_index.read_text()), catalog)
        records = {key: {"id": key, "neighbors": {}} for key in sorted(catalog)}
        add_word_neighbors(records, catalog)
        save_json(args.svg.with_name("full-text-neighbors.json"), list(records.values()))
        description = "Map of neighbor embedding papers based on their indexed full texts"
    ids = sorted(catalog)
    papers = [catalog[key] for key in ids]
    xy = layout(papers)
    landmarks = [key for key in LANDMARKS if key in catalog]
    colors = [COLORS.get(p["section"], "#68736e") for p in papers]
    matplotlib.rcParams.update({"svg.fonttype": "none", "svg.hashsalt": "bibliography"})
    fig, ax = render_plot(
        xy,
        colors,
        [LANDMARKS[k] for k in landmarks],
        xy[[ids.index(k) for k in landmarks]],
        np.ones(len(landmarks)),
        figsize=(10, 6),
        dpi=72,
        font_family="STIXGeneral",
        font_weight=400,
        label_font_size=12,
        label_margin_factor=1.08,
        label_text_colors=INK,
        label_arrow_colors="#82938b",
        arrowprops={"lw": 0.65},
        force_matplotlib=True,
        use_system_fonts=True,
        add_glow=False,
        point_size=46,
        alpha=1,
    )
    ax.collections[0].set_gid("paper-points")
    for annotation in ax.texts:
        if annotation.get_alpha() == 0:
            annotation.remove()
    # Contours trace the density of dots in the displayed two-dimensional map.
    grid_x, grid_y = np.mgrid[slice(*ax.get_xlim(), 100j), slice(*ax.get_ylim(), 100j)]
    density = gaussian_kde(xy.T, bw_method=0.30)(np.vstack([grid_x.ravel(), grid_y.ravel()]))
    density = density.reshape(grid_x.shape)
    # Start inside the displayed field so its edge does not cut the outer contour in half.
    levels = density.max() * np.array([0.28, 0.49, 0.70, 0.84, 1.01])
    ax.contourf(
        grid_x,
        grid_y,
        density,
        levels=levels,
        zorder=-2,
        colors=["#f3f4e9", "#eaf0e3", "#dfeadd", "#d2e4d7"],
    )
    ax.contour(
        grid_x,
        grid_y,
        density,
        levels=density.max() * np.arange(0.28, 1, 0.07),
        zorder=-1,
        colors="#b2c4b5",
        linewidths=0.6,
    )
    fig.set_facecolor(BG)
    ax.set_facecolor(BG)
    ax.set_axis_off()
    ax.set_aspect("equal", adjustable="box")
    export(fig, ax, ids, papers, args.svg, description, "full-" if args.full_text_index else "")


if __name__ == "__main__":
    main()
