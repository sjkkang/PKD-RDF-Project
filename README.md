# PKD-RDF: a knowledge graph of posthumanist concepts in *Do Androids Dream of Electric Sheep?*

[![Article DOI](https://img.shields.io/badge/article-10.19116%2Ftheory.2025.30.1.215-8a3b12)](https://doi.org/10.19116/theory.2025.30.1.215)
[![Model DOI](https://img.shields.io/badge/model-10.5281%2Fzenodo.24884202-2f6f9f)](https://doi.org/10.5281/zenodo.24884202)
[![Data DOI](https://img.shields.io/badge/release%20v1.1.0-10.5281%2Fzenodo.24886175-5d6670)](https://doi.org/10.5281/zenodo.24886175)
![Licence](https://img.shields.io/badge/data-CC%20BY--NC%204.0-c79a2e)

This repository is the companion resource to Sujin Kang, "Conceptual Mapping
and AI-Driven Literary Criticism: An RDF-Based Study of *Do Androids Dream of
Electric Sheep?*", *Critique and Theory* (비평과 이론) 30.1 (2025): 215–37.

The article proposed representing a literary work and its criticism as a
linked graph of characters, posthumanist concepts and the passages that
connect them. **Version 1.0** is the code and results behind the article.
**Version 1.1** develops that design into an open research resource: an
ontology, an RDF knowledge graph in which every link carries its textual
evidence, sixteen SPARQL competency questions, and an interactive site that
lets literary scholars read, question and check the graph without writing code.

**Interactive site: https://sjkkang.github.io/PKD-RDF-Project/**

![Figure 1. From sources to knowledge graph](docs/images/pipeline.svg)

*Figure 1. Workflow. The novel and the criticism are divided into units,
mapped to the same posthumanist concepts, and stored in one RDF graph with
evidence for every link. Only identifiers, positions and hashes of the
copyrighted texts are published.*

---

## Contents

1. [Research aims](#1-research-aims)
2. [From the 2025 article to v1.1](#2-from-the-2025-article-to-v11)
3. [Data model](#3-data-model)
4. [Method](#4-method)
5. [The release in figures](#5-the-release-in-figures)
6. [The interactive site](#6-the-interactive-site)
7. [Representative results](#7-representative-results)
8. [Repository layout](#8-repository-layout)
9. [Reproduction and rebuilding](#9-reproduction-and-rebuilding)
10. [Copyright](#10-copyright)
11. [Licence and citation](#11-licence-and-citation)

---

## 1. Research aims

The resource is built to answer three kinds of question about the novel and
its reception:

| | Question | Where it is answered |
|---|---|---|
| **RQ1** | With which posthumanist concepts is each character associated in the novel, and where? | Graph tab; Q1, Q5, Q14 |
| **RQ2** | How do the concepts relate to one another: which appear together, which form thematic clusters, which characters connect them? | Q9, Q10, Q11, Q15 |
| **RQ3** | Where do the novel's own text and its critics place their emphasis, concept by concept and character by character? | Q12, Q13, Q16; *In the critics* view |

Each answer can be traced back to the paragraphs, scores and sentences that
produce it, so a reader can test a pattern against the text.

## 2. From the 2025 article to v1.1

The article's Tables 4 and 5 are **reproduced exactly** from the original
fine-tuned DistilBERT model and the v1.0 outputs
([`legacy/v1_2025/reproduce/`](legacy/v1_2025/reproduce/)). The model is
archived on Zenodo, with files available on request for research use:
[doi:10.5281/zenodo.24884202](https://doi.org/10.5281/zenodo.24884202).

v1.1 keeps the article's design (characters, concepts, relations, and a
criticism graph over the same concepts) and extends it:

| | v1.0 (article, 2025) | v1.1 (this release) |
|---|---|---|
| Unit of evidence | Line of the novel | Paragraph, with the sentence that carries the match |
| Link | Character–relation–concept triple | Triple **plus** a `pkd:Mention` node with passage, sentence, score, key words and review status |
| Concepts | Flat list | SKOS hierarchy of 20 concepts under *Posthumanism* |
| Criticism | Concept graph of 17 sources | The same, plus `pkd:CriticalReading`s that tie a critic's passage to a character |
| Analyses (article §IV) | Proposed | Computed and stored: co-occurrence, clusters, bridge characters, critic profiles, character arcs |
| Access | Scripts and tables | SPARQL queries, validated graph and an interactive site |

Details and figures: [CHANGELOG.md](CHANGELOG.md) and
[docs/REPRODUCIBILITY.md](docs/REPRODUCIBILITY.md). The 2025 scripts and
results are kept unchanged in [`legacy/v1_2025/`](legacy/v1_2025/).

## 3. Data model

The ontology ([`ontology/pkd.ttl`](ontology/pkd.ttl)) combines OWL classes,
a SKOS concept scheme and PROV-O provenance; SHACL shapes
([`shapes/pkd_shapes.ttl`](shapes/pkd_shapes.ttl)) state what every node must
carry.

| Class | Role |
|---|---|
| `pkd:Human`, `pkd:Android`, `pkd:Animal`, `pkd:Figure`, `pkd:Place`, `pkd:Technology` | Entities of the novel (46, with aliases) |
| `skos:Concept` | 20 posthumanist concepts, each with a definition and a broader concept |
| `pkd:Passage` | A paragraph of the novel (chapter, number, word count, SHA-1), or a 200-word segment of criticism |
| `pkd:Mention` | One character–concept link in one passage, with its evidence |
| `pkd:CriticalReading` | A critical segment that names a character and is close to a concept |
| `pkd:Event` | Rule-detected events: empathy tests, retirements, fusion, animal care, revelations |
| `pkd:Source` | A critical work, with author, year and DOI |

Each link is stored twice: as a direct triple
(`:Rick_Deckard pkd:appearsInContextOf :Cyborg_Theory`) for simple queries,
and as a `pkd:Mention` that keeps the evidence. The default relation,
`appearsInContextOf`, claims proximity only; the article's interpretive
relations (`questions`, `symbolizes`, `contextualizes`, …) are set when a cue
word or the kind of entity supports them.

![Figure 2. The data model as shown on the site](docs/images/site-sparql.png)

*Figure 2. The data model as the site presents it (SPARQL tab). Each box is a
class; clicking a box lists its members. Below, the answer to a question
chosen from the menu.*

## 4. Method

1. **Units.** The novel is divided into 1,526 paragraphs in 22 chapters; each
   critical source into 200-word windows (2,244 segments).
2. **Embedding.** Every unit, and every concept definition, is embedded with
   Sentence-BERT (all-MiniLM-L6-v2, ONNX Runtime).
3. **Concept mapping.** Similarity to each of the 18 mappable concepts is
   centred per concept; a concept is assigned when it exceeds the threshold
   τ = 0.2526, calibrated on non-posthumanist sentences (at most two concepts
   per paragraph).
4. **Attribution.** The sentence closest to the concept is the *anchor*; the
   characters named in it, or next to it, receive the link. A pronoun is
   resolved to the character named last before it.
5. **Evidence.** For each label, the words that carry the match are found by
   leaving each word out and measuring the drop in similarity
   (`release/tables/concept_evidence.csv`).
6. **Criticism.** The same concepts are mapped over the critical segments;
   concepts sharing a segment become concept–concept relations, and segments
   naming a character become `pkd:CriticalReading`s.
7. **Analysis.** Concept co-occurrence (lift), thematic clusters (Louvain,
   seed 20250215) and betweenness centrality are computed from the graph and
   written back into it.
8. **Validation.** The graph is checked with SHACL and with 29 tests that need
   no source text.

## 5. The release in figures

| | |
|---|---|
| Published graph | 62,212 triples (`release/pkd_merged.ttl`), SHACL conformant |
| Novel | 1,526 paragraphs; 175 linked to at least one concept |
| Links | 274 character–concept mentions; relations: `appearsInContextOf` 199, `symbolizes` 53, `contextualizes` 18, `questions` 4 |
| Concepts | 20 in a SKOS hierarchy; 18 are link targets, 2 umbrella concepts are reached through the hierarchy |
| Criticism | 17 sources, 2,244 segments, 402 concept–concept relations, 99 critical readings |
| Events | 137 rule-detected events |
| Questions | 16 SPARQL competency queries with stored results (`release/queries/`) |

All links are machine output. The site's Review tab lets a reader accept or
reject each one, and the decisions can be published back into the graph.

## 6. The interactive site

The site is online at **https://sjkkang.github.io/PKD-RDF-Project/**. It runs
entirely in the browser (Oxigraph compiled to WebAssembly); to run it locally:

```bash
cd site && python3 -m http.server 8000    # then open http://localhost:8000
```

A full guide with screenshots of every tab is in
**[docs/SITE_GUIDE.md](docs/SITE_GUIDE.md)**.

| Tab | What it is for |
|---|---|
| **Overview** | Headline figures and the distribution of concepts in the novel and the criticism |
| **Graph** | Character × concept table (or network); click a cell to see *why* each paragraph received the concept |
| **Questions** | The sixteen research questions as charts, each with a one-sentence reading, the table and the query |
| **SPARQL** | Build a question from menus, see the data model, or write SPARQL directly |
| **Review** | Accept or reject each machine link; export `decisions.csv` |
| **Method** | How the graph is built, and how it relates to the 2025 article |

**Why was this concept assigned?** Clicking a cell of the Graph tab opens an
evidence card for every paragraph behind the link: how much closer the
paragraph is to the concept than the novel's other paragraphs, where it falls
against the threshold, the words that carry the match, the anchor sentence,
how the character was attributed, and the next-closest concepts.

![Figure 3. Evidence for a label](docs/images/site-graph-evidence.png)

*Figure 3. Graph tab. J. R. Isidore × Embodied Hybridity: seven paragraphs.
For chapter 2, paragraph 14, the card shows that the paragraph is closer to
the concept than 96% of the novel's paragraphs (0.27 against a threshold of
0.25), names the words that carry the match, and locates the anchor sentence
(6 of 12). Readers with their own copy of the novel can load it to see the
sentences themselves; the text never leaves their browser.*

## 7. Representative results

The figures below are read from the stored query results in
[`release/queries/`](release/queries/); each can be traced to its paragraphs
on the site.

**The novel and its critics weigh concepts differently (Q12).** Measured as
shares, the novel's linked paragraphs lean toward *Embodied Hybridity* (25.1%
against 6.6% of critical segments) and *Posthuman Animality* (24.0% against
9.1%), while the critics give more weight to *Cybernetic Enhancement* (14.9%
against 1.1%) and *Post-Anthropocentrism* (13.6% against 1.7%).

![Figure 4. Novel and criticism compared](docs/images/site-q-novel-vs-criticism.png)

*Figure 4. Questions tab, Q12: share of the novel's linked paragraphs (blue)
and of critical segments (gold) for each concept.*

**Rick Deckard bridges the thematic clusters (Q11).** He is linked to 12
concepts across all four clusters and has the highest betweenness (0.51),
followed by Phil Resch (9 concepts, 4 clusters).

**Critics read characters through concepts the novel's paragraphs do not
foreground (Q16).** Of 137 character–concept pairs found in the criticism, 82
have no matching link in the novel's text, which marks where critical reading
goes beyond, or across, what the text states locally. The *In the critics*
view sets the two side by side (Figure 5).

![Figure 5. The same table, read through the critics](docs/images/site-graph-critics.png)

*Figure 5. Graph tab, In the critics: passages of criticism that name the
character and are close to the concept. Rick Deckard × Animal Ethics: 27
critical passages from six critics against 4 paragraphs of the novel. Only
passage ids and similarities are shown.*

## 8. Repository layout

| Path | Contents |
|---|---|
| `ontology/pkd.ttl` | OWL ontology, SKOS concept scheme, provenance |
| `shapes/pkd_shapes.ttl` | SHACL shapes |
| `config/` | 20 concepts with definitions and hierarchy, 46 entities with aliases, cue lexicon, 17 critical sources with DOIs |
| `pipeline/` | Build steps: segment, embed and classify, build graph, explain, analyse, validate and query, site data |
| `queries/Q1–Q16.rq` | SPARQL competency queries |
| `release/` | Published graph, tables, query results, Gephi network (`pkd_network.gexf`), validation report |
| `site/` | Static site |
| `tests/` | Release checks that need no source text |
| `docs/` | Site guide, reproduction notes, figures |
| `legacy/v1_2025/` | v1.0 scripts and results, unchanged, and the scripts that reproduce Tables 4 and 5 |

## 9. Reproduction and rebuilding

**Using the release** needs nothing but the files here: load
`release/pkd_merged.ttl` into any SPARQL store, or open the site.

**Rebuilding** needs your own copies of the novel and the critical texts,
arranged as described in [data/README.md](data/README.md):

```bash
pip install -r requirements.txt
export PKD_DATA_DIR=/path/to/your/sources
./run_all.sh                  # downloads the Sentence-BERT model on first run
python3 -m pytest -q tests
```

`python3 pipeline/attach_text.py your_copy.csv` checks your paragraphs
against the published hashes and writes a local, git-ignored file with the
text beside each passage id.

**Reproducing the article's Tables 4 and 5** additionally needs the
fine-tuned DistilBERT model
([doi:10.5281/zenodo.24884202](https://doi.org/10.5281/zenodo.24884202)); see
[`legacy/v1_2025/reproduce/README.md`](legacy/v1_2025/reproduce/README.md).

## 10. Copyright

The novel and the critical sources are under copyright and are not
published. Passages are identified by chapter and paragraph number (for
example `ch05-p044`) and a SHA-1 hash; the evidence published for a label is
limited to single key words. Every build checks that no published file
contains a run of twelve words from a source text (the copyright guard in
`release/validation.json`), and the tests fail if it finds one.

## 11. Licence and citation

Code: MIT ([`LICENSE`](LICENSE)). Ontology, graph and derived tables:
CC BY-NC 4.0 ([`LICENSE-DATA.md`](LICENSE-DATA.md)). The source texts remain
the property of their rights holders.

Please cite the article, and the release or the model where you use them
(see [`CITATION.cff`](CITATION.cff)):

> Kang, Sujin. "Conceptual Mapping and AI-Driven Literary Criticism: An
> RDF-Based Study of *Do Androids Dream of Electric Sheep?*" *Critique and
> Theory* 30.1 (2025): 215–37. https://doi.org/10.19116/theory.2025.30.1.215

> Kang, Sujin. *Posthumanist Concepts in Philip K. Dick's Do Androids Dream of
> Electric Sheep?: An Evidence-Linked Knowledge Graph (PKD-RDF)*. Version 1.1.0.
> Zenodo, 2026.
> https://doi.org/10.5281/zenodo.24886175
