"""Rerun the v1 (2 Feb 2025) novel build with the original DistilBERT weights
and recompute the paper's Table 4 and Table 5.
MiniLM runs through ONNX (same weights as sentence-transformers all-MiniLM-L6-v2)."""
import os, sys, csv, collections, json
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "../../../pipeline"))
import numpy as np, rdflib, torch, spacy
from urllib.parse import quote
from transformers import DistilBertTokenizer, DistilBertForSequenceClassification
from common import Embedder

# Inputs not included in the repository (see README.md):
UP = os.environ.get("PKD_V1_DIR", os.path.join(HERE, "inputs"))
MP = os.environ.get("PKD_V1_MODEL", os.path.join(UP, "posthuman_finetuned"))      # DistilBERT weights
CRIT = os.environ.get("PKD_V1_CRITICISM", os.path.join(UP, "criticism_rdf.ttl"))  # v1 criticism graph
NOVEL = os.environ.get("PKD_V1_NOVEL", os.path.join(UP, "primary_text.txt"))      # the novel, one paragraph per line
tok = DistilBertTokenizer.from_pretrained(MP); model = DistilBertForSequenceClassification.from_pretrained(MP).eval()
nlp = spacy.load("en_core_web_sm"); emb = Embedder()
EX = rdflib.Namespace("http://example.org/posthuman#")
crit = rdflib.Graph().parse(CRIT)
keys = sorted({str(s) for s, p, o in crit if str(p) == str(EX) + "hasCriticism"})
print("concept candidates:", [k.split("#")[-1] for k in keys])
K = emb.encode(keys); K = K / np.linalg.norm(K, axis=1, keepdims=True)
def safe(t):
    t = t.strip().replace(" ", "_"); t = "".join(c for c in t if c.isalnum() or c == "_"); return EX[quote(t)]
lines = open(NOVEL, encoding="utf-8").readlines()
g = rdflib.Graph(); counts = collections.Counter(); relevant = 0; rows = []
for i, line in enumerate(lines):
    line = line.strip()
    if not line: continue
    with torch.no_grad():
        x = tok(line, return_tensors="pt", padding="max_length", truncation=True)
        if model(**x).logits.argmax(1).item() != 1: continue
    relevant += 1
    v = emb.encode([line])[0]; v = v / np.linalg.norm(v)
    concept = keys[int(np.argmax(K @ v))]; c_uri = safe(concept); cname = concept.split("#")[-1]
    doc = nlp(line); low = line.lower(); android_line = "android" in low or "replicant" in low
    for ent in doc.ents:
        if ent.label_ == "PERSON":
            name = str(safe(ent.text)).split("#")[-1]
            if android_line:
                g.add((safe(ent.text), EX.strugglesWith, c_uri)); counts[(name, "strugglesWith", cname)] += 1
            else:
                g.add((safe(ent.text), EX.questions, c_uri)); counts[(name, "questions", cname)] += 1
            rows.append((i, name, "android_line" if android_line else "plain", cname))
        elif ent.label_ in ("GPE", "LOC"):
            g.add((safe(ent.text), EX.contextualizes, c_uri)); rows.append((i, str(safe(ent.text)).split("#")[-1], "LOC", cname))
        elif ent.label_ == "ORG":
            g.add((safe(ent.text), EX.challenges, c_uri)); rows.append((i, str(safe(ent.text)).split("#")[-1], "ORG", cname))
    rows.append((i, "", "LINE", cname))
print("lines", len(lines), "relevant", relevant)
with open(os.path.join(HERE, "reproduced_mention_counts.csv"), "w", newline="") as f:
    w = csv.writer(f); w.writerow(["Character", "Relation", "Concept", "Count"])
    for (a, b, c), n in sorted(counts.items()): w.writerow([a, b, c, n])

# Table 5, as computed by v1's results/rdf_analysis.py:
#   criticism = triples in the criticism graph whose subject IRI contains the concept name
#   novel     = mentions of persons, places and organisations in lines assigned to the concept
T5 = ["Cyborg_Theory", "Animal_Ethics", "Posthuman_Ethics", "PostAnthropocentrism", "Critical_Posthumanism"]
novel = collections.Counter(c for _, _, kind, c in rows if kind in ("plain", "android_line", "LOC", "ORG"))
with open(os.path.join(HERE, "reproduced_table5.csv"), "w", newline="") as f:
    w = csv.writer(f); w.writerow(["Concept", "Criticism Mentions", "Novel Mentions", "criticism isMentionedIn only"])
    for c in T5:
        subj = [p for s_, p, o in crit if c in str(s_)]
        w.writerow([c.replace("_", " "), len(subj), novel[c], sum(1 for p in subj if str(p).endswith("isMentionedIn"))])
