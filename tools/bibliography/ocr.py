# /// script
# dependencies = ["Pillow==12.3.0", "tesserocr==2.13.0"]
# ///
"""Make the page-aligned private text sidecar used for a scanned paper."""

import argparse
import subprocess
import tempfile
from pathlib import Path

from PIL import Image
from tesserocr import OEM, PSM, PyTessBaseAPI


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf", type=Path)
    parser.add_argument("model_dir", help="directory containing eng.traineddata")
    args = parser.parse_args()
    with (
        tempfile.TemporaryDirectory() as directory,
        PyTessBaseAPI(path=args.model_dir, lang="eng", oem=OEM.LSTM_ONLY, psm=PSM.AUTO) as reader,
    ):
        prefix = Path(directory) / "page"
        subprocess.run(["pdftoppm", "-gray", "-r", "300", args.pdf, prefix], check=True)
        pages = sorted(prefix.parent.glob("page-*.pgm"), key=lambda p: int(p.stem.split("-")[-1]))
        with args.pdf.with_suffix(".ocr.txt").open("w", encoding="utf-8", newline="") as output:
            for page in pages:
                with Image.open(page) as image:
                    reader.SetImage(image)
                    reader.SetSourceResolution(300)
                    output.write(reader.GetUTF8Text().rstrip() + "\f")
                reader.Clear()


if __name__ == "__main__":
    main()
