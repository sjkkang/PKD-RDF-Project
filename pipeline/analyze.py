"""Step 3b. Network analyses of the paper's section IV, stored in the graph.

The paper (section IV) sets out to show "which other concepts tend to co-occur",
"how certain characters, typically less well-studied, might serve as key bridges
connecting apparently unrelated thematic clusters", and the clusters of its
Gephi figure. This step computes them from the merged graph and adds them back
to it as RDF, so that they can be queried like everything else:

* pkd:ConceptCooccurrence  concept pairs sharing a novel passage or a critical
                           segment, with count and lift (observed / expected)
* pkd:ThematicCluster      Louvain communities of the concept co-occurrence network
* pkd:CentralityScore      per entity: degree, betweenness in the entity-concept
                           network, and how many thematic clusters it reaches

It also writes release/pkd_network.gexf for Gephi.
"""
from __future__ import annotations

import itertools
import math
from collections import Counter, defaultdict

import networkx as nx
from rdflib import RDF, RDFS, XSD, Graph, Literal, URIRef
from rdflib.namespace import PROV

from common import ID, PKD, RELEASE, SEED, write_json

P = lambda n: URIRef(PKD + n)
I = lambda n: URIRef(ID + n)
NOVEL = I("work/DADoES")
CHAR_CLASSES = {P("Human"), P("Android"), P("Figure")}
ANALYSIS = [P(n) for n in ("ConceptCooccurrence", "ThematicCluster", "CentralityScore")]


def dec(x: float) -> Literal:
    return Literal(f"{x:.4f}", datatype=XSD.decimal)


def label(g: Graph, node) -> str:
    return str(g.value(node, RDFS.label) or str(node).rsplit("/", 1)[-1])


def strip_previous(g: Graph) -> None:
    old = {s for cls in ANALYSIS for s in g.subjects(RDF.type, cls)} | {I("activity/analysis-v1.1")}
    for s in old:
        g.remove((s, None, None))
    g.remove((None, P("inCluster"), None))


def unit_concepts(g: Graph) -> tuple[dict, dict]:
    """Concept sets per novel passage and per critical segment."""
    novel, crit = defaultdict(set), defaultdict(set)
    for cm in g.subjects(RDF.type, P("ConceptMention")):
        unit, concept = g.value(cm, P("evidence")), g.value(cm, P("concept"))
        (novel if g.value(unit, P("inWork")) == NOVEL else crit)[unit].add(concept)
    return novel, crit


def cooccurrence(units: dict) -> tuple[Counter, Counter, int]:
    single, pairs = Counter(), Counter()
    for cs in units.values():
        single.update(cs)
        pairs.update(tuple(sorted(p)) for p in itertools.combinations(cs, 2))
    return single, pairs, len(units)


def main() -> None:
    path = RELEASE / "pkd_merged.ttl"
    g = Graph().parse(path)
    strip_previous(g)
    act = I("activity/analysis-v1.1")
    g.add((act, RDF.type, PROV.Activity))
    g.add((act, RDFS.label, Literal("v1.1 network analysis (co-occurrence, Louvain clusters, centrality)")))

    # 1. concept co-occurrence in each corpus
    novel_units, crit_units = unit_concepts(g)
    concept_net = nx.Graph()
    n_cooc = 0
    for corpus, units in (("novel", novel_units), ("criticism", crit_units)):
        single, pairs, n = cooccurrence(units)
        for (a, b), k in pairs.items():
            if k < 2:
                continue
            lift = k * n / (single[a] * single[b])
            node = I(f"analysis/cooccurrence/{corpus}/{str(a).rsplit('/', 1)[-1]}--{str(b).rsplit('/', 1)[-1]}")
            for t in ((RDF.type, P("ConceptCooccurrence")), (P("conceptA"), a), (P("conceptB"), b),
                      (P("corpus"), Literal(corpus)), (P("count"), Literal(k)), (P("lift"), dec(lift)),
                      (PROV.wasGeneratedBy, act)):
                g.add((node, *t))
            n_cooc += 1
            # cosine-normalised weight, summed over the two corpora
            w = k / math.sqrt(single[a] * single[b])
            prev = concept_net.get_edge_data(a, b, {"weight": 0.0})["weight"]
            concept_net.add_edge(a, b, weight=prev + w)

    # 2. thematic clusters
    for c in g.subjects(RDF.type, P("Concept")):
        if g.value(c, P("mappable")) is not None and not g.value(c, P("mappable")).toPython():
            if c in concept_net:
                concept_net.remove_node(c)
            continue  # umbrella concepts are reached through skos:broader, not clustered
        concept_net.add_node(c)
    comms = nx.community.louvain_communities(concept_net, weight="weight", seed=SEED, resolution=1.0)
    comms = sorted(comms, key=lambda c: (-len(c), sorted(map(str, c))))
    cluster_of, cluster_labels = {}, {}
    novel_freq = Counter(c for cs in novel_units.values() for c in cs)
    for k, members in enumerate(comms, 1):
        node = I(f"analysis/cluster/{k}")
        lead = sorted(members, key=lambda c: -novel_freq[c])[:2]
        g.add((node, RDF.type, P("ThematicCluster")))
        cluster_labels[k] = f"Cluster {k}: " + " / ".join(label(g, c) for c in lead)
        g.add((node, RDFS.label, Literal(cluster_labels[k])))
        g.add((node, P("size"), Literal(len(members))))
        g.add((node, PROV.wasGeneratedBy, act))
        for c in members:
            g.add((c, P("inCluster"), node))
            cluster_of[c] = k

    # 3. entity-concept network and bridge characters
    bip = nx.Graph()
    for m in g.subjects(RDF.type, P("Mention")):
        if g.value(m, P("reviewStatus")) == P("rejected"):
            continue
        s, o = g.value(m, P("subject")), g.value(m, P("object"))
        w = bip.get_edge_data(s, o, {"weight": 0})["weight"]
        bip.add_edge(s, o, weight=w + 1)
    # distance = 1 / weight, so frequent links are short
    for _, _, d in bip.edges(data=True):
        d["dist"] = 1.0 / d["weight"]
    btw = nx.betweenness_centrality(bip, weight="dist", normalized=True)
    entities = [n for n in bip if (n, RDF.type, P("Concept")) not in g]
    for e in entities:
        node = I(f"analysis/centrality/{str(e).rsplit('/', 1)[-1]}")
        reach = {cluster_of.get(c) for c in bip[e] if c in cluster_of}
        for t in ((RDF.type, P("CentralityScore")), (P("about"), e), (P("degree"), Literal(bip.degree(e))),
                  (P("mentionCount"), Literal(sum(d["weight"] for d in bip[e].values()))),
                  (P("betweenness"), dec(btw[e])), (P("clusterSpan"), Literal(len(reach))),
                  (PROV.wasGeneratedBy, act)):
            g.add((node, *t))

    g.serialize(path, format="turtle")

    # 4. Gephi export: entities and concepts, edges weighted by mention count
    gx = nx.Graph()
    for n in bip:
        is_concept = n in cluster_of or (n, RDF.type, P("Concept")) in g
        kind = "Concept" if is_concept else next((label(g, c) for c in g.objects(n, RDF.type) if c in CHAR_CLASSES),
                                                 "Other entity")
        gx.add_node(str(n).rsplit("/", 1)[-1], label=label(g, n), kind=kind,
                    cluster=cluster_of.get(n, 0), betweenness=round(btw.get(n, 0.0), 4))
    for a, b, d in bip.edges(data=True):
        gx.add_edge(str(a).rsplit("/", 1)[-1], str(b).rsplit("/", 1)[-1], weight=d["weight"])
    nx.write_gexf(gx, RELEASE / "pkd_network.gexf")

    stats = {"cooccurrence_pairs": n_cooc, "clusters": len(comms),
             "cluster_members": {k: sorted(label(g, c) for c in m) for k, m in enumerate(comms, 1)},
             "cluster_labels": cluster_labels,
             "entities_scored": len(entities), "triples_after_analysis": len(g)}
    write_json(RELEASE / "analysis_stats.json", stats)
    print(f"analysis: {n_cooc} co-occurrence pairs, {len(comms)} clusters, {len(entities)} entities scored; "
          f"merged graph now {len(g)} triples")


if __name__ == "__main__":
    main()
