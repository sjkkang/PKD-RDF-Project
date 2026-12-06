# v1.0 (2025): the code and results of the paper

These are the scripts, results and documents of the 2025 release that
accompanies Kang (2025), kept as the record of the paper's work. The only
edit is that absolute file paths of the original working folder are written
relative to the project folder.
v1.1 builds on them; its own pipeline is in `../../pipeline/`. See
[../../docs/REPRODUCIBILITY.md](../../docs/REPRODUCIBILITY.md) for how the
two versions relate.

* `results/mention_counts.csv` holds the counts behind the paper's Table 4.
  `reproduce/` regenerates them, and Table 5, exactly with the original
  fine-tuned model.
* `results/novel_posthumanism_rdf_2025-02-02.ttl` is the novel graph of
  2 February 2025 (685 triples) behind the paper's figures, added in v1.1
  from the author's archive.
* The fine-tuned DistilBERT model (268 MB) is archived on Zenodo,
  [doi:10.5281/zenodo.24884202](https://doi.org/10.5281/zenodo.24884202), with files available on request
  for research use; the reproduction scripts in `reproduce/` use it.
* The novel and the critical sources are not included, for copyright
  reasons; see `../../data/README.md` for how to supply your own copies.
