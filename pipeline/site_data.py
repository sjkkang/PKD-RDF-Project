"""Step 5. Write the JSON the static site reads, and copy the graph for in-browser SPARQL."""
from __future__ import annotations

import shutil
from collections import defaultdict

from common import BUILD, CONFIG, RELEASE, ROOT, read_csv, read_json, write_json

SITE = ROOT / "site" / "data"


def critic_edges() -> list[dict]:
    """Character x concept in the criticism: segments that name the character, by concept."""
    srcs = {r["id"]: r for r in read_csv(CONFIG / "sources.csv")}
    agg = defaultdict(list)
    for r in read_csv(RELEASE / "tables" / "critical_readings.csv"):
        agg[(r["entity"], r["concept"])].append({"seg": r["segment"], "src": r["source"],
                                                 "who": f"{srcs[r['source']]['author']} ({srcs[r['source']]['year']})",
                                                 "sim": float(r["similarity"])})
    return [{"s": e, "o": c, "segs": v} for (e, c), v in agg.items()]


def why() -> dict:
    """Evidence for each passage-concept label (pipeline/explain.py): no text, single key words only."""
    out = {}
    for r in read_csv(RELEASE / "tables" / "concept_evidence.csv"):
        out[f"{r['passage']}|{r['concept']}"] = {
            "sim": float(r["similarity"]), "tau": float(r["threshold"]), "mean": float(r["concept_mean"]),
            "pct": float(r["percentile"]), "n": int(r["sentences"]), "a": int(r["anchor_sentence"]),
            "asim": float(r["anchor_similarity"]),
            "terms": [[t.rsplit(":", 1)[0], float(t.rsplit(":", 1)[1])] for t in r["key_terms"].split("|") if t],
            "alt": [[t.split(":")[0], float(t.split(":")[1])] for t in r["alternatives"].split("|") if t]}
    return out


def main() -> None:
    SITE.mkdir(parents=True, exist_ok=True)
    concepts = read_csv(CONFIG / "concepts.csv")
    entities = read_csv(CONFIG / "entities.csv")
    mentions = read_csv(RELEASE / "tables" / "mentions.csv")
    events = read_csv(RELEASE / "tables" / "events.csv")
    crels = read_csv(RELEASE / "tables" / "criticism_concept_relations.csv")
    an = read_json(RELEASE / "analysis_stats.json")
    cluster_of = {lab: int(k) for k, labs in an["cluster_members"].items() for lab in labs}
    q2 = {r["conceptLabel"]: r for r in read_csv(RELEASE / "queries" / "Q2_concept_frequency.csv")}

    in_graph = {r["passage"] for r in read_csv(RELEASE / "tables" / "novel_concept_passages.csv")}
    edges = defaultdict(lambda: {"mentions": []})
    for m in mentions:
        key = (m["subject"], m["predicate"], m["concept"])
        e = edges[key]
        e.update({"s": m["subject"], "p": m["predicate"], "o": m["concept"]})
        e["mentions"].append({"id": m["mention_id"], "passage": m["passage"], "ch": int(m["chapter"]),
                              "sim": float(m["similarity"]), "cue": m["cue"], "status": m["status"],
                              "how": m.get("attribution", ""), "sent": int(m.get("anchor_sentence") or 0),
                              "score": float(m["posthuman_score"]), "rank": int(m["rank"])})
    edge_list = []
    for e in edges.values():
        e["mentions"].sort(key=lambda x: (x["ch"], x["passage"]))
        e["count"] = len(e["mentions"])
        e["maxSim"] = max(x["sim"] for x in e["mentions"])
        edge_list.append(e)

    used = {e["s"] for e in edge_list} | {p for ev in events for p in ev["participants"].split("|")}
    data = {
        "entities": [{"id": e["id"], "label": e["label"], "class": e["class"],
                      "aliases": e["aliases"].split("|")} for e in entities if e["id"] in used],
        "concepts": [{"id": c["id"], "label": c["label"], "scope": c["scope_note"],
                      "source": (f"Posthuman Glossary, '{c['glossary_entry'][:-4].strip('_').replace('_', ' ')}'"
                                 if c["glossary_entry"] else "researcher-defined (v1)"),
                      "novel": int(q2.get(c["label"], {}).get("novelMentions", 0) or 0),
                      "criticism": int(q2.get(c["label"], {}).get("criticismMentions", 0) or 0),
                      "cluster": cluster_of.get(c["label"], 0)}
                     for c in concepts],
        "edges": edge_list,
        "criticEdges": critic_edges(),
        "why": why(),
        "sha1": {r["id"]: r["sha1"] for r in read_csv(BUILD / "novel_passages.csv") if r["id"] in in_graph},
        "events": [{**ev, "chapter": int(ev["chapter"]), "start": int(ev["start"]), "end": int(ev["end"]),
                    "participants": ev["participants"].split("|")} for ev in events],
        "conceptRelations": [{**r, "segments": int(r["segments"])} for r in crels],
        "stats": {**(bs := read_json(RELEASE / "build_stats.json")),
                  "triples": {**bs["triples"], "published": an["triples_after_analysis"]}},
        "classifier": read_json(BUILD / "classifier_eval.json"),
        "validation": read_json(RELEASE / "validation.json"),
        "chapters": 22,
        "clusters": an["cluster_labels"],
        "entityCount": len(entities),
    }
    write_json(SITE / "graph.json", data)
    write_json(SITE / "queries.json", read_json(RELEASE / "queries" / "digest.json"))
    shutil.copy(RELEASE / "pkd_merged.ttl", SITE / "pkd_merged.ttl")
    print(f"site data: {len(edge_list)} edges, {len(data['entities'])} entities, {len(events)} events")


if __name__ == "__main__":
    main()
