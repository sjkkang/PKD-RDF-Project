"""Step 1. Segment the novel and the critical sources into addressable units.

Novel: one unit per paragraph, numbered within its chapter (ch01-p001 ...),
from data/private/processed_novel.csv (one paragraph per row, 'CHAPTER n' rows).
Criticism: the source files are prepared as single-line, normalised texts, so
each is cut into consecutive 200-word windows (seg0001 ...).

Only identifiers, counts and SHA-1 hashes are written to build/; the text
stays in PKD_DATA_DIR.
"""
from __future__ import annotations

import csv
import re

from common import BUILD, CONFIG, DATA, normalize, read_csv, sha1, write_csv

WINDOW = 200


def load_novel() -> list[dict]:
    path = DATA / "processed_novel.csv"
    with open(path, encoding="utf-8-sig", newline="") as f:
        rows = [r[0] for r in csv.reader(f) if r]
    rows = rows[1:] if rows and rows[0].strip().lower() == "paragraph" else rows
    out, chapter, para = [], 0, 0
    for raw in rows:
        text = normalize(raw.replace('""', '"').strip('"'))
        m = re.match(r"CHAPTER\s+(\d+)\s*", text)
        if m:  # a heading row; in one row (ch. 16) the first paragraph follows it
            chapter, para = int(m.group(1)), 0
            text = text[m.end():]
        if not text or chapter == 0:
            continue
        para += 1
        out.append({"id": f"ch{chapter:02d}-p{para:03d}", "chapter": chapter,
                    "paragraph": para, "text": text})
    return out


def load_criticism() -> list[dict]:
    out = []
    for src in read_csv(CONFIG / "sources.csv"):
        path = DATA / "processed" / src["file"]
        words = normalize(path.read_text(encoding="utf-8", errors="ignore")).split(" ")
        for k in range(0, len(words), WINDOW):
            chunk = " ".join(words[k:k + WINDOW])
            n = k // WINDOW + 1
            out.append({"id": f"{src['id']}-seg{n:04d}", "source": src["id"], "segment": n,
                        "word_start": k, "text": chunk})
    return out


def main() -> None:
    novel = load_novel()
    write_csv(BUILD / "novel_passages.csv",
              [{"id": p["id"], "chapter": p["chapter"], "paragraph": p["paragraph"],
                "words": len(p["text"].split()), "sha1": sha1(p["text"])} for p in novel])
    crit = load_criticism()
    write_csv(BUILD / "criticism_segments.csv",
              [{"id": s["id"], "source": s["source"], "segment": s["segment"],
                "word_start": s["word_start"], "words": len(s["text"].split()),
                "sha1": sha1(s["text"])} for s in crit])
    chapters = sorted({p["chapter"] for p in novel})
    print(f"novel: {len(novel)} paragraphs in {len(chapters)} chapters; "
          f"criticism: {len(crit)} segments from {len({s['source'] for s in crit})} sources")


if __name__ == "__main__":
    main()
