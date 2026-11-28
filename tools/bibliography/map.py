# /// script
# requires-python = ">=3.11"
# dependencies = ["datamapplot==0.7.3", "umap-learn==0.6.0", "scikit-learn==1.9.1", "matplotlib==3.11.2"]
# ///
"""Render a paper map from the feature JSON produced by the bibliography builder.

Run catalog.py with --map-input features.json, then run:
    uv run map.py features.json map.svg
"""
import argparse
from io import BytesIO
import json
from pathlib import Path
import re
import xml.etree.ElementTree as ET

import matplotlib
matplotlib.use("Agg")
import numpy as np
from datamapplot.plot_rendering import render_plot
from scipy.stats import gaussian_kde
from sklearn.feature_extraction import DictVectorizer
from sklearn.feature_extraction.text import TfidfTransformer
from sklearn.metrics.pairwise import cosine_distances
from umap import UMAP

BG = "#f8f6f0"
INK = "#35433e"
COLORS = {
    "Embedding Methods": "#13796e",
    "Scaling up": "#bd512b",
    "Reading and comparing maps": "#7352a0",
    "Optimization": "#ad790a",
    "Evaluation": "#3478aa",
    "Perplexity": "#785038",
    "Costs and divergences": "#bb4880",
    "Multiscale Embedding": "#598438",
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
SVG = "http://www.w3.org/2000/svg"
ET.register_namespace("", SVG)
ET.register_namespace("xlink", "http://www.w3.org/1999/xlink")


def layout(papers):
    counts = DictVectorizer().fit_transform(paper["terms"] for paper in papers)
    features = TfidfTransformer(sublinear_tf=True).fit_transform(counts)
    distances = cosine_distances(features)
    distances = (distances + distances.T) / 2
    np.fill_diagonal(distances, 0)
    xy = UMAP(metric="precomputed", n_neighbors=15, min_dist=0.1, random_state=42,
              n_jobs=1, compatibility_layout=True).fit_transform(distances)
    # Rotate the long axis into the available width; retain all map distances.
    xy = xy - xy.mean(axis=0)
    _, _, axes = np.linalg.svd(xy, full_matrices=False)
    return xy @ axes.T


def export(fig, ax, ids, papers, output):
    # Matplotlib reuses one SVG marker path. Give each marker a circle of its own
    # so the page can highlight a paper and connect it to a paper in another region.
    buf = BytesIO()
    fig.savefig(buf, format="svg", dpi=72, bbox_inches="tight", pad_inches=0.16,
                metadata={"Date": None})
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
        dot = ET.SubElement(group, f"{{{SVG}}}circle", {
            "data-key": key, "data-section": paper["section"], "cx": x, "cy": y, "r": "3.4",
            "fill": COLORS.get(paper["section"], "#68736e"), "stroke": BG, "stroke-width": ".65",
            "pointer-events": "all",
        })
        ET.SubElement(dot, f"{{{SVG}}}title").text = paper["title"]
    svg.set("preserveAspectRatio", "xMidYMid meet")
    svg.set("role", "img")
    svg.set("aria-label", "Map of neighbor embedding papers based on their titles and available abstracts")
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
    ET.ElementTree(svg).write(output, encoding="utf-8", xml_declaration=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("features", type=Path)
    parser.add_argument("svg", type=Path)
    args = parser.parse_args()
    catalog = json.loads(args.features.read_text())["papers"]
    ids = sorted(catalog)
    papers = [catalog[key] for key in ids]
    xy = layout(papers)
    landmarks = [key for key in LANDMARKS if key in catalog]
    colors = [COLORS.get(p["section"], "#68736e") for p in papers]
    matplotlib.rcParams.update({"svg.fonttype": "none", "svg.hashsalt": "bibliography"})
    fig, ax = render_plot(
        xy, colors, [LANDMARKS[k] for k in landmarks],
        xy[[ids.index(k) for k in landmarks]], np.ones(len(landmarks)),
        figsize=(10, 6), dpi=72, font_family="STIXGeneral", font_weight=400,
        label_font_size=12, label_margin_factor=1.08, label_text_colors=INK,
        label_arrow_colors="#92958a", arrowprops={"lw": 0.65},
        force_matplotlib=True, use_system_fonts=True, add_glow=False,
        point_size=46, alpha=1,
    )
    ax.collections[0].set_gid("paper-points")
    for annotation in ax.texts:
        if annotation.get_alpha() == 0:
            annotation.remove()
    # Contours trace the density of dots in the displayed two-dimensional map.
    grid_x, grid_y = np.mgrid[slice(*ax.get_xlim(), 100j), slice(*ax.get_ylim(), 100j)]
    density = gaussian_kde(xy.T, bw_method=0.30)(np.vstack([grid_x.ravel(), grid_y.ravel()]))
    density = density.reshape(grid_x.shape)
    levels = density.max() * np.array([0.14, 0.32, 0.55, 0.78, 1.01])
    ax.contourf(grid_x, grid_y, density, levels=levels, zorder=-2,
                colors=["#f1f0e7", "#eeeee3", "#e9ebde", "#e4e8db"])
    ax.contour(grid_x, grid_y, density, levels=levels[:-1], zorder=-1,
               colors="#b6beb0", linewidths=0.6)
    fig.set_facecolor(BG)
    ax.set_facecolor(BG)
    ax.set_axis_off()
    ax.set_aspect("equal", adjustable="box")
    export(fig, ax, ids, papers, args.svg)


if __name__ == "__main__":
    main()
