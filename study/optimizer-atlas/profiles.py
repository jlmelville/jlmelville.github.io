"""Compare the nearest points in each projection with the actual inputs to the fits."""

import csv
from math import dist


def nearest(distances):
    best = min(distances.values())
    return [j for j, d in distances.items() if d == best]


def add_profiles(data, runs, directory):
    for view, opposite in (("optimizer", "problem"), ("problem", "optimizer")):
        points = data[view]
        other = data[opposite]
        with (directory / f"{view}-features.csv").open(encoding="utf-8", newline="") as f:
            reader = csv.reader(f)
            fields = next(reader)
            vectors = [list(map(float, row)) for row in reader]

        for i, (point, vector) in enumerate(zip(points, vectors, strict=True)):
            distances = {j: dist(vector, v) for j, v in enumerate(vectors) if j != i}
            # Include every nearest tie. Keep only the peers needed for either layout.
            peers = {j: [] for j in nearest(distances)}
            for layout in ("PCA", "UMAP"):
                projected = {j: dist(point[layout], points[j][layout]) for j in distances}
                for j in nearest(projected):
                    peers.setdefault(j, []).append(layout)

            point["profile"] = []
            for j, layouts in peers.items():
                distance = distances[j]
                row = {
                    "i": j,
                    "rank": 1 + sum(d < distance for d in distances.values()),
                    "distance": round(distance, 5),
                    "maps": layouts,
                }
                if distance:
                    # One coordinate with the largest contribution to squared distance.
                    # Each feature block follows the opposite catalog's order in map.R.
                    k = max(range(len(vector)), key=lambda t: abs(vector[t] - vectors[j][t]))
                    index = k % len(other)
                    field = fields[k]
                    values = []
                    for p in (point, points[j]):
                        pair = (p["id"], other[index]["id"])
                        run = runs[pair if view == "optimizer" else pair[::-1]]
                        values.append(
                            float(run[field]) if field == "returned_ginf" else int(run[field])
                        )
                    row["example"] = [index, field, *values]
                point["profile"].append(row)
