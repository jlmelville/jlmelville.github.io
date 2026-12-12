"""Text and links from Pandoc bibliography annotation inlines."""

from urllib.parse import urljoin

BIBLIOGRAPHY = "https://jlmelville.github.io/sneer/references.html"


def inline_text(inlines, links=None):
    parts = []
    for node in inlines:
        kind = node["t"]
        content = node.get("c")
        if kind in {"Space", "SoftBreak", "LineBreak"}:
            parts.append(" ")
        elif kind == "Str":
            parts.append(content)
        elif kind in {"Emph", "Strong"}:
            parts.append(inline_text(content, links))
        elif kind == "Quoted":
            quote, children = content
            opening, closing = ("‘", "’") if quote["t"] == "SingleQuote" else ("“", "”")
            parts.append(opening + inline_text(children, links) + closing)
        elif kind == "Code":
            parts.append(content[1])
        elif kind == "Math":
            formula = content[1]
            for word, symbol in {"alpha": "α", "beta": "β", "gamma": "γ", "theta": "θ"}.items():
                formula = formula.replace("\\" + word, symbol)
            parts.append(
                formula.replace(r"\mathbf ", "")
                .replace("\\", "")
                .replace("{", "")
                .replace("}", "")
            )
        elif kind == "Link":
            label = inline_text(content[1])
            parts.append(label)
            if links is not None:
                links.append({"label": label, "url": urljoin(BIBLIOGRAPHY, content[2][0])})
        else:
            raise ValueError(f"Unsupported bibliography inline: {kind}")
    return "".join(parts)
