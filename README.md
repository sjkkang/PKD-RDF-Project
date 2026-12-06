# PKD-RDF-Project v1.1: an open knowledge graph of posthumanist concepts in *Do Androids Dream of Electric Sheep?*

This repository accompanies Kang, Sujin (2025), "Conceptual Mapping and
AI-Driven Literary Criticism: An RDF-Based Study" (*비평과 이론* 30.1).
Version 1.0 is the code and results behind that paper. Version 1.1 develops
the paper's design into an open, queryable resource for the same novel and
the same 17 critical sources:

* an OWL/SKOS ontology with provenance, and a SHACL-validated RDF graph in
  which every character–concept link carries its evidence passage, anchor
  sentence, score and review status;
* the analyses the paper set out in section IV, now computed and stored in the
  graph: concept co-occurrence, thematic clusters, bridge characters, critic
  profiles and character arcs;
* a direct link between the criticism and the novel's characters, so that
  how critics read a character can be set beside what the novel's text shows;
* sixteen SPARQL competency queries, and a static site for browsing,
  querying and reviewing the graph.

The paper's Tables 4 and 5 are reproduced exactly from the original model
(`legacy/v1_2025/reproduce/`). The fine-tuned DistilBERT model is archived on
Zenodo, available on request for research use: [doi:10.5281/zenodo.24884202](https://doi.org/10.5281/zenodo.24884202). What v1.1 adds and changes is listed in
[CHANGELOG.md](CHANGELOG.md) and explained, with figures, in
[docs/REPRODUCIBILITY.md](docs/REPRODUCIBILITY.md). The 2025 scripts and
results are kept unchanged in [legacy/v1_2025](legacy/v1_2025/). Extending
the scope beyond one novel is planned for v2.

## Contents

| Path | What it holds |
|---|---|
| `ontology/pkd.ttl` | OWL ontology: entities (Human, Android, Animal, Figure, Place, Technology), SKOS concepts, Passage, Mention, Event, Source, provenance |
| `config/` | Curated inputs: 20 concepts, 46 entities with aliases, the cue lexicon from the v1 scripts, 17 critical sources with DOIs |
| `pipeline/` | Build steps (segment, embed and classify, build graph, network analysis, validate and query, site data) and `attach_text.py` |
| `shapes/pkd_shapes.ttl` | SHACL shapes the release must satisfy |
| `queries/Q1–Q16.rq` | Competency queries: the paper's Table 3 query (Q1), concept co-occurrence (Q9), thematic clusters (Q10), bridge characters (Q11), novel vs criticism (Q12), critic profiles (Q13), character arcs (Q14), concept hierarchy roll-up (Q15), critics vs novel per character (Q16) |
| `release/` | The published graph (`pkd_merged.ttl`, 62,212 triples), tables, query results, Gephi network (`pkd_network.gexf`), validation report |
| `site/` | Static site: character × concept table with the evidence for every label, questions as charts, a question builder over SPARQL (Oxigraph in the browser), review tab |
| `tests/` | Checks on the release that need no source text |
| `docs/REPRODUCIBILITY.md`, `CHANGELOG.md` | How v1.1 relates to the paper and to v1.0, with figures |
| `legacy/v1_2025/` | The v1.0 scripts and results, unchanged, and the scripts that reproduce the paper's Tables 4 and 5 |

## Release figures

* 1,526 novel paragraphs in 22 chapters; 175 carry at least one concept link.
* 274 character-concept mentions, each with passage, anchor sentence, how the
  character was attributed, similarity, rank, cue and review status; 137
  rule-detected events. Relation: `appearsInContextOf` 199, `symbolizes` 53,
  `contextualizes` 18, `questions` 4.
* 20 concepts in a SKOS hierarchy under *Posthumanism*; 18 are link targets
  (the two umbrella concepts are reached through the hierarchy).
* 2,244 criticism segments from 17 sources; 402 concept-to-concept relations;
  99 segments name a character and become `pkd:CriticalReading`s.
* Similarity threshold τ = 0.2526, calibrated on negative samples.
* SHACL: conforms. Copyright guard: no published file contains a 12-word run
  of any source text.

All links are machine output; the site's Review tab lets readers confirm or reject them.

## Using the release

Load `release/pkd_merged.ttl` into any SPARQL store, or open the site:

```bash
cd site && python3 -m http.server 8000   # then visit http://localhost:8000
```

The site runs entirely in the browser. Its Review tab lets a reader accept
or reject mentions and download `decisions.csv`; put that file in `review/`
and rebuild to publish the decisions in the graph.

## Rebuilding

The novel and the critical texts are under copyright and are not in this
repository. Only passage ids, chapter and paragraph numbers, word counts and
SHA-1 hashes are published. To rebuild you need your own copies, arranged as
described in [data/README.md](data/README.md).

```bash
pip install -r requirements.txt
export PKD_DATA_DIR=/path/to/your/sources
./run_all.sh                 # downloads the model on first run
python3 -m pytest -q tests
```

If you have the novel but not the rest, `python3 pipeline/attach_text.py
your_copy.csv` checks your paragraphs against the published hashes and
writes a local, git-ignored file with the text beside each passage id.

## Method in brief

1. The novel is split into paragraphs; each critical source into 200-word windows.
2. Every unit is embedded with Sentence-BERT (all-MiniLM-L6-v2, run through
   ONNX Runtime). A relevance classifier is refit on the v1 training files.
3. Each passage is compared with the 18 mappable concept definitions, with
   similarity centred per concept; concepts above τ (at most two per passage)
   are linked to the characters named in or next to the sentence closest to
   the concept. The default relation, `appearsInContextOf`, claims proximity
   only; a cue lexicon or the entity kind can make it `questions`,
   `symbolizes` or `contextualizes`.
4. Critical segments that name a character become `pkd:CriticalReading`s, so
   the novel and its criticism can be compared character by character.
5. Every link is stored as a `pkd:Mention` with its evidence and provenance,
   validated with SHACL, and queried with SPARQL.
6. Concept co-occurrence, thematic clusters (Louvain) and centrality are
   computed from the graph and stored in it (`pipeline/analyze.py`).

## Licence and citation

Code: MIT (`LICENSE`). Ontology, graph and derived tables: CC BY-NC 4.0 (`LICENSE-DATA.md`). The source texts remain the
property of their rights holders. Please cite the 2025 paper and this
repository.
