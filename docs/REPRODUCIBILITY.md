# From the 2025 paper to v1.1: reproduction and extension

Kang (2025) proposed a way of reading *Do Androids Dream of Electric Sheep?*
through posthumanist concepts with an RDF knowledge graph: characters and
concepts as nodes, character–concept relations mined from the novel with a
fine-tuned language model, and the same concepts traced through 17 critical
sources. Version 1.0 of this repository holds the code and results behind
the paper. Version 1.1 keeps the paper's scope (one novel, the same 17
sources) and its approach (embedding similarity to concept definitions, with
a cue lexicon), and develops the design into a resource that others can
query, check and extend. Extending the scope beyond one novel is planned for
v2.

This note records three things: how the paper's tables are reproduced (§1),
what v1.1 adds to the paper's design (§2–§4), and how to rebuild (§6).

## 1. The paper's tables are reproduced exactly

In December 2026 the paper's build scripts were rerun with the original
fine-tuned DistilBERT model of February 2025 from the author's archive
(`legacy/v1_2025/reproduce/`). The model is archived on Zenodo,
[doi:10.5281/zenodo.24884202](https://doi.org/10.5281/zenodo.24884202), with files available on request for
research use.

**Table 4.** The rerun reproduces all 230 rows of
`legacy/v1_2025/results/mention_counts.csv` (25 February 2025), the
character–relation–concept counts behind Table 4, exactly, and the same
character and place triples as the novel graph of 2 February 2025 (382 of
382). Summing name variants as the paper does gives:

| Paper Table 4 | Paper | Rerun, main variants | Variants summed |
|---|---:|---:|---|
| Deckard strugglesWith Cyborg Theory | 21 | 21 | Rick, Deckard, Rick_Deckard |
| Deckard questions Cyborg Theory | 33 | 33 | |
| Deckard questions Critical Posthumanism | 8 | 8 | |
| Rachael strugglesWith Cyborg Theory | 6 | 5 | +1 from variants such as Miss_Rosen, Rachael_Rosens |
| Rachael questions Cyborg Theory | 15 | 14 | +1 from such variants |
| Rachael questions Animal Ethics | 6 | 6 | |
| Isidore questions Animal Ethics | 4 | 4 | Isidore, John_Isidore |
| Isidore questions Feminist Ethics | 3 | 2–3 | depends on which variants are summed |

The figures in the paper include name variants merged by the author; the
third column lists them.

**Table 5.** The rerun reproduces Table 5 exactly, with the counting rule of
`legacy/v1_2025/results/rdf_analysis.py`:

| Concept | Paper: criticism | Rerun | Paper: novel | Rerun |
|---|---:|---:|---:|---:|
| Cyborg Theory | 98 | 98 | 424 | 424 |
| Animal Ethics | 9 | 9 | 204 | 204 |
| Posthuman Ethics | 117 | 117 | 17 | 17 |
| PostAnthropocentrism | 133 | 133 | 32 | 32 |
| Critical Posthumanism | 25 | 25 | 71 | 71 |

The criticism column counts the statements the criticism graph holds about
each concept (its definitions and its links to critical sources). The novel
column counts the persons, places and organisations named in the novel
lines assigned to each concept.

**Graph size.** The paper reports "over fifteen hundred RDF triples": the
novel graph of 2 February 2025 (685 triples, added as
`legacy/v1_2025/results/novel_posthumanism_rdf_2025-02-02.ttl`) and the
criticism graph of the same date (892 triples, not published because it
quotes the sources) add up to 1,577.

**Relation labels in the paper.** The paper's pipeline works line by line
over the novel. A line that the fine-tuned model marks as relevant is
assigned its closest concept; the persons named in it receive
`strugglesWith` when the line concerns androids or replicants, and
`questions` otherwise. v1.1 carries this design down to the sentence and
stores the evidence for every link (§3).

## 2. What v1.1 adds to the paper's design

| Element of the paper's design | v1.0 (paper) | v1.1 |
|---|---|---|
| Character–concept relations in the novel | Counts per character, relation and concept (Table 4), and the novel graph of 2 February 2025 | 274 links, each a `pkd:Mention` with its passage, anchor sentence, score and review status; 137 events placed in chapters; 21,331 novel triples (`release/novel.ttl`) |
| Ontology (paper Table 3) | Classes and relations defined in the paper and implemented in the build scripts | `ontology/pkd.ttl`: OWL classes and properties, SKOS concept scheme, PROV-O provenance |
| Relevance model | Fine-tuned DistilBERT (February 2025) | A light classifier (logistic regression on all-MiniLM-L6-v2 embeddings) refit on the same training files, so the pipeline runs from public files alone; the original model is used to reproduce Tables 4 and 5 |
| Concept assignment | Closest concept for each relevant line | Calibrated threshold τ = 0.2526 (99th percentile of similarity to negative training sentences), so a passage can also have no concept; at most two concepts per passage |
| Concepts | 187 terms from the *Posthuman Glossary* | 20 SKOS concepts with scope notes in a `skos:broader` hierarchy (`config/concepts.csv`); 18 are link targets |
| Characters | spaCy named entities | 46 curated entities with aliases (`config/entities.csv`) |
| Queries | The SPARQL query of Table 3 | Sixteen competency queries (`queries/Q1–Q16.rq`), run with Oxigraph in the build and in the browser; results in `release/queries/` |
| Evidence and review | | Every link names its passage (chapter and paragraph), similarity, rank, cue and review status; readers can accept or reject links on the site |
| Validation | | SHACL shapes (`shapes/pkd_shapes.ttl`); the release conforms |
| Source texts | | Kept outside the repository (`PKD_DATA_DIR`); only ids, counts and SHA-1 hashes are published, and a copyright guard checks every published file |

## 3. Refinements in how links are made

**Sentence-level attribution.** For each concept-linked paragraph the
pipeline finds the sentence closest to the concept (the *anchor*) and links
the characters named in it or in the sentence before or after it, through a
pronoun whose last named referent precedes it, or as the only entity in the
paragraph. Each link records `pkd:anchorSentence` and `pkd:attribution`
(anchor 39, adjacent sentence 74, pronoun 18, only entity 15, one-sentence
paragraph 10).

**Graded relations.** The default relation, `pkd:appearsInContextOf`, states
that a character appears where the concept is in play. More specific
relations from the paper's vocabulary (`questions`, `symbolizes`,
`contextualizes`, …) are set when a cue word in the same window or the kind
of entity supports them: `appearsInContextOf` 199, `symbolizes` 53,
`contextualizes` 18, `questions` 4. This lets a reader see at once which
links carry an interpretive claim and check the passage behind it.

**Concept hierarchy.** The 20 concepts form a SKOS hierarchy under
*Posthumanism*. The two umbrella concepts (*Posthumanism*, *Critical
Posthumanism*) are reached through it rather than linked directly, and Q15
rolls counts up the hierarchy. The hierarchy is a proposal for the author
to confirm.

**Balanced concept assignment.** Similarities are centred per concept (each
concept's mean similarity over the corpus is subtracted before ranking), so
concepts with broad definitions do not take most passages. In the criticism
no concept now holds more than 10.3% of the mappings.

**Criticism linked to characters.** Segments of the nine essays on the novel
that name a character (aliases of four letters or more; full names only in
the theory books) are linked to the character with `pkd:discussedIn`, and
each work × character × concept becomes a `pkd:CriticalReading` (99
segments). The novel and its criticism can now be compared character by
character (Q16, and "In the critics" in the site's table).

## 4. The analyses of the paper's section IV, as graph queries

Section IV of the paper set out to show "which other concepts tend to
co-occur", "how certain characters, typically less well-studied, might serve
as key bridges connecting apparently unrelated thematic clusters", the
clusters of its Gephi figure, and how scholarly emphasis differs from the
novel. `pipeline/analyze.py` computes these and writes them into the graph
as RDF, with provenance, so they can be queried like everything else:

| Paper aim | v1.1 | Query |
|---|---|---|
| Concepts that co-occur | 147 concept pairs sharing a passage or segment, with lift over chance, separately for novel and criticism | Q9 |
| Thematic clusters (Figure 1) | Louvain communities over the 18 mappable concepts, seeded: (1) animal and ecological ethics with embodied and hybrid identity, (2) feminist, ethical and biopolitical theory, (3) affect, subjectivity and relational ontology, (4) cyborg, enhancement and cognitive computing | Q10 |
| Characters bridging clusters | Betweenness in the character–concept network and number of clusters reached | Q11 |
| Criticism vs novel emphasis (Table 5) | Share of novel passages and of critical segments per concept | Q12 |
| What predominates in each critical source | Concepts covering at least 20% of a source's mapped segments | Q13 |
| A character's evolving relation to concepts (section V) | Concept links by chapter for one character | Q14 |
| Broader themes | Counts rolled up along `skos:broader` | Q15 |
| How critics read each character, beside the novel | `pkd:CriticalReading` per work, character and concept, with the novel count | Q16 |
| Concept-centred retrieval ("Networked Affect") | Characters, passages and events for a concept | Q3 |

`release/pkd_network.gexf` opens in Gephi with cluster, kind and betweenness
as node attributes. The site colours concepts by cluster. These results are
offered as material for interpretation.

## 5. Design choices and next steps

1. **Unit of analysis.** Paragraphs (1,526 in 22 chapters) with an anchor
   sentence, so each link has enough context to be reviewed.
2. **Events.** 137 events of five types (empathy test, retirement,
   empathy-box fusion, animal care, revelation), detected by rules in
   `pipeline/build_graph.py` and placed in chapters with
   `pkd:occursInChapter`, so that queries can ask when a concept appears.
3. **Review.** All links start as `machine`. The site exports accept/reject
   decisions as CSV; placed in `review/decisions.csv`, a rebuild marks them
   `accepted` or `rejected`, and the queries respect them.
4. **Criticism segments.** Critical sources are read in 200-word windows.

Next steps: a reviewed sample of links, so that counts can be reported with
their precision; a richer cue lexicon for the relations `strugglesWith` and
`exemplifies`; and a harder held-out test for the relevance classifier.
Extension to further novels belongs to v2.

## 6. Rebuilding

```bash
pip install -r requirements.txt
export PKD_DATA_DIR=/path/to/your/private/sources   # see data/README.md
./run_all.sh
python3 -m pytest -q tests
```

The model is downloaded by `scripts/fetch_model.sh` and checked against a
SHA-256 hash. With the same sources, the build reproduces the published
triple count (62,212) and query results.
