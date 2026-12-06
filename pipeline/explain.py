"""Step 3c. Why was this passage labelled with this concept?

For every (passage, concept) link of the novel graph this step writes the
evidence a reader needs to judge the label, without publishing any text:

* the similarity, the threshold it had to pass and the concept's average
  similarity over the whole novel, and the share of the novel's paragraphs
  that are less similar to the concept than this one;
* the next closest concepts, so the reader sees what the label competed with;
* which sentence of the paragraph anchors the label, and
* up to five single words of that sentence whose removal lowers the
  similarity most (leave-one-out). Single words only: no phrase is published.

Output: release/tables/concept_evidence.csv
"""
from __future__ import annotations

import re

import numpy as np

from build_graph import (TOP_K, centred, concept_thresholds, concept_vectors, sentences,
                         threshold)
from common import BUILD, CONFIG, RELEASE, Embedder, read_csv, write_csv
from segment import load_novel

STOP = set("""a an the and or but if then than that this these those of in on at to for from by with without
as is are was were be been being am do does did done have has had having not no nor so too very can could
would should will shall may might must it its he she him her his hers they them their theirs we us our you
your i me my mine who whom whose which what when where why how there here up down out over under again
into onto off about above below between through during before after all any both each few more most other
some such only own same s t d ll m re ve just don now said say says one two also back even still yet upon
himself herself itself themselves yourself myself ourselves got get go went come came like well oh yes""".split())
WORD = re.compile(r"[A-Za-z][A-Za-z'’-]*")


def main() -> None:
    emb = Embedder()
    concepts = read_csv(CONFIG / "concepts.csv")
    cvecs = concept_vectors(emb, concepts)
    tau = threshold(cvecs)
    taus = concept_thresholds(cvecs, concepts, tau)
    passages = load_novel()
    E = np.load(BUILD / "emb_novel.npy")
    S = E @ cvecs.T
    C = centred(S)
    mean = S.mean(axis=0)
    idx_of = {p["id"]: i for i, p in enumerate(passages)}
    cid = {c["id"]: j for j, c in enumerate(concepts)}
    mappable = [j for j, c in enumerate(concepts) if c.get("mappable", "") != "no"]

    rows = []
    for r in read_csv(RELEASE / "tables" / "novel_concept_passages.csv"):
        i = idx_of[r["passage"]]
        text = passages[i]["text"]
        sents = sentences(text) or [text]
        svec = emb.encode(sents) if len(sents) > 1 else None
        chosen = [cid[c] for c in r["concepts"].split("|")]
        for rank, j in enumerate(chosen, 1):
            anchor = int(np.argmax(svec @ cvecs[j])) if svec is not None else 0
            a_text = sents[anchor]
            base = float(emb.encode([a_text])[0] @ cvecs[j])
            words = []
            for m in WORD.finditer(a_text):
                w = m.group(0).lower().strip("'’-")
                if len(w) > 2 and w not in STOP and w not in words:
                    words.append(w)
            terms = []
            if words:
                variants = [re.sub(r"(?i)(?<![A-Za-z])" + re.escape(w) + r"(?![A-Za-z])", " ", a_text) for w in words]
                drops = base - emb.encode(variants) @ cvecs[j]
                order = np.argsort(-drops)[:5]
                terms = [f"{words[k]}:{drops[k]:.3f}" for k in order if drops[k] > 0.005]
            others = [k for k in np.argsort(-S[i]) if k in mappable and k not in chosen][:3]
            rows.append({
                "passage": r["passage"], "concept": concepts[j]["id"], "rank": rank,
                "similarity": round(float(S[i, j]), 4), "threshold": round(float(taus[j]), 4),
                "concept_mean": round(float(mean[j]), 4), "centred": round(float(C[i, j]), 4),
                "percentile": round(float((S[:, j] < S[i, j]).mean() * 100), 1),
                "sentences": len(sents), "anchor_sentence": anchor + 1,
                "anchor_similarity": round(base, 4), "anchor_words": len(a_text.split()),
                "key_terms": "|".join(terms),
                "alternatives": "|".join(f"{concepts[k]['id']}:{S[i, k]:.3f}" for k in others),
            })
    write_csv(RELEASE / "tables" / "concept_evidence.csv", rows)
    print("concept evidence:", len(rows), "passage-concept links;",
          sum(1 for r in rows if r["key_terms"]), "with key terms")


if __name__ == "__main__":
    main()
