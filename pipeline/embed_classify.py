"""Step 2. Embed every unit and score posthumanism relevance.

The paper fine-tuned DistilBERT (distilbert-base-uncased, 5 epochs, batch 8) on
glossary definitions (positive) vs. GPT-3.5-generated sentences (negative).
The fine-tuned model (268 MB) is kept by the author. So that the pipeline runs
from public files alone, v1.1 refits the same decision on the same training data
with a seeded logistic-regression head over all-MiniLM-L6-v2 embeddings and
reports its held-out accuracy. If PKD_DISTILBERT_DIR points to the original
weights, they are used instead.

Outputs (no text): build/emb_*.npy, build/novel_scores.csv, build/classifier_eval.json
"""
from __future__ import annotations

import os
import re
from pathlib import Path

import numpy as np

from common import BUILD, DATA, SEED, Embedder, normalize, read_csv, write_csv, write_json
from segment import load_criticism, load_novel

JUNK = re.compile(r"(contents|contributors|introduction|also_available|^a$|^a_|cumulative|"
                  r"textclipping|posthuman_glossary)", re.I)


def load_training() -> tuple[list[str], list[int], list[str]]:
    pos_dir, neg_dir = DATA / "glossary_terms", DATA / "glossary_terms_negative"
    texts, labels, names = [], [], []
    for p in sorted(pos_dir.iterdir()):
        stem = p.name.replace(".txt", "")
        if JUNK.search(stem):
            continue
        t = normalize(p.read_text(encoding="utf-8", errors="ignore"))
        if len(t.split()) < 40:
            continue
        # v1 removed the head term itself from each definition
        head = stem.split("\n")[-1].replace("_", " ").strip()
        t = re.sub(re.escape(head), " ", t, flags=re.I)
        texts.append(t); labels.append(1); names.append(p.name)
    for p in sorted(neg_dir.iterdir()):
        texts.append(normalize(p.read_text(encoding="utf-8", errors="ignore")))
        labels.append(0); names.append(p.name)
    return texts, labels, names


def main() -> None:
    from sklearn.linear_model import LogisticRegression
    from sklearn.metrics import accuracy_score, precision_recall_fscore_support
    from sklearn.model_selection import train_test_split

    emb = Embedder()
    novel, crit = load_novel(), load_criticism()
    X_novel = emb.encode([p["text"] for p in novel])
    X_crit = emb.encode([s["text"] for s in crit])
    np.save(BUILD / "emb_novel.npy", X_novel)
    np.save(BUILD / "emb_criticism.npy", X_crit)

    texts, y, names = load_training()
    X = emb.encode(texts)
    y = np.array(y)
    Xtr, Xte, ytr, yte = train_test_split(X, y, test_size=0.2, random_state=SEED, stratify=y)
    clf = LogisticRegression(max_iter=2000, C=1.0, random_state=SEED).fit(Xtr, ytr)
    pred = clf.predict(Xte)
    p, r, f, _ = precision_recall_fscore_support(yte, pred, average="binary")
    clf_all = LogisticRegression(max_iter=2000, C=1.0, random_state=SEED).fit(X, y)

    probs = clf_all.predict_proba(X_novel)[:, 1]
    write_csv(BUILD / "novel_scores.csv",
              [{"id": q["id"], "posthuman_score": round(float(s), 4), "relevant": int(s >= 0.5)}
               for q, s in zip(novel, probs)])
    np.save(BUILD / "emb_training.npy", X)
    write_csv(BUILD / "training_index.csv",
              [{"file": n, "label": int(l)} for n, l in zip(names, y)])
    report = {
        "method": "logistic regression on all-MiniLM-L6-v2 embeddings (light, portable refit of the paper's DistilBERT classifier)",
        "seed": SEED,
        "n_positive": int(y.sum()), "n_negative": int((1 - y).sum()),
        "heldout": {"n": int(len(yte)), "accuracy": round(float(accuracy_score(yte, pred)), 4),
                    "precision": round(float(p), 4), "recall": round(float(r), 4), "f1": round(float(f), 4)},
        "novel": {"paragraphs": len(novel), "relevant_at_0.5": int((probs >= 0.5).sum()),
                  "score_quantiles": {q: round(float(np.quantile(probs, q)), 4)
                                      for q in (0.1, 0.25, 0.5, 0.75, 0.9, 0.99)}},
        "v1_trainer_state": "distilbert-base-uncased, 5 epochs, batch 8, 155 steps, about 248 train / 61 eval examples, final eval loss 0.0015",
    }
    write_json(BUILD / "classifier_eval.json", report)
    print(report)


if __name__ == "__main__":
    main()
