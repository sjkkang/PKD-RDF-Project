"""Step 3. Build the novel graph, the criticism graph and the merged graph.

Implements the method of Kang (2025), section III, as one runnable step:
  passage -> relevance score -> concept mapping by cosine similarity to concept
  definitions -> character/animal/place recognition -> predicate from the paper's cue
  lexicon -> reified pkd:Mention with evidence, score and cue -> direct triple.
Adds the structure that the paper's queries use: typed entities with merged
name variants, events (pkd:involvedIn), passage coordinates, review status.

Design choices of v1.1, each described in docs/REPRODUCIBILITY.md:
  * similarity threshold calibrated on the negative training set (99th percentile
    of the best concept similarity of the GPT-generated non-posthuman sentences),
    so that a passage can also have no concept;
  * concept definitions = researcher scope note + Posthuman Glossary entry
    (the glossary text is used for embedding only and is not published);
  * name variants merged through config/entities.csv instead of spaCy NER;
  * the classifier score is kept on every passage (pkd:posthumanScore) and
    pkd:isPosthumanRelevant marks passages the classifier accepts, but a passage
    enters the graph when a concept passes the threshold, because the refit
    classifier alone accepts only 43 of 1,526 paragraphs (see build/classifier_eval.json).
"""
from __future__ import annotations

import os
import re
from collections import Counter, defaultdict

import numpy as np
from rdflib import RDF, RDFS, XSD, Graph, Literal, Namespace, URIRef
from rdflib.namespace import DCTERMS, OWL, PROV, SKOS

from common import (BUILD, CONFIG, DATA, ID, PKD, RELEASE, ROOT, Embedder, normalize,
                    read_csv, write_csv, write_json)
from segment import load_criticism, load_novel

P = Namespace(PKD)
I = Namespace(ID)
MIN_WORDS = int(os.environ.get("PKD_MIN_WORDS", "8"))
TOP_K = int(os.environ.get("PKD_TOP_K", "2"))
EVENT_WINDOW = 3

EVENT_RULES = [
    ("EmpathyTest", re.compile(r"Voigt|Boneli|\bthe test\b|\btesting\b|\bbone marrow\b", re.I), None),
    ("Retirement", re.compile(r"\bretir(e|ed|ing|ement)\b", re.I), "Android"),
    ("Fusion", re.compile(r"empathy box|\bfusion\b|\bfused?\b|\bhandles\b", re.I), None),
    ("AnimalCare", re.compile(r"\b(buy|bought|feed|fed|vet|pet hospital|price|Sidney|payment|"
                              r"care for|took care|cage|grazing)\b", re.I), "Animal"),
    ("Revelation", re.compile(r"\b(is|was|are|were|you're|she's|he's|I'm) an? (android|andy)\b|"
                              r"\bfake\b|\bswindle\b|\bnot human\b", re.I), None),
]


# --------------------------------------------------------------- loaders

def glossary_text(entry: str) -> str | None:
    if not entry:
        return None
    gdir = DATA / "glossary_terms"
    hits = [p for p in gdir.iterdir() if p.name == entry or p.name.endswith("\n" + entry)]
    return normalize(hits[0].read_text(encoding="utf-8", errors="ignore"))[:2000] if hits else None


def concept_vectors(emb: Embedder, concepts: list[dict]) -> np.ndarray:
    notes = emb.encode([f"{c['label']}. {c['scope_note']}" for c in concepts])
    vecs = []
    for c, v in zip(concepts, notes):
        g = glossary_text(c["glossary_entry"])
        if g:
            gv = emb.encode([g])[0]
            v = v + gv
        vecs.append(v / np.linalg.norm(v))
    return np.array(vecs, dtype=np.float32)


def entity_matchers(entities: list[dict]):
    pairs = []
    for e in entities:
        for a in e["aliases"].split("|"):
            pairs.append((a.strip(), e["id"]))
    pairs.sort(key=lambda x: -len(x[0]))
    rx = re.compile(r"\b(" + "|".join(re.escape(a) for a, _ in pairs) + r")(?:'s)?\b")
    lookup = {a: i for a, i in pairs}

    def find(text: str) -> list[str]:
        found = []
        for m in rx.finditer(text):
            eid = lookup[m.group(1)]
            if eid not in found:
                found.append(eid)
        return found
    return find


def cue_lexicon() -> list[tuple[str, re.Pattern]]:
    return [(r["predicate"], re.compile(r"\b(" + r["cues"] + r")\w*", re.I))
            for r in read_csv(CONFIG / "cues.csv")]


def review_decisions() -> dict[str, str]:
    path = ROOT / "review" / "decisions.csv"
    if not path.exists():
        return {}
    return {r["mention_id"]: r["decision"].strip().lower() for r in read_csv(path)
            if r.get("decision", "").strip().lower() in ("accepted", "rejected")}


TAU_QUANTILE = float(os.environ.get("PKD_TAU_QUANTILE", "0.99"))


def threshold(concept_vecs: np.ndarray) -> float:
    """Similarity a generic, non-posthuman sentence reaches only 1% of the time (any concept)."""
    X = np.load(BUILD / "emb_training.npy")
    lab = np.array([int(r["label"]) for r in read_csv(BUILD / "training_index.csv")])
    return float(np.quantile((X[lab == 0] @ concept_vecs.T).max(1), TAU_QUANTILE))


def concept_thresholds(concept_vecs: np.ndarray, concepts: list[dict], tau: float) -> np.ndarray:
    """Per-concept threshold: the same percentile, taken for each concept's own column, and never
    below the global tau. A concept whose definition sits close to generic prose (a broad one)
    must clear a higher bar. Umbrella concepts (mappable = no) are never mapped directly; they
    are reached through skos:broader."""
    X = np.load(BUILD / "emb_training.npy")
    lab = np.array([int(r["label"]) for r in read_csv(BUILD / "training_index.csv")])
    per = np.quantile(X[lab == 0] @ concept_vecs.T, TAU_QUANTILE, axis=0)
    t = np.maximum(per, tau)
    for j, c in enumerate(concepts):
        if c.get("mappable", "yes") == "no":
            t[j] = np.inf
    return t


SENT_RX = re.compile(r"(?<=[.!?])[\"\u201d\u2019']?\s+(?=[\"\u201c\u2018'A-Z])")
PRONOUN_RX = re.compile(r"\b(he|she|him|her|his|hers|himself|herself)\b", re.I)
WINDOW = int(os.environ.get("PKD_ATTR_WINDOW", "1"))


def centred(S: np.ndarray) -> np.ndarray:
    """Similarity minus the concept's mean similarity over the corpus. A unit is mapped to the
    concepts it is *unusually* close to, so a broad concept whose definition resembles all of
    the corpus (in the criticism: Feminist Posthumanism, Posthuman Ethics) no longer absorbs it.
    The absolute threshold still applies."""
    return S - S.mean(axis=0, keepdims=True)


def sentences(text: str) -> list[str]:
    return [x for x in SENT_RX.split(text) if x.strip()]


# --------------------------------------------------------------- graph helpers

def new_graph() -> Graph:
    g = Graph()
    for k, v in {"pkd": P, "id": I, "skos": SKOS, "prov": PROV, "dct": DCTERMS, "owl": OWL}.items():
        g.bind(k, v)
    return g


def dec(x: float) -> Literal:
    return Literal(f"{x:.4f}", datatype=XSD.decimal)


def add_concepts(g: Graph, concepts: list[dict]) -> None:
    scheme = I["concepts"]
    g.add((scheme, RDF.type, SKOS.ConceptScheme))
    g.add((scheme, RDFS.label, Literal("Posthumanist concepts used in Kang (2025)", lang="en")))
    for c in concepts:
        u = I["concept/" + c["id"]]
        g.add((u, RDF.type, P.Concept))
        g.add((u, RDF.type, SKOS.Concept))
        g.add((u, SKOS.inScheme, scheme))
        g.add((u, SKOS.prefLabel, Literal(c["label"], lang="en")))
        g.add((u, RDFS.label, Literal(c["label"], lang="en")))
        g.add((u, SKOS.scopeNote, Literal(c["scope_note"], lang="en")))
        src = (f"Braidotti and Hlavajova (eds.), Posthuman Glossary (2018), entry '{c['glossary_entry'][:-4].strip('_').replace('_', ' ')}'"
               if c["glossary_entry"] else "researcher-defined (v1)")
        g.add((u, P.definitionSource, Literal(src)))
        g.add((u, P.mappable, Literal(c.get("mappable", "yes") != "no")))
        if c.get("broader"):
            g.add((u, SKOS.broader, I["concept/" + c["broader"]]))
            g.add((I["concept/" + c["broader"]], SKOS.narrower, u))
        else:
            g.add((scheme, SKOS.hasTopConcept, u))


def add_entities(g: Graph, entities: list[dict]) -> None:
    for e in entities:
        u = I["entity/" + e["id"]]
        g.add((u, RDF.type, P[e["class"]]))
        g.add((u, RDFS.label, Literal(e["label"], lang="en")))
        for a in e["aliases"].split("|"):
            g.add((u, P.alias, Literal(a)))


# --------------------------------------------------------------- novel

CHARS = ("Human", "Android", "Figure")


def build_novel(concepts, cvecs, taus, entities, emb_model):
    g = new_graph()
    novel_uri = I["work/DADoES"]
    g.add((novel_uri, RDF.type, P.Novel))
    g.add((novel_uri, DCTERMS.title, Literal("Do Androids Dream of Electric Sheep?", lang="en")))
    g.add((novel_uri, DCTERMS.creator, Literal("Philip K. Dick")))
    g.add((novel_uri, DCTERMS.date, Literal("1968", datatype=XSD.gYear)))
    add_concepts(g, concepts)
    add_entities(g, entities)
    eclass = {e["id"]: e["class"] for e in entities}
    find = entity_matchers(entities)
    cues = cue_lexicon()
    decisions = review_decisions()

    passages = load_novel()
    emb = np.load(BUILD / "emb_novel.npy")
    scores = {r["id"]: float(r["posthuman_score"]) for r in read_csv(BUILD / "novel_scores.csv")}
    S = emb @ cvecs.T
    C = centred(S)

    mention_rows, passage_rows, event_hits = [], [], defaultdict(list)
    for idx, p in enumerate(passages):
        pu = I["passage/" + p["id"]]
        ch = I[f"chapter/{p['chapter']:02d}"]
        g.add((ch, RDF.type, P.Chapter))
        g.add((ch, P.chapterNumber, Literal(p["chapter"])))
        g.add((ch, P.inWork, novel_uri))
        g.add((pu, RDF.type, P.Passage))
        g.add((pu, P.inWork, novel_uri))
        g.add((pu, P.inChapter, ch))
        g.add((pu, P.paragraphNumber, Literal(p["paragraph"])))
        g.add((pu, P.wordCount, Literal(len(p["text"].split()))))
        from common import sha1
        g.add((pu, P.textSha1, Literal(sha1(p["text"]))))
        g.add((pu, P.posthumanScore, dec(scores[p["id"]])))
        g.add((pu, P.isPosthumanRelevant, Literal(scores[p["id"]] >= 0.5)))

        ents = find(p["text"])
        for e in ents:
            g.add((I["entity/" + e], P.appearsIn, pu))
        for etype, rx, need in EVENT_RULES:
            if rx.search(p["text"]):
                kinds = {eclass[e] for e in ents}
                if need == "Android" and "Android" not in kinds:
                    continue
                if need == "Animal" and not kinds & {"RealAnimal", "ElectricAnimal"}:
                    continue
                actors = [e for e in ents if eclass[e] != "Place"]
                if actors:
                    event_hits[etype].append((p, actors))

        if len(p["text"].split()) < MIN_WORDS:
            continue
        order = [j for j in np.argsort(-C[idx]) if S[idx, j] >= taus[j] and C[idx, j] > 0][:TOP_K]
        chosen = [(int(j), float(S[idx, j])) for j in order]
        if not chosen:
            continue
        passage_rows.append({"passage": p["id"], "chapter": p["chapter"],
                             "concepts": "|".join(concepts[j]["id"] for j, _ in chosen),
                             "max_similarity": round(chosen[0][1], 4),
                             "posthuman_score": scores[p["id"]], "entities": "|".join(ents)})
        sents = sentences(p["text"]) if ents else []
        named = [find(x) for x in sents]
        svec = emb_model.encode(sents) if len(sents) > 1 else None
        for rank, (j, sim) in enumerate(chosen, 1):
            cu = I["concept/" + concepts[j]["id"]]
            g.add((cu, P.isMentionedIn, pu))
            cm = I[f"cmention/{p['id']}/{concepts[j]['id']}"]
            g.add((cm, RDF.type, P.ConceptMention))
            g.add((cm, P.concept, cu))
            g.add((cm, P.evidence, pu))
            g.add((cm, P.similarity, dec(sim)))
            g.add((cm, P.rank, Literal(rank)))
            if not ents:
                continue
            # Attribution: the concept belongs to the sentence that is closest to its definition
            # (the anchor). An entity is linked if it is named in the anchor or within WINDOW
            # sentences of it; if the anchor names no one but uses a personal pronoun, the
            # character named last before it takes the link. A paragraph naming one entity
            # links it directly.
            if svec is None:
                anchor, who = 0, {e: "sole sentence" for e in ents}
            else:
                ssim = svec @ cvecs[j]
                anchor = int(np.argmax(ssim))
                who = {}
                for k in range(max(0, anchor - WINDOW), min(len(sents), anchor + WINDOW + 1)):
                    for e in named[k]:
                        who.setdefault(e, "anchor sentence" if k == anchor else "adjacent sentence")
                if not any(eclass[e] in CHARS for e in who) and PRONOUN_RX.search(sents[anchor]):
                    for k in range(anchor - 1, -1, -1):
                        prev = [e for e in named[k] if eclass[e] in CHARS]
                        if prev:
                            who.setdefault(prev[-1], "pronoun, last named before anchor")
                            break
                if len(ents) == 1:
                    who.setdefault(ents[0], "only entity in paragraph")
            window_text = " ".join(sents[max(0, anchor - WINDOW):anchor + WINDOW + 1]) if sents else p["text"]
            cue_hit = next(((pred, m.group(0).lower()) for pred, rx in cues
                            for m in [rx.search(window_text)] if m), None)
            for e, how in who.items():
                cls = eclass[e]
                if cls in CHARS:
                    pred, cue = cue_hit if cue_hit else ("appearsInContextOf", "")
                elif cls in ("RealAnimal", "ElectricAnimal"):
                    pred, cue = "symbolizes", ""
                elif cls == "Place":
                    pred, cue = "contextualizes", ""
                else:
                    pred, cue = "appearsInContextOf", ""
                mid = f"{p['id']}/{e}/{concepts[j]['id']}"
                mu = I["mention/" + mid]
                status = decisions.get(mid, "machine")
                g.add((mu, RDF.type, P.Mention))
                g.add((mu, P.subject, I["entity/" + e]))
                g.add((mu, P.predicate, P[pred]))
                g.add((mu, P.object, cu))
                g.add((mu, P.evidence, pu))
                g.add((mu, P.similarity, dec(sim)))
                g.add((mu, P.rank, Literal(rank)))
                g.add((mu, P.cue, Literal(cue)))
                g.add((mu, P.anchorSentence, Literal(anchor + 1)))
                g.add((mu, P.attribution, Literal(how)))
                g.add((mu, P.reviewStatus, P[status]))
                g.add((mu, PROV.wasGeneratedBy, I["activity/build-v1.1"]))
                if status != "rejected":
                    g.add((I["entity/" + e], P[pred], cu))
                mention_rows.append({"mention_id": mid, "chapter": p["chapter"], "passage": p["id"],
                                     "subject": e, "class": cls, "predicate": pred,
                                     "concept": concepts[j]["id"], "similarity": round(sim, 4),
                                     "rank": rank, "cue": cue, "posthuman_score": scores[p["id"]],
                                     "status": status, "anchor_sentence": anchor + 1, "attribution": how})

    # events: merge hits of one type that fall within EVENT_WINDOW paragraphs of each other
    event_rows = []
    for etype, hits in event_hits.items():
        groups = []
        for p, ents in hits:
            last = groups[-1] if groups else None
            if last and last["chapter"] == p["chapter"] and p["paragraph"] - last["end"] <= EVENT_WINDOW:
                last["end"] = p["paragraph"]; last["passages"].append(p["id"])
                last["ents"].update(ents)
            else:
                groups.append({"chapter": p["chapter"], "start": p["paragraph"], "end": p["paragraph"],
                               "passages": [p["id"]], "ents": Counter(ents)})
        for n, gr in enumerate(groups, 1):
            eid = f"{etype}_ch{gr['chapter']:02d}_p{gr['start']:03d}"
            eu = I["event/" + eid]
            parts = [e for e, _ in gr["ents"].most_common()]
            label = f"{etype} ch.{gr['chapter']} ¶{gr['start']}-{gr['end']}: " + ", ".join(
                next(x["label"] for x in entities if x["id"] == e) for e in parts[:4])
            g.add((eu, RDF.type, P[etype]))
            g.add((eu, RDFS.label, Literal(label, lang="en")))
            g.add((eu, P.occursInChapter, I[f"chapter/{gr['chapter']:02d}"]))
            g.add((eu, P.reviewStatus, P.machine))
            for pid in gr["passages"]:
                g.add((eu, P.evidence, I["passage/" + pid]))
            for e in parts:
                g.add((eu, P.participant, I["entity/" + e]))
                g.add((I["entity/" + e], P.involvedIn, eu))
            event_rows.append({"event": eid, "type": etype, "chapter": gr["chapter"],
                               "start": gr["start"], "end": gr["end"], "participants": "|".join(parts),
                               "label": label})
    return g, mention_rows, passage_rows, event_rows


# --------------------------------------------------------------- criticism

CRIT_CUES = [("criticizes", re.compile(r"\b(criticiz|critiqu|challeng|reject|oppos)\w*", re.I)),
             ("extends", re.compile(r"\b(extend|expand|develop|build on|builds on)\w*", re.I))]


def build_criticism(concepts, cvecs, taus, entities):
    g = new_graph()
    add_concepts(g, concepts)
    sources = read_csv(CONFIG / "sources.csv")
    for s in sources:
        u = I["source/" + s["id"]]
        g.add((u, RDF.type, P.CriticalSource))
        g.add((u, DCTERMS.title, Literal(s["title"])))
        g.add((u, DCTERMS.creator, Literal(s["author"])))
        if s["year"]:
            g.add((u, DCTERMS.date, Literal(s["year"], datatype=XSD.gYear)))
        g.add((u, DCTERMS.type, Literal(s["kind"])))
        if s.get("venue"):
            g.add((u, DCTERMS.isPartOf, Literal(s["venue"])))
        if s.get("doi"):
            g.add((u, DCTERMS.identifier, Literal("https://doi.org/" + s["doi"], datatype=XSD.anyURI)))
        if s.get("url"):
            g.add((u, DCTERMS.source, Literal(s["url"], datatype=XSD.anyURI)))
    segs = load_criticism()
    S = np.load(BUILD / "emb_criticism.npy") @ cvecs.T
    C = centred(S)
    # character names in the (lower-cased) criticism text; aliases shorter than 4 letters are skipped
    # In the eight essays on the novel any alias of 4+ letters counts; in the theory books only full
    # names do (a bare "Pris" or "Buster" there is French or Buster Keaton, not the character).
    def alias_rx(full_only):
        return [(re.compile(r"\b" + re.escape(a.strip().lower()) + r"\b"), e["id"])
                for e in entities if e["class"] in CHARS for a in e["aliases"].split("|")
                if len(a.strip()) >= 4 and (" " in a.strip() or not full_only)]
    alias_essay, alias_theory = alias_rx(False), alias_rx(True)
    kind = {r["id"]: r["kind"] for r in sources}
    readings, reading_rows = Counter(), []
    counts = Counter()
    pair = Counter()
    rows = []
    for idx, s in enumerate(segs):
        order = [j for j in np.argsort(-C[idx]) if S[idx, j] >= taus[j] and C[idx, j] > 0][:TOP_K]
        chosen = [(int(j), float(S[idx, j])) for j in order]
        if not chosen:
            continue
        su = I["segment/" + s["id"]]
        g.add((su, RDF.type, P.Passage))
        g.add((su, P.inWork, I["source/" + s["source"]]))
        g.add((su, P.paragraphNumber, Literal(s["segment"])))
        g.add((su, P.wordCount, Literal(len(s["text"].split()))))
        for rank, (j, sim) in enumerate(chosen, 1):
            cu = I["concept/" + concepts[j]["id"]]
            g.add((cu, P.isMentionedIn, su))
            cm = I[f"cmention/{s['id']}/{concepts[j]['id']}"]
            g.add((cm, RDF.type, P.ConceptMention))
            g.add((cm, P.concept, cu)); g.add((cm, P.evidence, su))
            g.add((cm, P.similarity, dec(sim))); g.add((cm, P.rank, Literal(rank)))
            counts[(s["source"], concepts[j]["id"])] += 1
            rows.append({"segment": s["id"], "source": s["source"], "concept": concepts[j]["id"],
                         "similarity": round(sim, 4), "rank": rank})
        low = s["text"].lower()
        char_alias = alias_essay if kind[s["source"]] == "novel-criticism" else alias_theory
        chars_here = sorted({eid for rx, eid in char_alias if rx.search(low)})
        for e in chars_here:
            g.add((I["entity/" + e], P.discussedIn, su))
            for rank, (j, sim) in enumerate(chosen, 1):
                readings[(s["source"], e, concepts[j]["id"])] += 1
                reading_rows.append({"segment": s["id"], "source": s["source"], "entity": e,
                                     "concept": concepts[j]["id"], "similarity": round(sim, 4), "rank": rank})
        if len(chosen) == 2:
            a, b = concepts[chosen[0][0]]["id"], concepts[chosen[1][0]]["id"]
            rel = next((r for r, rx in CRIT_CUES if rx.search(s["text"])), "relatedTo")
            if rel == "relatedTo":  # symmetric: one canonical order
                a, b = sorted((a, b))
            pair[(a, rel, b)] += 1
    rel_rows = []
    for (a, rel, b), n in pair.items():
        if a == b:
            continue
        r = I[f"crel/{a}/{rel}/{b}"]
        g.add((r, RDF.type, RDF.Statement))
        g.add((r, RDF.subject, I["concept/" + a])); g.add((r, RDF.predicate, P[rel]))
        g.add((r, RDF.object, I["concept/" + b])); g.add((r, P.weight, Literal(n)))
        if n >= 2:
            g.add((I["concept/" + a], P[rel], I["concept/" + b]))
        rel_rows.append({"concept1": a, "relation": rel, "concept2": b, "segments": n})
    # one CriticalReading per (source, character, concept): how a critic discusses a character
    for (src, e, c), n in readings.items():
        r = I[f"reading/{src}/{e}/{c}"]
        g.add((r, RDF.type, P.CriticalReading))
        g.add((r, P.inWork, I["source/" + src]))
        g.add((r, P.character, I["entity/" + e]))
        g.add((r, P.concept, I["concept/" + c]))
        g.add((r, P.weight, Literal(n)))
        g.add((r, PROV.wasGeneratedBy, I["activity/build-v1.1"]))
    return g, rows, sorted(rel_rows, key=lambda r: -r["segments"]), reading_rows


def main() -> None:
    concepts = read_csv(CONFIG / "concepts.csv")
    entities = read_csv(CONFIG / "entities.csv")
    emb = Embedder()
    cvecs = concept_vectors(emb, concepts)
    tau = threshold(cvecs)
    taus = concept_thresholds(cvecs, concepts, tau)

    novel, mentions, prows, events = build_novel(concepts, cvecs, taus, entities, emb)
    crit, crows, crels, readings = build_criticism(concepts, cvecs, taus, entities)

    onto = Graph().parse(ROOT / "ontology" / "pkd.ttl")
    act = new_graph()
    a = I["activity/build-v1.1"]
    act.add((a, RDF.type, PROV.Activity))
    act.add((a, RDFS.label, Literal("PKD-RDF pipeline v1.1 build", lang="en")))
    act.add((a, P.similarity, dec(tau)))
    act.add((a, RDFS.comment, Literal(f"similarity threshold tau = {tau:.4f} (percentile {TAU_QUANTILE:.2f} of the best "
                                      "concept similarity of the 151 negative training sentences), raised per concept "
                                      "to the same percentile of that concept's own column (release/tables/concept_thresholds.csv); "
                                      "embedding model all-MiniLM-L6-v2", lang="en")))
    merged = new_graph()
    for part in (onto, novel, crit, act):
        for t in part:
            merged.add(t)

    RELEASE.mkdir(exist_ok=True)
    novel.serialize(RELEASE / "novel.ttl", format="turtle")
    crit.serialize(RELEASE / "criticism.ttl", format="turtle")
    merged.serialize(RELEASE / "pkd_merged.ttl", format="turtle")
    write_csv(RELEASE / "tables" / "mentions.csv", mentions)
    write_csv(RELEASE / "tables" / "novel_concept_passages.csv", prows)
    write_csv(RELEASE / "tables" / "events.csv", events)
    write_csv(RELEASE / "tables" / "criticism_concept_segments.csv", crows)
    write_csv(RELEASE / "tables" / "criticism_concept_relations.csv", crels)
    write_csv(RELEASE / "tables" / "critical_readings.csv", readings)
    write_csv(RELEASE / "tables" / "concept_thresholds.csv",
              [{"concept": c["id"], "threshold": ("not mapped (umbrella)" if np.isinf(t) else round(float(t), 4))}
               for c, t in zip(concepts, taus)])
    stats = {"tau": round(tau, 4), "triples": {"novel": len(novel), "criticism": len(crit),
                                               "merged_with_ontology": len(merged)},
             "novel_passages_in_graph": len(prows), "mentions": len(mentions),
             "events": len(events), "criticism_segments_in_graph": len({r["segment"] for r in crows}),
             "criticism_concept_relations": len(crels),
             "critical_reading_segments": len({r["segment"] for r in readings}),
             "character_attribution": dict(Counter(m["attribution"] for m in mentions if m["class"] in CHARS)),
             "predicates": dict(Counter(m["predicate"] for m in mentions))}
    write_json(RELEASE / "build_stats.json", stats)
    print(stats)


if __name__ == "__main__":
    main()
