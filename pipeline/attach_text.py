"""Re-attach passage text from your own copy of the novel, for local reading only.

The public release carries passage ids and SHA-1 hashes, never the text. If you
own a copy prepared like data/private/processed_novel.csv (one paragraph per row,
'CHAPTER n' heading rows), this script checks every paragraph against the
published hash and writes build/private/passages_with_text.csv, which is
git-ignored. Do not publish that file.

    python3 pipeline/attach_text.py [path/to/processed_novel.csv]
"""
from __future__ import annotations

import csv
import os
import sys
from pathlib import Path

import common
from common import BUILD, read_csv, sha1


def main() -> None:
    if len(sys.argv) > 1:
        src = Path(sys.argv[1]).expanduser().resolve()
        os.environ["PKD_DATA_DIR"] = str(src.parent)
        common.DATA = src.parent
    import segment
    segment.DATA = common.DATA
    mine = {p["id"]: p for p in segment.load_novel()}
    published = read_csv(BUILD / "novel_passages.csv")
    out, ok = [], 0
    for row in published:
        p = mine.get(row["id"])
        match = bool(p) and sha1(p["text"]) == row["sha1"]
        ok += match
        out.append({**row, "match": match, "text": p["text"] if match else ""})
    dest = BUILD / "private" / "passages_with_text.csv"
    dest.parent.mkdir(parents=True, exist_ok=True)
    with open(dest, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(out[0]))
        w.writeheader(); w.writerows(out)
    print(f"{ok}/{len(published)} paragraphs match the published hashes -> {dest}")


if __name__ == "__main__":
    main()
