# Reproducing the paper's Tables 4 and 5

`reproduce_v1_tables.py` reruns the 2 February 2025 novel build
(`build_novel_rdf.py`) with the original fine-tuned DistilBERT weights,
spaCy `en_core_web_sm` 3.8.0 and all-MiniLM-L6-v2. It needs the author's v1.0
archive, which holds the model and the copyrighted texts: `PKD_V1_DIR` must contain

* `pkd_rdf_project/models/posthuman_finetuned/` (DistilBERT weights, 268 MB;
  archived on Zenodo, [doi:10.5281/zenodo.24884202](https://doi.org/10.5281/zenodo.24884202), available on
  request for research use)
* `pkd_rdf_project 복사본/data/primary_text.txt` (the novel, one line per paragraph)
* `pkd_rdf_project 복사본/results/criticism_rdf.ttl` (the v1 criticism graph)

Result (December 2026): the 230 character-relation-concept counts in
`reproduced_mention_counts.csv` are identical to `../results/mention_counts.csv`,
and the 382 character and place triples match the February 2025 novel graph
`../results/novel_posthumanism_rdf_2025-02-02.ttl`. 247 of 3,094 lines pass the
classifier. `reproduced_table5.csv` matches the paper's Table 5 in all ten
cells. Extra dependencies: torch, transformers, spacy.
