# Reproducing the paper's Tables 4 and 5

`reproduce_v1_tables.py` reruns the 2 February 2025 novel build
(`build_novel_rdf.py`) with the original fine-tuned DistilBERT weights,
spaCy `en_core_web_sm` 3.8.0 and all-MiniLM-L6-v2. Three inputs are not in
the repository: place them in `reproduce/inputs/`, or point to them with
environment variables.

| Input | Default location | Variable |
|---|---|---|
| Fine-tuned DistilBERT weights (268 MB), archived on Zenodo, [doi:10.5281/zenodo.24884202](https://doi.org/10.5281/zenodo.24884202), available on request for research use | `inputs/posthuman_finetuned/` | `PKD_V1_MODEL` |
| The novel, one paragraph per line (under copyright, not distributed) | `inputs/primary_text.txt` | `PKD_V1_NOVEL` |
| The v1 criticism graph (`criticism_rdf.ttl` of February 2025) | `inputs/criticism_rdf.ttl` | `PKD_V1_CRITICISM` |

```bash
pip install torch transformers spacy && python -m spacy download en_core_web_sm
python3 legacy/v1_2025/reproduce/reproduce_v1_tables.py
```

Result (December 2026): the 230 character-relation-concept counts in
`reproduced_mention_counts.csv` are identical to `../results/mention_counts.csv`,
and the 382 character and place triples match the February 2025 novel graph
`../results/novel_posthumanism_rdf_2025-02-02.ttl`. 247 of 3,094 lines pass the
classifier. `reproduced_table5.csv` matches the paper's Table 5 in all ten
cells.
