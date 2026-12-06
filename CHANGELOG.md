# Changelog

## v1.1 (December 2026): the paper's design as an open resource

v1.1 keeps the paper's scope (one novel, *Do Androids Dream of Electric
Sheep?*, read against 17 critical sources) and its method (sentence-embedding
similarity to concept definitions, with a cue lexicon). It turns the paper's
design into a resource that others can query, check and extend. Figures and
the reasoning behind each change are in [docs/REPRODUCIBILITY.md](docs/REPRODUCIBILITY.md).

### Reproduction of the paper

* Tables 4 and 5 regenerated exactly from the original fine-tuned DistilBERT
  model and the v1 outputs (`legacy/v1_2025/reproduce/`), with a note on
  what each column counts.
* The fine-tuned DistilBERT model archived on Zenodo,
  [doi:10.5281/zenodo.24884202](https://doi.org/10.5281/zenodo.24884202) (files on request for research use).
* The novel graph of 2 February 2025, behind the paper's figures, added to
  `legacy/v1_2025/results/` from the author's archive.

### Ontology and graph

* New OWL ontology (`ontology/pkd.ttl`): entity classes, a SKOS concept
  scheme, reified `pkd:Mention`s with evidence, events, sources, PROV-O
  provenance.
* Curated inputs: 20 concepts with scope notes in a `skos:broader`
  hierarchy, 46 entities with aliases, 17 sources with DOIs (`config/`).
* Every character–concept link records its passage (chapter and
  paragraph), anchor sentence, how the character was attributed,
  similarity, rank, cue and review status.
* Graded relations: `pkd:appearsInContextOf` marks a character appearing
  where a concept is in play; the paper's more specific relations are set
  where a cue word or the entity kind supports them.
* A calibrated similarity threshold (τ = 0.2526) and per-concept centring
  of similarities, so that each passage takes the concepts most specific to
  it.
* 137 rule-detected events (empathy tests, retirements, empathy-box fusion,
  animal care, revelations) placed in chapters.
* Criticism linked to characters: `pkd:CriticalReading` records which
  critic discusses which character under which concept.
* SHACL shapes; the release conforms.

### Analyses (paper section IV)

* Concept co-occurrence with lift, thematic clusters (Louvain), and
  centrality of characters across clusters, written back into the graph
  (`pipeline/analyze.py`) and exported for Gephi (`release/pkd_network.gexf`).
* Sixteen competency queries (`queries/`), including the paper's Table 3
  query (Q1), novel vs criticism (Q12), critic profiles (Q13), character
  arcs (Q14), concept hierarchy roll-up (Q15) and critics vs novel per
  character (Q16).

### Site

* Static site (`site/`): a character × concept table grouped by cluster,
  switchable between the novel and the critics; a network view; a review
  tab whose decisions feed the next build.
* Evidence for every concept label (`pipeline/explain.py`,
  `release/tables/concept_evidence.csv`): similarity against threshold and
  novel average, the anchor sentence, the single words that carry the match,
  and the next closest concepts. Readers can load their own copy of the
  novel, which stays in the browser, to read each paragraph beside it.
* Questions shown as charts with a one-sentence reading; a question builder
  and a map of the graph over the in-browser SPARQL console.

### Reproducibility and copyright

* One command rebuilds the release (`run_all.sh`); tests check it
  (`tests/`).
* The novel and the critical texts are not in the repository or its
  history. Only ids, counts and hashes are published, and a copyright guard
  checks that no published file holds a 12-word run of any source.

### Licence

* Code under MIT; ontology, graph and derived tables under CC BY-NC 4.0
  (`LICENSE-DATA.md`).

### Next

* A reviewed sample of links, so that counts can be reported with their
  precision.
* The author's confirmation of concept scope notes, hierarchy and entity
  list.

## v1.0 (February 2025)

Code and results for Kang (2025), "Conceptual Mapping and AI-Driven Literary
Criticism: An RDF-Based Study", *비평과 이론* 30.1. Kept unchanged in
[legacy/v1_2025](legacy/v1_2025/).
