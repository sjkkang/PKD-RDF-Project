# A guide to the PKD-RDF site

The site is the reading room of the knowledge graph. It is written for
literary scholars: every view starts from a question about the novel, shows
the answer as a table or chart, and lets the reader descend to the
paragraphs and scores behind it. No programming is needed; SPARQL is
available for those who want it.

**Opening the site.** Online at https://sjkkang.github.io/PKD-RDF-Project/, or locally from the repository root:

```bash
cd site && python3 -m http.server 8000    # then open http://localhost:8000
```

Everything runs in the browser. The graph (`site/data/pkd_merged.ttl`) is
loaded once and queried locally with Oxigraph; nothing is sent to a server.

**A note on what is shown.** The novel and the critical texts are under
copyright and are not part of the site. Paragraphs are named by chapter and
number (`ch02-p014` is chapter 2, paragraph 14), critical passages by
segment number. The site shows scores, positions and single key words; a
reader who owns the novel can load a copy to see the sentences (see
[Reading with your own copy](#reading-with-your-own-copy)).

Contents: [Overview](#1-overview) · [Graph](#2-graph) ·
[Questions](#3-questions) · [SPARQL](#4-sparql) · [Review](#5-review) ·
[Method](#6-method) · [Suggested routes](#7-suggested-routes-through-the-site)

---

## 1. Overview

![Overview tab](images/site-overview.png)

The first tab gives the size of the graph and a first comparison:

* **Headline figures**: triples in the published graph, paragraphs linked to
  a concept, mentions with evidence, events, critical segments, the
  similarity threshold and the SHACL result.
* **Concepts: novel and criticism**: for each concept, the number of the
  novel's paragraphs (blue) and of critical segments (gold) mapped to it.
  The two corpora differ in size and unit, so each column has its own scale;
  for a like-for-like comparison use question Q12 (shares).

## 2. Graph

The Graph tab answers the central question of the project: *which
characters are associated with which concepts, and on what evidence?*

### 2.1 The table

![Graph tab, table view with an evidence card](images/site-graph-evidence.png)

* **Rows** are characters (or, with *Show*, all entities, humans, androids
  or animals). The dot gives the kind: blue human, red android, purple
  figure, green animal.
* **Columns** are concepts, grouped by the four thematic clusters found in
  the graph (coloured headers).
* **A cell** counts the paragraphs in which the character is named next to
  the sentence closest to the concept. Darker means more paragraphs.
* **Filters**: character, concept, chapter range; under *More filters*,
  relation, minimum similarity and minimum paragraphs per link.

### 2.2 Why was this concept assigned? The evidence card

Click any cell. The panel on the right lists every paragraph behind the
link, each with an evidence card:

| Part of the card | What it tells you |
|---|---|
| **Closer to the concept than N% of the novel's paragraphs** | How unusual this paragraph is for the concept, compared with the whole novel |
| **The bar** | This paragraph's centred similarity, against the novel's average and the threshold τ (a label is assigned only above τ) |
| **Words that carry the match** | The words whose removal lowers the similarity most (leave-one-out on the anchor sentence) |
| **Where in the paragraph** | Which sentence is the anchor, e.g. sentence 6 of 12 |
| **Why this character** | How the character was attributed: named in the anchor sentence or the one next to it, referred to by a pronoun, or the only character named in the paragraph |
| **Also close** | The next-closest concepts and their scores, so a reader can judge alternatives |
| **Status** | `machine` until a reader accepts or rejects it in the Review tab |

*How is a label decided?* (above the cards) explains the procedure in four
sentences.

### 2.3 Reading with your own copy

At the foot of the evidence panel, **Load your own copy** accepts a plain
text file of the novel, one paragraph per line. The site compares each line
with the published SHA-1 hashes and, for those that match, shows the
paragraph with its anchor sentence highlighted. The file is read only by
your browser and is never uploaded.

### 2.4 The network

![Graph tab, network view](images/site-graph-network.png)

*Network* draws the same links as a two-column graph: characters on the
left, concepts on the right, coloured by cluster. Line width is the number
of paragraphs. Hover or click a node to isolate its links; click a line for
its evidence.

### 2.5 In the critics

![Graph tab, In the critics](images/site-graph-critics.png)

*In the critics* fills the same table from the criticism: a cell counts the
critical passages that name the character and are close to the concept.
The panel lists the critics, the passage numbers and their similarities, and
gives the novel's own count for the same pair, so that the text and its
readings can be compared cell by cell. *Open as SPARQL* shows the query.

## 3. Questions

![Questions tab, Q12](images/site-q-novel-vs-criticism.png)

The sixteen competency questions are listed on the left in five groups:

| Group | Questions |
|---|---|
| **The novel** | Which characters are linked to which concepts (Q1) · one concept's characters and events (Q3) · concepts by chapter (Q5) · humans and androids (Q6) · events (Q8) · bridge characters (Q11) · a character's arc (Q14) |
| **Novel and criticism compared** | frequency in both (Q2) · difference in emphasis (Q12) · critics' readings of each character beside the novel (Q16) |
| **The criticism** | concepts discussed together (Q4) · each critical work's profile (Q13) |
| **Structure of the concepts** | co-occurrence beyond chance (Q9) · thematic clusters (Q10) · the concept hierarchy (Q15) |
| **Evidence** | the paragraphs behind one link (Q7) |

Each question opens as a **chart** with a one-sentence reading of the
result. *Table* gives the rows; *Query* gives the SPARQL. Some questions take
a parameter: choose a character for Q14 or a concept for Q3, and the query is
rerun in the browser.

![Questions tab, a character's arc](images/site-q-character-arc.png)

*Q14 for Rachael Rosen: the concepts she is linked to, chapter by chapter.*

## 4. SPARQL

![SPARQL tab](images/site-sparql.png)

The SPARQL tab is for questions the sixteen do not cover.

1. **Ask from menus.** Choose a question type and fill in the character,
   concept or chapter, then press *Ask*. Six templates are available:
   * Which concepts is *a character* linked to in the novel?
   * Which characters appear where *a concept* is in play?
   * In which paragraphs is *a character* linked to *a concept*?
   * How do the critics read *a character*?
   * Which concepts stand out in *a chapter*?
   * Which narrower concepts fall under *a concept*?
2. **Read the map.** The diagram shows how the graph is organised: a
   *Mention* joins a character, a concept and a paragraph; a *Critical
   reading* joins a critic's passage to a character and a concept; events
   and clusters hang off the same nodes. Click a box to list its members.
3. **Edit the query.** *Show and edit the query* opens the SPARQL text. Start
   from any registered question, change it, and press *Run query*. Results
   with a number column are drawn as bars automatically.

## 5. Review

![Review tab](images/site-review.png)

Every link starts with the status `machine`. In the Review tab a reader
checks a paragraph in their copy of the novel and marks the link *accept*
or *reject*. Marks are kept in the browser until exported with **Export
decisions.csv**. Placing that file in `review/` and rebuilding publishes the
decisions in the graph: rejected mentions are kept as evidence but drop out
of the direct triples.

## 6. Method

The Method tab summarises how the graph is built and sets v1.0 (the 2025
article) beside v1.1. The full account is in
[REPRODUCIBILITY.md](REPRODUCIBILITY.md).

## 7. Suggested routes through the site

**A character study.** Graph → choose the character in *Character* → click
the darkest cells and read the evidence cards → Questions, Q14 for the
character's arc → switch to *In the critics* to see how critics read the
same character.

**A concept study.** Graph → choose the concept in *Concept* → Questions,
Q3 (characters and events) and Q5 (chapters) → Q15 to see where the
concept sits in the hierarchy.

**Text and reception.** Questions, Q12 for differences in emphasis → Q16 for
the character–concept pairs that critics discuss → Graph, *In the critics*,
to open the passages behind a pair.

**Checking the machine.** Review → filter by a concept → accept or reject →
export `decisions.csv`.
