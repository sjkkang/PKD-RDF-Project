"""Checks on the published release. They need no source text or model."""
import json
from pathlib import Path

import pytest
from rdflib import Graph

ROOT = Path(__file__).resolve().parents[1]
REL = ROOT / "release"
PKD = "https://sjkkang.github.io/PKD-RDF-Project/ontology#"


@pytest.fixture(scope="module")
def merged():
    g = Graph()
    g.parse(REL / "pkd_merged.ttl")
    return g


def ask(g, q):
    return list(g.query("PREFIX pkd: <%s>\n%s" % (PKD, q)))


def test_ontology_parses():
    g = Graph().parse(ROOT / "ontology" / "pkd.ttl")
    assert len(g) > 100


def test_merged_graph_size_matches_stats(merged):
    stats = json.loads((REL / "analysis_stats.json").read_text())
    assert len(merged) == stats["triples_after_analysis"]


def test_analysis_present(merged):
    for cls in ("ConceptCooccurrence", "ThematicCluster", "CentralityScore"):
        n = ask(merged, f"SELECT (COUNT(*) AS ?n) WHERE {{ ?x a pkd:{cls} }}")[0][0]
        assert int(n) > 0, cls


def test_every_mention_is_complete(merged):
    missing = ask(merged, """SELECT ?m WHERE { ?m a pkd:Mention .
        FILTER NOT EXISTS { ?m pkd:subject ?s ; pkd:predicate ?p ; pkd:object ?o ;
                               pkd:evidence ?e ; pkd:reviewStatus ?r } }""")
    assert missing == []


def test_novel_graph_is_not_empty(merged):
    # The release must link characters to concepts.
    n = ask(merged, "SELECT (COUNT(*) AS ?n) WHERE { ?m a pkd:Mention }")[0][0]
    assert int(n) > 100


def test_validation_passed():
    v = json.loads((REL / "validation.json").read_text())
    assert v["shacl_conforms"] is True
    assert v["long_literals"] == []
    assert v["copyright_guard"] == []


@pytest.mark.parametrize("q", sorted(p.stem for p in (ROOT / "queries").glob("Q*.rq")))
def test_competency_query_has_rows(q):
    digest = json.loads((REL / "queries" / "digest.json").read_text())
    assert digest[q]["rows"], q


def test_no_long_text_in_published_files():
    for f in list(REL.rglob("*.ttl")) + list(REL.rglob("*.csv")) + [ROOT / "site/data/graph.json"]:
        for line in f.read_text(encoding="utf-8").splitlines():
            assert len(line) < 2000 or f.suffix == ".json", f


# ---- revision A-D (graph review, Dec 2026)

def test_mentions_record_attribution(merged):
    # A: every character link says which sentence anchored it and how the character was attributed.
    missing = ask(merged, """SELECT ?m WHERE { ?m a pkd:Mention .
        FILTER NOT EXISTS { ?m pkd:anchorSentence ?a ; pkd:attribution ?h } }""")
    assert missing == []


def test_relations_are_graded(merged):
    # Most links use the default appearsInContextOf; specific relations need a cue in the anchor window.
    rows = ask(merged, """SELECT ?p (COUNT(*) AS ?n) WHERE { ?m a pkd:Mention ; pkd:predicate ?p } GROUP BY ?p""")
    counts = {str(p).split("#")[-1]: int(n) for p, n in rows}
    assert counts.get("appearsInContextOf", 0) > sum(counts.values()) / 2


def test_concept_hierarchy(merged):
    # B: every mappable concept reaches the umbrella Posthumanism through skos:broader.
    orphans = ask(merged, """PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
        SELECT ?c WHERE { ?c pkd:mappable true .
          FILTER NOT EXISTS { ?c skos:broader+ <https://sjkkang.github.io/PKD-RDF-Project/id/concept/Posthumanism> } }""")
    assert orphans == []
    umbrella = ask(merged, """SELECT ?m WHERE { ?m a pkd:Mention ; pkd:object ?c . ?c pkd:mappable false }""")
    assert umbrella == []


def test_critical_readings(merged):
    # C: criticism is linked to characters, and readings are not typed as Mentions.
    n = ask(merged, "SELECT (COUNT(*) AS ?n) WHERE { ?r a pkd:CriticalReading ; pkd:character ?e ; pkd:concept ?c ; pkd:inWork ?w }")[0][0]
    assert int(n) > 50
    both = ask(merged, "SELECT ?r WHERE { ?r a pkd:CriticalReading , pkd:Mention }")
    assert both == []


def test_no_concept_dominates_criticism():
    # D: centred similarity spreads the criticism across concepts.
    import csv
    rows = list(csv.DictReader(open(REL / "tables" / "criticism_concept_segments.csv", encoding="utf-8")))
    from collections import Counter
    n = Counter(r["concept"] for r in rows)
    assert max(n.values()) / sum(n.values()) <= 0.25, n.most_common(3)


def test_concept_evidence_covers_every_link():
    # Each passage-concept label has its evidence row, and key terms are single words (no source phrases).
    import csv
    ev = list(csv.DictReader(open(REL / "tables" / "concept_evidence.csv", encoding="utf-8")))
    links = {(r["passage"], c) for r in csv.DictReader(open(REL / "tables" / "novel_concept_passages.csv", encoding="utf-8"))
             for c in r["concepts"].split("|")}
    assert {(r["passage"], r["concept"]) for r in ev} == links
    for r in ev:
        terms = [t.rsplit(":", 1)[0] for t in r["key_terms"].split("|") if t]
        assert len(terms) <= 5 and all(" " not in t for t in terms), r
        assert float(r["similarity"]) >= float(r["threshold"]) - 1e-6
