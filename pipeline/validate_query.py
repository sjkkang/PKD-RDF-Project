"""Step 4. Validate the merged graph and run the registered queries.

* SHACL validation (shapes/pkd_shapes.ttl) with RDFS inference over the ontology.
* Copyright guard: no literal longer than 400 characters, and no 12-word run of
  the novel or of any critical source appears in any published file.
* Runs queries/Q*.rq and writes release/queries/Q*.csv plus a JSON digest the
  site reads. A query whose result changes shows up as a diff in the CSV.
"""
from __future__ import annotations

import csv
import re
import sys

from rdflib import Graph, Literal

from common import CONFIG, RELEASE, ROOT, normalize, read_csv, write_json
from segment import load_criticism, load_novel


def shacl(g: Graph) -> tuple[bool, str]:
    from pyshacl import validate
    shapes = Graph().parse(ROOT / "shapes" / "pkd_shapes.ttl")
    onto = Graph().parse(ROOT / "ontology" / "pkd.ttl")
    ok, _, text = validate(g, shacl_graph=shapes, ont_graph=onto, inference="rdfs",
                           advanced=True, allow_warnings=True)
    return ok, text


def copyright_guard(files) -> list[str]:
    problems = []
    shingles = set()
    for unit in load_novel() + load_criticism():
        w = re.sub(r"[^a-z0-9 ]", "", unit["text"].lower()).split()
        for k in range(0, max(0, len(w) - 12), 6):
            shingles.add(" ".join(w[k:k + 12]))
    for f in files:
        text = f.read_text(encoding="utf-8", errors="ignore")
        w = re.sub(r"[^a-z0-9 ]", "", text.lower()).split()
        # A published source title quoted inside another source is bibliographic, not text reuse.
        titles = [" ".join(re.sub(r"[^a-z0-9 ]", "", r["title"].lower()).split())
                  for r in read_csv(CONFIG / "sources.csv")]
        hits = sum(1 for k in range(len(w) - 12)
                   if (run := " ".join(w[k:k + 12])) in shingles and not any(run in t for t in titles))
        if hits:
            problems.append(f"{f.relative_to(ROOT)}: {hits} 12-word runs match a source text")
    return problems


def run_queries() -> dict:
    """Run every queries/Q*.rq with Oxigraph, the engine the site uses in the browser."""
    import pyoxigraph as ox
    store = ox.Store()
    store.load(path=str(RELEASE / "pkd_merged.ttl"), format=ox.RdfFormat.TURTLE)
    out_dir = RELEASE / "queries"
    out_dir.mkdir(parents=True, exist_ok=True)
    digest = {}
    def cell(t) -> str:
        if t is None:
            return ""
        v = t.value
        return v.split("#")[-1] if isinstance(t, ox.NamedNode) and "ontology#" in v else v
    for q in sorted((ROOT / "queries").glob("Q*.rq"), key=lambda p: int(p.stem[1:].split("_")[0])):
        text = q.read_text(encoding="utf-8")
        res = store.query(text)
        cols = [v.value for v in res.variables]
        rows = [{c: cell(r[c]) for c in cols} for r in res]
        with open(out_dir / f"{q.stem}.csv", "w", encoding="utf-8", newline="") as f:
            w = csv.DictWriter(f, fieldnames=cols)
            w.writeheader(); w.writerows(rows)
        title = next((l[2:].strip() for l in text.splitlines() if l.startswith("# Q")), q.stem)
        notes = [l[2:].strip() for l in text.splitlines()[1:] if l.startswith("# ")]
        digest[q.stem] = {"title": title, "notes": notes, "sparql": text, "columns": cols, "rows": rows}
        print(f"{q.stem}: {len(rows)} rows")
    return digest


def main() -> None:
    g = Graph().parse(RELEASE / "pkd_merged.ttl")
    ok, report = shacl(g)
    (RELEASE / "shacl_report.txt").write_text(report, encoding="utf-8")
    print("SHACL conforms:", ok)
    published = [p for p in RELEASE.rglob("*") if p.is_file() and p.suffix in (".ttl", ".csv", ".json", ".txt")]
    long_literals = [str(o)[:60] for s, p, o in g if isinstance(o, Literal) and len(str(o)) > 400
                     and not str(s).endswith("/ontology")]  # the ontology's own description is ours
    problems = copyright_guard(published)
    print("long literals:", len(long_literals), "| copyright guard:", problems or "clean")
    digest = run_queries()
    write_json(RELEASE / "queries" / "digest.json", digest)
    write_json(RELEASE / "validation.json", {"shacl_conforms": ok, "long_literals": long_literals,
                                             "copyright_guard": problems})
    if not ok or problems or long_literals:
        sys.exit(1)


if __name__ == "__main__":
    main()
