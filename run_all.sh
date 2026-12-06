#!/usr/bin/env bash
# Rebuild the v1.1 release end to end.
#   PKD_DATA_DIR   folder with your own copies of the sources (default: data/private)
#   PKD_MODEL_DIR  folder holding all-MiniLM-L6-v2-onnx/ (default: models)
#   PKD_TAU_QUANTILE, PKD_TOP_K, PKD_MIN_WORDS  mapping settings (defaults 0.99, 2, 8)
set -euo pipefail
cd "$(dirname "$0")"
[ -f "${PKD_MODEL_DIR:-models}/all-MiniLM-L6-v2-onnx/model.onnx" ] || bash scripts/fetch_model.sh
cd pipeline
python3 segment.py          # 1. paragraphs and 200-word windows -> ids + SHA-1 only
python3 embed_classify.py   # 2. embeddings, relevance classifier, held-out evaluation
python3 build_graph.py      # 3. RDF graphs, mentions with evidence, events, provenance
python3 analyze.py          # 3b. co-occurrence, thematic clusters, bridge characters, Gephi export
python3 explain.py          # 3c. evidence for each concept label (scores, key words, alternatives)
python3 validate_query.py   # 4. SHACL, copyright guard, competency queries Q1-Q16
python3 site_data.py        # 5. data files for the static site
echo "done: release/ and site/data/ are up to date"
