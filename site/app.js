// PKD-RDF v1.1 site. Static: reads data/graph.json, data/queries.json and, for the
// SPARQL tab, data/pkd_merged.ttl through Oxigraph (WebAssembly).

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const COLORS = { Human: "#2f6f9f", Android: "#b0452a", Figure: "#7a5a9e", RealAnimal: "#4d8a4a",
  ElectricAnimal: "#8fb88c", Place: "#8c8c6c", Technology: "#6b7785", Concept: "#c79a2e" };
// concept nodes are coloured by thematic cluster (pipeline/analyze.py, Q10)
const CLUSTER_COLORS = ["#c79a2e", "#7b5ea7", "#2f8f83", "#b5523b", "#5b7db8"];
const CLASS_LABEL = { Human: "Human", Android: "Android", Figure: "Figure (status open)", RealAnimal: "Real animal",
  ElectricAnimal: "Electric animal", Place: "Place", Technology: "Technology / institution", Concept: "Concept" };
const REL_STYLE = { strugglesWith: "#b0452a", questions: "#7a5a9e", exemplifies: "#2f6f9f", appearsInContextOf: "#9aa3ad",
  symbolizes: "#4d8a4a", contextualizes: "#8c8c6c" };
const CHAR = new Set(["Human", "Android", "Figure"]);
const ANIMAL = new Set(["RealAnimal", "ElectricAnimal"]);

let DATA, QUERIES, cy, ENT, CON;
const REVIEW_KEY = "pkd-review-v1.1";
const review = JSON.parse(localStorage.getItem(REVIEW_KEY) || "{}");

async function boot() {
  [DATA, QUERIES] = await Promise.all([fetch("data/graph.json").then((r) => r.json()),
    fetch("data/queries.json").then((r) => r.json())]);
  ENT = Object.fromEntries(DATA.entities.map((e) => [e.id, e]));
  CON = Object.fromEntries(DATA.concepts.map((c) => [c.id, c]));
  overview(); graphSetup(); questions(); sparqlSetup(); reviewSetup(); method();
  window.addEventListener("hashchange", route); route();
  document.body.classList.remove("loading");
  // Fetch the query engine and the graph in the background, so the first question asked is quick.
  const warm = () => loadStore().catch(() => { storeLoading = null; });
  if (/^#(sparql|questions)/.test(location.hash)) warm();
  else setTimeout(() => (window.requestIdleCallback || setTimeout)(warm), 2500);
}

// ------------------------------------------------------------ routing
function route() {
  const [tab, ...rest] = (location.hash.slice(1) || "overview").split("/");
  document.querySelectorAll(".tab").forEach((s) => (s.hidden = s.id !== "tab-" + tab));
  document.querySelectorAll("#tabs a").forEach((a) => a.classList.toggle("active", a.dataset.tab === tab));
  if (tab === "graph") { drawGraph(); cy && cy.resize(); }
  if (tab === "questions") showQuestion(rest[0] || Object.keys(QUERIES)[0]);
  if (tab === "review") drawReview();
}

// ------------------------------------------------------------ overview
function overview() {
  const s = DATA.stats, c = DATA.classifier;
  const cards = [
    [(s.triples.published ?? s.triples.merged_with_ontology).toLocaleString(), "triples in the published graph (with ontology)"],
    [s.novel_passages_in_graph, "of 1,526 novel paragraphs mapped to a concept"],
    [s.mentions, "scored character–concept mentions, each with evidence"],
    [s.events, "events: tests, retirements, fusions, animal care, revelations"],
    [s.criticism_segments_in_graph.toLocaleString(), "segments of 17 critical sources mapped"],
    [s.tau.toFixed(3), "similarity threshold, calibrated on non-posthuman sentences"],
    [DATA.validation.shacl_conforms ? "passes" : "fails", "SHACL validation of every node"],
  ];
  $("#stat-cards").innerHTML = cards.map(([v, k]) => `<div class="card"><div class="v">${v}</div><div class="k">${k}</div></div>`).join("");
  const rows = [...DATA.concepts].sort((a, b) => b.novel - a.novel);
  const maxN = Math.max(...rows.map((r) => r.novel)), maxC = Math.max(...rows.map((r) => r.criticism));
  $("#concept-bars").innerHTML = `<div class="bar-head"><span></span><span>Novel (paragraphs)</span><span>Criticism (segments)</span></div>` +
    rows.map((r) => `<div class="bar-row"><span class="lab" title="${esc(r.scope)}">${esc(r.label)}</span>
      <div><div class="bar n" style="width:${(85 * r.novel) / maxN}%"><span>${r.novel}</span></div></div>
      <div><div class="bar c" style="width:${(85 * r.criticism) / maxC}%"><span>${r.criticism}</span></div></div></div>`).join("");
}

// ------------------------------------------------------------ graph
let VIEW = "matrix", SRC = "novel";
const clusterColor = (k) => CLUSTER_COLORS[(k - 1) % CLUSTER_COLORS.length];

function graphSetup() {
  const ents = [...DATA.entities].sort((a, b) => a.label.localeCompare(b.label));
  $("#f-entity").innerHTML += ents.map((e) => `<option value="${e.id}">${esc(e.label)}</option>`).join("");
  $("#f-concept").innerHTML += DATA.concepts.map((c) => `<option value="${c.id}">${esc(c.label)}</option>`).join("");
  $("#f-rel").innerHTML += Object.keys(REL_STYLE).map((r) => `<option>${r}</option>`).join("");
  for (const id of ["f-entity", "f-concept", "f-rel", "f-kind", "f-ch1", "f-ch2", "f-sim", "f-min"])
    $("#" + id).addEventListener("input", () => { $("#f-sim-v").textContent = $("#f-sim").value; drawGraph(); });
  $("#f-reset").onclick = () => { $("#f-entity").value = ""; $("#f-concept").value = ""; $("#f-rel").value = "";
    $("#f-kind").value = "char"; $("#f-ch1").value = 1; $("#f-ch2").value = 22; $("#f-sim").value = 0.25;
    $("#f-sim-v").textContent = "0.25"; $("#f-min").value = 2; drawGraph(); };
  const setView = (v) => { VIEW = v; $("#v-matrix").classList.toggle("seg-on", v === "matrix");
    $("#v-network").classList.toggle("seg-on", v === "network"); $("#matrix").hidden = v !== "matrix";
    $("#cy").hidden = v !== "network"; drawGraph(); cy && cy.resize(); };
  const setSrc = (v) => { SRC = v; $("#s-novel").classList.toggle("seg-on", v === "novel");
    $("#s-crit").classList.toggle("seg-on", v === "crit"); drawGraph(); };
  $("#s-novel").onclick = () => setSrc("novel");
  $("#s-crit").onclick = () => setSrc("crit");
  $("#v-matrix").onclick = () => setView("matrix");
  $("#v-network").onclick = () => setView("network");
  $("#legend").innerHTML = Object.entries(DATA.clusters || {}).map(([k, v]) =>
    `<span><i class="sq" style="background:${clusterColor(k)}"></i>${esc(v)}</span>`).join("") +
    Object.entries(CLASS_LABEL).filter(([k]) => k !== "Concept").map(([k, v]) => `<span><i style="background:${COLORS[k]}"></i>${v}</span>`).join("");
}

function filteredEdges(minOverride) {
  const ent = $("#f-entity").value, con = $("#f-concept").value, rel = $("#f-rel").value, kind = $("#f-kind").value;
  const ch1 = +$("#f-ch1").value, ch2 = +$("#f-ch2").value, sim = +$("#f-sim").value;
  const min = minOverride ?? +$("#f-min").value;
  const out = [];
  for (const e of DATA.edges) {
    const cls = ENT[e.s]?.class;
    if (ent && e.s !== ent) continue;
    if (con && e.o !== con) continue;
    if (rel && e.p !== rel) continue;
    if (kind === "char" && !CHAR.has(cls)) continue;
    if (kind === "animal" && !ANIMAL.has(cls)) continue;
    if (kind && !["char", "animal"].includes(kind) && cls !== kind) continue;
    const ms = e.mentions.filter((m) => m.ch >= ch1 && m.ch <= ch2 && m.sim >= sim && review[m.id] !== "rejected");
    if (ms.length >= min) out.push({ ...e, ms });
  }
  return out;
}

// One link per character-concept pair, whatever the relation label; mentions are unique paragraphs.
function pairs(edges) {
  const m = new Map();
  for (const e of edges) {
    const k = `${e.s}|${e.o}`;
    if (!m.has(k)) m.set(k, { s: e.s, o: e.o, rels: new Set(), ms: [] });
    const x = m.get(k); x.rels.add(e.p); x.ms.push(...e.ms);
  }
  for (const x of m.values()) x.n = new Set(x.ms.map((q) => q.passage)).size;
  return [...m.values()];
}

// Same shape as pairs(), from the criticism: n = segments of critical essays naming the character near the concept.
function criticPairs() {
  const ent = $("#f-entity").value, con = $("#f-concept").value, kind = $("#f-kind").value, sim = +$("#f-sim").value;
  const out = [];
  for (const e of DATA.criticEdges || []) {
    const cls = ENT[e.s]?.class;
    if (!cls || (ent && e.s !== ent) || (con && e.o !== con)) continue;
    if (kind === "char" && !CHAR.has(cls)) continue;
    if (kind === "animal" && !ANIMAL.has(cls)) continue;
    if (kind && !["char", "animal"].includes(kind) && cls !== kind) continue;
    const segs = e.segs.filter((g) => g.sim >= sim);
    if (segs.length) out.push({ s: e.s, o: e.o, segs, crit: true, n: new Set(segs.map((g) => g.seg)).size });
  }
  return out;
}

const currentPairs = () => SRC === "crit" ? criticPairs() : pairs(filteredEdges(1));

function criticDetail(p) {
  const by = new Map();
  for (const g of p.segs) { if (!by.has(g.who)) by.set(g.who, []); by.get(g.who).push(g); }
  const novel = pairs(filteredEdges(1)).find((q) => q.s === p.s && q.o === p.o);
  $("#detail").innerHTML = `<h3>${esc(ENT[p.s].label)} × ${esc(CON[p.o].label)} <small class="hint">in the critics</small></h3>
    <p class="hint">${p.n} passage(s) of critical writing name ${esc(ENT[p.s].label)} and are close to the definition of
    ${esc(CON[p.o].label)}. In the novel the same pair has ${novel ? novel.n : 0} paragraph(s).</p>
    <p class="hint">${esc(CON[p.o].scope)}</p>
    <ul class="ev">${[...by.entries()].sort((a, b) => b[1].length - a[1].length).map(([who, gs]) =>
      `<li><b>${esc(who)}</b>: ${gs.length} passage(s) <span class="hint">(${gs.map((g) => `${esc(g.seg.split("-").pop())} · ${g.sim.toFixed(2)}`).join(", ")})</span></li>`).join("")}</ul>
    <p class="hint">Only passage ids and similarities are shown; the critical texts are under copyright.</p>
    <p><a href="#sparql" onclick="window.__preset('critics','${p.s}','${p.o}')">Open as SPARQL</a></p>`;
}

function conceptOrder(ids) {
  return [...ids].sort((a, b) => (CON[a].cluster - CON[b].cluster) || (CON[b].novel - CON[a].novel));
}

function drawGraph() {
  if ($("#tab-graph").hidden) return;
  if (VIEW === "matrix") return drawMatrix();
  drawNetwork();
}

function drawMatrix() {
  const ps = currentPairs();
  const rowsTot = new Map(), colsTot = new Map();
  for (const p of ps) { rowsTot.set(p.s, (rowsTot.get(p.s) || 0) + p.n); colsTot.set(p.o, (colsTot.get(p.o) || 0) + p.n); }
  const min = +$("#f-min").value;
  const rows = [...rowsTot.keys()].filter((r) => rowsTot.get(r) >= min).sort((a, b) => rowsTot.get(b) - rowsTot.get(a));
  const cols = conceptOrder(colsTot.keys());
  const cell = new Map(ps.map((p) => [`${p.s}|${p.o}`, p]));
  const max = Math.max(1, ...ps.map((p) => p.n));
  if (!rows.length) { $("#matrix").innerHTML = "<p class='hint' style='padding:12px'>Nothing under these filters.</p>"; return; }
  // cluster header spans, with a narrow gap column between clusters
  const groups = [];
  for (const c of cols) { const k = CON[c].cluster; if (!groups.length || groups.at(-1).k !== k) groups.push({ k, cols: [] }); groups.at(-1).cols.push(c); }
  const head1 = groups.map((g, i) => `${i ? '<th class="gap"></th>' : ""}<th colspan="${g.cols.length}" style="background:${clusterColor(g.k)}">${esc((DATA.clusters[g.k] || "").replace(/^Cluster \d+: /, ""))}</th>`).join("");
  const head2 = groups.map((g, i) => `${i ? '<th class="gap"></th>' : ""}` + g.cols.map((c) => `<th title="${esc(CON[c].label)}"><div>${esc(CON[c].label)}</div></th>`).join("")).join("");
  const body = rows.map((r) => `<tr><th><i style="background:${COLORS[ENT[r].class]}"></i>${esc(ENT[r].label)}</th>` +
    groups.map((g, i) => `${i ? '<td class="gap"></td>' : ""}` + g.cols.map((c) => {
      const p = cell.get(`${r}|${c}`);
      if (!p) return "<td></td>";
      const a = 0.12 + 0.88 * (p.n / max), col = clusterColor(CON[c].cluster);
      return `<td class="v" data-k="${r}|${c}" title="${esc(ENT[r].label)} × ${esc(CON[c].label)}: ${p.n} ${SRC === "crit" ? "critical passage(s)" : "paragraph(s)"}"
        style="background:${col}${Math.round(a * 255).toString(16).padStart(2, "0")};color:${a > 0.55 ? "#fff" : "var(--ink)"}">${p.n}</td>`;
    }).join("")).join("") + `<td class="tot">${rowsTot.get(r)}</td></tr>`).join("");
  $("#matrix").innerHTML = `<table class="mx"><thead><tr class="cl"><th></th>${head1}<th></th></tr>
    <tr class="cn"><th></th>${head2}<th class="hint"><div>total</div></th></tr></thead><tbody>${body}</tbody></table>`;
  $("#matrix").querySelectorAll("td.v").forEach((td) => td.onclick = () => {
    $("#matrix").querySelectorAll("td.sel").forEach((x) => x.classList.remove("sel")); td.classList.add("sel");
    const p = cell.get(td.dataset.k); p.crit ? criticDetail(p) : pairDetail(p);
  });
  $("#detail").innerHTML = `<p class="hint">${SRC === "crit" ? "<b>In the critics.</b> " : ""}${rows.length} characters × ${cols.length} concepts, ${ps.filter((p) => rows.includes(p.s)).reduce((a, p) => a + p.n, 0)} character–concept ${SRC === "crit" ? "passages of criticism (chapter filter does not apply)" : "paragraphs"}.
    Click a cell to read where it comes from.</p>
    <p class="hint">Rows are sorted by how many concept-linked paragraphs the character appears in.</p>`;
}

function pairDetail(p) {
  const rels = [...p.rels];
  const uniq = [...new Map(p.ms.map((m) => [m.passage, m])).values()].sort((a, b) => a.ch - b.ch || a.passage.localeCompare(b.passage));
  $("#detail").innerHTML = `<h3>${esc(ENT[p.s].label)} × ${esc(CON[p.o].label)}</h3>
    <p class="hint">${p.n} paragraph(s) in which ${esc(ENT[p.s].label)} is named and the paragraph is close to the definition of
    ${esc(CON[p.o].label)}. Relation label${rels.length > 1 ? "s" : ""}: ${rels.map((r) => `<code>${r}</code>`).join(" ")}
    (<code>appearsInContextOf</code> = named next to the sentence closest to the concept; no interpretation claimed).</p>
    <p class="hint">${esc(CON[p.o].scope)}</p>
    ${evidenceList(uniq)}
    <p><a href="#sparql" onclick="window.__preset('evidence','${p.s}','${p.o}')">Open as SPARQL</a></p>`;
}

let cyLoading;
function loadCytoscape() {
  return cyLoading ??= new Promise((ok, fail) => { const sc = document.createElement("script");
    sc.src = "vendor/cytoscape.min.js"; sc.onload = ok; sc.onerror = fail; document.head.appendChild(sc); });
}

function drawNetwork() {
  if (!window.cytoscape) { $("#cy").innerHTML = '<p class="hint" style="padding:16px">Loading the network view…</p>';
    loadCytoscape().then(() => { $("#cy").innerHTML = ""; if (VIEW === "network") drawNetwork(); }); return; }
  const ps = currentPairs().filter((p) => p.n >= +$("#f-min").value);
  const nodes = new Map(), els = [];
  for (const p of ps) {
    for (const [id, isC] of [[p.s, false], [p.o, true]]) {
      if (!nodes.has(id)) {
        const meta = isC ? CON[id] : ENT[id];
        nodes.set(id, { id, label: meta.label, cls: isC ? "Concept" : meta.class, w: 0,
          color: isC ? clusterColor(meta.cluster || 1) : COLORS[meta.class] });
      }
      nodes.get(id).w += p.n;
    }
    els.push({ data: { id: `${p.s}|${p.o}`, source: p.s, target: p.o, n: p.n,
      color: clusterColor(CON[p.o].cluster || 1) } });
  }
  for (const n of nodes.values()) els.push({ data: { id: n.id, label: n.label, cls: n.cls, w: n.w, color: n.color } });
  if (!cy) {
    cy = cytoscape({ container: $("#cy"), style: [
      { selector: "node", style: { label: "data(label)", "font-size": 11, color: "#1d2228",
        width: "mapData(w, 1, 60, 10, 30)", height: "mapData(w, 1, 60, 10, 30)", "background-color": "data(color)",
        "text-valign": "center", "text-halign": "left", "text-margin-x": -6 } },
      { selector: 'node[cls = "Concept"]', style: { shape: "round-rectangle", "font-weight": 600, "text-halign": "right", "text-margin-x": 6 } },
      { selector: "edge", style: { width: "mapData(n, 1, 10, 1, 8)", "line-color": "data(color)", "curve-style": "unbundled-bezier",
        "control-point-distances": 0, opacity: 0.45 } },
      { selector: "node:selected", style: { "border-width": 3, "border-color": "#111" } },
      { selector: "edge:selected", style: { opacity: 1 } },
      { selector: ".dim", style: { opacity: 0.08 } },
      { selector: ".hi", style: { opacity: 0.95 } },
    ] });
    const focus = (n) => { cy.elements().addClass("dim").removeClass("hi"); n.closedNeighborhood().removeClass("dim").addClass("hi"); };
    cy.on("mouseover", "node", (ev) => focus(ev.target));
    cy.on("mouseout", "node", () => { if (!cy.$(":selected").length) cy.elements().removeClass("dim hi"); });
    cy.on("tap", "node", (ev) => { focus(ev.target); nodeDetail(ev.target.id()); });
    cy.on("tap", (ev) => { if (ev.target === cy) cy.elements().removeClass("dim hi"); });
    cy.on("tap", "edge", (ev) => { const [s, o] = ev.target.id().split("|"); const p = currentPairs().find((x) => x.s === s && x.o === o); p.crit ? criticDetail(p) : pairDetail(p); });
  }
  cy.elements().remove();
  cy.add(els);
  cy.layout({ name: "preset", positions: columnPositions(nodes, ps), fit: true, padding: 30 }).run();
  $("#detail").innerHTML = `<p class="hint">Characters on the left, concepts on the right grouped by cluster.
    A line means the character is named in paragraphs close to that concept; thicker = more paragraphs.
    Showing links with at least ${$("#f-min").value} paragraphs: ${ps.length} links, ${nodes.size} nodes. Hover or click to focus.</p>`;
}

// Two columns: concepts on the right grouped by cluster; characters on the left, each placed at the
// average height of its concepts (fewer crossings), then spread evenly.
function columnPositions(nodes, ps) {
  const H = Math.max(($("#cy").clientHeight || 680), 24 * Math.max(...[0, 1].map(() => nodes.size / 2)));
  const W = $("#cy").clientWidth || 800;
  const concepts = conceptOrder([...nodes.values()].filter((n) => n.cls === "Concept").map((n) => n.id));
  const pos = {}, gapEvery = new Set();
  let prev = null;
  concepts.forEach((c, i) => { if (prev !== null && CON[c].cluster !== prev) gapEvery.add(i); prev = CON[c].cluster; });
  const slots = concepts.length + gapEvery.size;
  let k = 0;
  concepts.forEach((c, i) => { if (gapEvery.has(i)) k++; pos[c] = { x: W * 0.62, y: 30 + (H - 60) * (k + 0.5) / Math.max(slots, 1) }; k++; });
  const ents = [...nodes.values()].filter((n) => n.cls !== "Concept").map((n) => {
    let y = 0, w = 0;
    for (const p of ps) if (p.s === n.id) { y += p.n * pos[p.o].y; w += p.n; }
    return { id: n.id, y: y / w };
  }).sort((a, b) => a.y - b.y);
  ents.forEach((e, i) => pos[e.id] = { x: W * 0.32, y: 30 + (H - 60) * (i + 0.5) / ents.length });
  return pos;
}

function edgeDetail(id) {
  const [s, p, o] = id.split("|");
  const e = filteredEdges().find((x) => x.s === s && x.p === p && x.o === o);
  $("#detail").innerHTML = `<h3>${esc(ENT[s].label)} <span style="color:${REL_STYLE[p]}">${p}</span> ${esc(CON[o].label)}</h3>
    <p class="hint">${e.ms.length} passage(s). Predicate from the cue lexicon in the anchor-sentence window; <code>appearsInContextOf</code> otherwise.</p>
    ${evidenceList(e.ms)}
    <p><a href="#sparql" onclick="window.__preset('evidence','${s}','${o}')">Open as SPARQL</a></p>`;
}

function nodeDetail(id) {
  if (CON[id]) {
    const c = CON[id];
    const rels = DATA.conceptRelations.filter((r) => r.concept1 === id || r.concept2 === id).slice(0, 8);
    $("#detail").innerHTML = `<h3>${esc(c.label)}</h3><p>${esc(c.scope)}</p><p class="hint">Definition source: ${esc(c.source)}</p>
      <p>Novel: <b>${c.novel}</b> paragraphs · Criticism: <b>${c.criticism}</b> segments</p>
      <h3>Discussed with, in the criticism</h3>${rels.map((r) => `<div class="ev">${esc(CON[r.concept1].label)} <i>${r.relation}</i> ${esc(CON[r.concept2].label)} · ${r.segments} segments</div>`).join("") || "<p class='hint'>none</p>"}`;
    return;
  }
  const e = ENT[id];
  const mine = filteredEdges().filter((x) => x.s === id);
  const evs = DATA.events.filter((v) => v.participants.includes(id));
  $("#detail").innerHTML = `<h3>${esc(e.label)}</h3><p class="hint">${CLASS_LABEL[e.class]} · names matched: ${e.aliases.map(esc).join(", ")}</p>
    <h3>Concepts</h3>${mine.sort((a, b) => b.ms.length - a.ms.length).map((x) => `<div class="ev"><span style="color:${REL_STYLE[x.p]}">${x.p}</span> ${esc(CON[x.o].label)} · ${x.ms.length}</div>`).join("") || "<p class='hint'>none under the current filters</p>"}
    <h3>Events (${evs.length})</h3>${evs.slice(0, 30).map((v) => `<div class="ev">${esc(v.label)}</div>`).join("")}`;
}

// ------------------------------------------------------------ questions
function table(cols, rows, limit = 400) {
  const short = (v) => esc(String(v).replace("https://sjkkang.github.io/PKD-RDF-Project/id/", "id:").replace("https://sjkkang.github.io/PKD-RDF-Project/ontology#", "pkd:"));
  return `<div class="scroll"><table class="grid"><thead><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${rows.slice(0, limit).map((r) =>
    `<tr>${cols.map((c) => `<td class="${/^[\d.]+$/.test(r[c]) ? "num" : ""}">${short(r[c])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
    ${rows.length > limit ? `<p class="hint">Showing ${limit} of ${rows.length} rows.</p>` : ""}`;
}

// ------------------------------------------------------------ SPARQL (Oxigraph)
let store, oxi;
function sparqlSetup() {
  const opts = Object.entries(QUERIES).map(([k, q]) => `<option value="${k}">${esc(q.title)}</option>`).join("");
  $("#sq-preset").innerHTML = opts;
  $("#sq-preset").onchange = () => { $("#sq-text").value = QUERIES[$("#sq-preset").value].sparql; $("#sb-say").textContent = QUERIES[$("#sq-preset").value].title; };
  $("#sq-run").onclick = runSparql;
  builderSetup();
  window.__preset = (key, s, o) => {
    if (key === "evidence") {
      $("#sq-text").value = QUERIES.Q7_evidence.sparql.replace(/entity\/Rick_Deckard/, "entity/" + s).replace(/concept\/Cyborg_Theory/, "concept/" + o);
      $("#sq-preset").value = "Q7_evidence";
    } else if (key === "critics") {
      $("#sq-text").value = `PREFIX pkd: <https://sjkkang.github.io/PKD-RDF-Project/ontology#>
PREFIX dcterms: <http://purl.org/dc/terms/>
# Critical readings of one character for one concept: which work, how many passages
SELECT ?author ?title ?passages WHERE {
  ?r a pkd:CriticalReading ; pkd:character <https://sjkkang.github.io/PKD-RDF-Project/id/entity/${s}> ;
     pkd:concept <https://sjkkang.github.io/PKD-RDF-Project/id/concept/${o}> ; pkd:inWork ?work ; pkd:weight ?passages .
  ?work dcterms:creator ?author ; dcterms:title ?title .
} ORDER BY DESC(?passages)`;
      $("#sq-preset").value = "Q16_critics_vs_novel";
    } else { $("#sq-preset").value = key; $("#sq-text").value = QUERIES[key].sparql; }
    $("#sq-editor").open = true; $("#sb-say").textContent = QUERIES[$("#sq-preset").value]?.title || ""; runSparql();
  };
}

let storeLoading;
function loadStore() {
  return storeLoading ??= (async () => {
    oxi = await import("./vendor/oxigraph/web.js");
    await oxi.default();
    const st = new oxi.Store();
    let res = await fetch("data/pkd_merged.ttl");
    if (!res.ok) res = await fetch("data/pkd_merged.ttl.txt"); // hosts that refuse .ttl
    st.load(await res.text(), { format: "text/turtle" });
    store = st;
  })();
}

async function runQuery(text, status) {
  if (!store) {
    if (status) status.textContent = "Loading the graph into your browser (first time only)…";
    await loadStore();
  }
  if (status) status.textContent = "Running…";
  const t0 = performance.now();
  const res = store.query(text);
  const ms = Math.round(performance.now() - t0);
  if (status) status.textContent = "";
  if (typeof res === "boolean") return { ask: res, ms };
  if (Array.isArray(res) && (res.length === 0 || res[0] instanceof Map)) {
    const cols = res.length ? [...res[0].keys()] : [];
    return { cols, rows: res.map((b) => Object.fromEntries(cols.map((c) => [c, b.get(c)?.value ?? ""]))), ms };
  }
  const quads = [...res];
  return { cols: ["subject", "predicate", "object"], ms, triples: true,
    rows: quads.map((q) => ({ subject: q.subject.value, predicate: q.predicate.value, object: q.object.value })) };
}

async function runSparql() {
  const status = $("#sq-status");
  try {
    const r = await runQuery($("#sq-text").value, status);
    $("#sq-result").innerHTML = "ask" in r ? `<p>ASK → <b>${r.ask}</b></p>` : resultView(r.cols, r.rows, r.ms);
    status.textContent = `Graph: ${store.size.toLocaleString()} triples.`;
  } catch (err) {
    status.textContent = "";
    $("#sq-result").innerHTML = `<div class="note">${esc(err.message || err)}</div>`;
  }
}

// ------------------------------------------------------------ review
function reviewSetup() {
  const used = [...new Set(DATA.edges.map((e) => e.s))].map((id) => ENT[id]).sort((a, b) => a.label.localeCompare(b.label));
  $("#r-entity").innerHTML += used.map((e) => `<option value="${e.id}">${esc(e.label)}</option>`).join("");
  $("#r-concept").innerHTML += DATA.concepts.map((c) => `<option value="${c.id}">${esc(c.label)}</option>`).join("");
  for (const id of ["r-entity", "r-concept", "r-show"]) $("#" + id).addEventListener("input", drawReview);
  $("#r-table").addEventListener("click", (ev) => {
    const b = ev.target.closest("button[data-id]"); if (!b) return;
    const id = b.dataset.id, d = b.dataset.d;
    if (review[id] === d) delete review[id]; else review[id] = d;
    localStorage.setItem(REVIEW_KEY, JSON.stringify(review));
    drawReview();
  });
  $("#r-export").onclick = () => {
    const lines = ["mention_id,decision"].concat(Object.entries(review).map(([k, v]) => `${k},${v}`));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines.join("\n") + "\n"], { type: "text/csv" }));
    a.download = "decisions.csv"; a.click();
  };
}

function drawReview() {
  const ent = $("#r-entity").value, con = $("#r-concept").value, show = $("#r-show").value;
  const rows = [];
  for (const e of DATA.edges) {
    if (ent && e.s !== ent) continue;
    if (con && e.o !== con) continue;
    for (const m of e.mentions) {
      const st = review[m.id] || m.status;
      if (show === "todo" && st !== "machine") continue;
      if (show && show !== "todo" && st !== show) continue;
      rows.push({ e, m, st });
    }
  }
  rows.sort((a, b) => a.m.ch - b.m.ch || a.m.passage.localeCompare(b.m.passage));
  const done = Object.keys(review).length;
  $("#r-count").textContent = `${rows.length} shown · ${done} marked in this browser`;
  $("#r-table").innerHTML = `<thead><tr><th>Passage</th><th>Entity</th><th>Relation</th><th>Concept</th><th>Sim.</th><th>Cue</th><th>Status</th><th></th></tr></thead><tbody>` +
    rows.slice(0, 500).map(({ e, m, st }) => `<tr><td><code>${m.passage}</code></td><td>${esc(ENT[e.s].label)}</td><td>${e.p}</td>
      <td>${esc(CON[e.o].label)}</td><td class="num">${m.sim.toFixed(3)}</td><td>${esc(m.cue)}</td>
      <td><span class="tag ${st}">${st}</span></td>
      <td><button class="small ${st === "accepted" ? "" : "ghost"}" data-id="${m.id}" data-d="accepted">accept</button>
          <button class="small ${st === "rejected" ? "" : "ghost"}" data-id="${m.id}" data-d="rejected">reject</button></td></tr>`).join("") + "</tbody>";
}

// ------------------------------------------------------------ method
function method() {
  const c = DATA.classifier;
  $("#method-body").innerHTML = `
  <h2>Pipeline</h2>
  <ol>
    <li><b>Segment.</b> The novel into 1,526 paragraphs in 22 chapters (<code>ch05-p044</code>); each critical source into 200-word segments.</li>
    <li><b>Score relevance.</b> The paper fine-tuned DistilBERT on ${c.n_positive} Posthuman Glossary definitions against ${c.n_negative} generated non-posthuman sentences
      (model archived on Zenodo, <a href="https://doi.org/10.5281/zenodo.24884202" target="_blank" rel="noopener">doi:10.5281/zenodo.24884202</a>, files on request for research use).
      So that the pipeline runs from public files alone, v1.1 refits the same decision with a seeded logistic regression on Sentence-BERT embeddings
      (held-out accuracy ${c.heldout.accuracy} on ${c.heldout.n} examples). Its score is kept on every passage (<code>pkd:posthumanScore</code>).
      This light classifier accepts ${c.novel.relevant_at_0_5 ?? c.novel["relevant_at_0.5"]} of 1,526 paragraphs on its own, so v1.1 keeps its score as information and lets concept similarity decide which passages enter the graph.</li>
    <li><b>Map concepts.</b> Cosine similarity (all-MiniLM-L6-v2) between each passage and 18 concept definitions (a researcher scope note plus the Posthuman Glossary entry where one exists).
      A concept is kept when the similarity reaches τ = ${DATA.stats.tau.toFixed(3)}, a level that generic sentences reach only 1% of the time, and the passage is closer to it than the corpus average; at most two concepts per passage.</li>
    <li><b>Recognise entities.</b> A hand-checked list of ${DATA.entityCount} characters, animals, places and technologies with their name variants (Rick, Deckard, Rick Deckard → one node).
      Classes follow what the novel reveals by its end (e.g. Rachael Rosen: Android; Phil Resch: Human; Wilbur Mercer: Figure).</li>
    <li><b>Attribute concepts to characters.</b> Within a paragraph, the sentence closest to the concept definition is the anchor.
      An entity is linked if it is named in the anchor or the sentence next to it; if the anchor only says "he" or "she", the character named last before it is linked.
      The reason is stored with each mention.</li>
    <li><b>Grade the relation.</b> The default link is <code>appearsInContextOf</code>: the character appears where the concept is in play. The paper's more specific relations are set when a cue word occurs in the anchor window:
      <i>struggle, conflict, resist</i> → strugglesWith; <i>question, doubt, uncertain</i> → questions; <i>exemplify, represent, demonstrate</i> → exemplifies. They remain candidates until reviewed.
      Animals → symbolizes, places → contextualizes.</li>
    <li><b>Concept hierarchy.</b> The 20 concepts form a SKOS hierarchy under Posthumanism. The two umbrella concepts (Posthumanism, Critical Posthumanism) are reached through it, not mapped directly,
      and each passage is mapped to the concepts it is unusually close to (similarity minus the concept's corpus average), so each passage takes the concepts most specific to it.</li>
    <li><b>Connect criticism to characters.</b> Segments of the essays on the novel that name a character (and full-name mentions in the theory books) become critical readings: source × character × concept.</li>
    <li><b>Detect events.</b> Rule-based: empathy tests, retirements, empathy-box fusions, animal care, revelations; neighbouring paragraphs (within 3) merge into one event.</li>
    <li><b>Validate and query.</b> SHACL shapes check every node; a copyright guard checks that no 12-word run of any source appears in the release; the registered queries are rerun on every build.</li>
  </ol>
  <h2>Status of the data</h2>
  <p>Every mention and event is <code>machine</code> output until reviewed. Counts describe what the pipeline finds, as material for interpretation; the evidence for each count is one click away.</p>
  <h2>From the paper (v1.0, 2025) to v1.1</h2>
  <p>The paper's Tables 4 and 5 are reproduced exactly with the original fine-tuned model (<code>legacy/v1_2025/reproduce/</code>). v1.1 builds on the paper's design:</p>
  <table class="grid"><thead><tr><th>Paper (v1.0)</th><th>v1.1</th></tr></thead><tbody>
    <tr><td>Character–relation–concept counts (Table 4) and the novel graph of February 2025</td><td>${DATA.stats.triples.novel.toLocaleString()} novel triples; every link a Mention node with passage, anchor sentence, similarity, cue and review status</td></tr>
    <tr><td>Closest concept for each relevant line</td><td>Threshold calibrated on negatives; similarity to written concept definitions in a SKOS hierarchy</td></tr>
    <tr><td>Characters found by spaCy named-entity recognition</td><td>Curated entity list with name variants and classes</td></tr>
    <tr><td>The Mention and event queries of the paper</td><td>Modelled in the ontology; queries Q1 and Q3, and 14 further queries</td></tr>
    <tr><td>Concepts traced in the criticism</td><td>Critical readings that connect each critic to the characters they discuss</td></tr>
    <tr><td>Section IV: co-occurrence, clusters, bridge characters</td><td>Computed and stored in the graph (Q9–Q14), exported for Gephi</td></tr>
  </tbody></table>`;
}

// ------------------------------------------------------------ why this label
// Evidence for a concept label, from pipeline/explain.py: scores, the anchor sentence, the words that
// carry the match and the concepts it competed with. No text of the novel is published; a reader can
// load their own copy, which stays in the browser, to read the paragraph beside the evidence.
const TEXTS = {};
const SENT_RX = /(?<=[.!?])["”’']?\s+(?=["“‘'A-Z])/;
const conceptOf = (m) => m.id.split("/")[2];

function simBar(w) {
  const x = (v) => Math.max(0, Math.min(100, (v / 0.6) * 100));
  return `<div class="simbar" title="Similarity ${w.sim.toFixed(3)}; threshold ${w.tau.toFixed(3)}; average of all paragraphs ${w.mean.toFixed(3)}">
      <div class="fill" style="width:${x(w.sim)}%"></div>
      <i class="mk mean" style="left:${x(w.mean)}%"></i><i class="mk tau" style="left:${x(w.tau)}%"></i></div>
    <div class="simkey"><span><i class="mk mean"></i>average paragraph ${w.mean.toFixed(2)}</span>
      <span><i class="mk tau"></i>threshold ${w.tau.toFixed(2)}</span><b>this paragraph ${w.sim.toFixed(2)}</b></div>`;
}

function ownText(m, w) {
  const t = TEXTS[m.passage]; if (!t) return "";
  const sents = t.split(SENT_RX).filter((x) => x.trim());
  const terms = (w?.terms || []).map(([k]) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const mark = (s) => terms.length ? esc(s).replace(new RegExp(`(?<![A-Za-z])(${terms.join("|")})(?![A-Za-z])`, "gi"), "<b>$1</b>") : esc(s);
  return `<blockquote class="own">${sents.map((s, i) => w && i === w.a - 1 ? `<mark>${mark(s)}</mark>` : esc(s)).join(" ")}
    <span class="hint">from your copy</span></blockquote>`;
}

function whyCard(m) {
  const c = conceptOf(m), w = DATA.why[`${m.passage}|${c}`];
  const head = `<b>Chapter ${m.ch}, paragraph ${+m.passage.split("-p")[1]}</b>
    <span class="tag ${review[m.id] || m.status}">${review[m.id] || m.status}</span>`;
  if (!w) return `<div class="ev">${head} · similarity ${m.sim.toFixed(2)}</div>`;
  const strip = w.n > 1 && w.n <= 40 ? `<span class="sents" title="Sentence ${w.a} of ${w.n}">${Array.from({ length: w.n }, (_, i) =>
    `<i class="${i === w.a - 1 ? "on" : ""}"></i>`).join("")}</span>` : "";
  const tmax = Math.max(0.01, ...w.terms.map((t) => t[1]));
  return `<div class="ev why">${head}
    <p class="lead">Closer to <i>${esc(CON[c].label)}</i> than <b>${w.pct.toFixed(w.pct > 99 ? 1 : 0)}%</b> of the novel's paragraphs.</p>
    ${simBar(w)}
    ${w.terms.length ? `<div class="row"><span class="k">Words that carry the match</span>
      <span>${w.terms.map(([t, d]) => `<span class="term" style="font-size:${(12 + 5 * d / tmax).toFixed(1)}px" title="Without this word the similarity of the sentence falls by ${d.toFixed(3)}">${esc(t)}</span>`).join(" ")}</span></div>` : ""}
    <div class="row"><span class="k">Where in the paragraph</span><span>${w.n > 1 ? `sentence ${w.a} of ${w.n} ${strip}` : "a one-sentence paragraph"}</span></div>
    ${m.how ? `<div class="row"><span class="k">Why this character</span><span>${esc(HOW[m.how] || m.how)}</span></div>` : ""}
    ${m.cue ? `<div class="row"><span class="k">Cue word for the relation</span><span>“${esc(m.cue)}”</span></div>` : ""}
    ${w.alt.length ? `<div class="row"><span class="k">Also close</span><span>${w.alt.map(([a, s]) => `${esc(CON[a]?.label || a)} <span class="hint">${s.toFixed(2)}</span>`).join(" · ")}</span></div>` : ""}
    ${ownText(m, w)}</div>`;
}
const HOW = { "anchor sentence": "named in the sentence closest to the concept", "adjacent sentence": "named in the sentence before or after it",
  "pronoun, last named before anchor": "the sentence says “he” or “she”; this is the character named last before it",
  "only entity in paragraph": "the only character or thing named in the paragraph", "sole sentence": "named in this one-sentence paragraph" };

function evidenceList(ms) {
  const n = Object.keys(TEXTS).length;
  return `<details class="howlabel"><summary>How is a label decided?</summary>
      <p class="hint">Each paragraph and each concept definition is turned into a vector by a sentence-embedding model; the similarity
      is the cosine between them (0 = unrelated, 1 = identical in meaning). A paragraph receives a concept when the similarity passes a
      threshold that generic sentences reach only 1% of the time, and it is closer to this concept than paragraphs usually are.
      The key words are those whose removal lowers the similarity most. This is evidence for a human reader to weigh, not a verdict.</p></details>
    ${ms.map(whyCard).join("")}
    <div class="ownload"><label class="hint">Have the novel? <u>Load your own copy</u> (a text file, one paragraph per line) to read each paragraph here.
      It stays in your browser.<input type="file" id="own-file" accept=".txt,.csv" hidden></label>
      ${n ? `<span class="hint"> ${n} paragraphs matched.</span>` : ""}</div>`;
}

async function loadOwnCopy(file) {
  const raw = await file.text();
  const lines = /\.csv$/i.test(file.name) ? raw.split(/\r?\n(?=(?:[^"]*"[^"]*")*[^"]*$)/) : raw.split(/\r?\n/);
  const want = Object.fromEntries(Object.entries(DATA.sha1).map(([k, v]) => [v, k]));
  let hit = 0;
  for (const line of lines) {
    let t = line.replaceAll('""', '"').replace(/^"+|"+$/g, "").replace(/\s+/g, " ").trim().replace(/^CHAPTER\s+\d+\s*/, "");
    if (!t) continue;
    const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(t));
    const hex = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
    if (want[hex]) { TEXTS[want[hex]] = t; hit++; }
  }
  return hit;
}
document.addEventListener("change", async (ev) => {
  if (ev.target.id !== "own-file" || !ev.target.files[0]) return;
  const hit = await loadOwnCopy(ev.target.files[0]);
  const box = ev.target.closest(".ownload");
  box.insertAdjacentHTML("beforeend", `<p class="hint">${hit ? `${hit} of ${Object.keys(DATA.sha1).length} paragraphs matched. Click the cell again to read them.` :
    "No paragraph matched. The file needs one paragraph per line, in the same edition and paragraphing."}</p>`);
});

// ------------------------------------------------------------ questions: one chart per question
const NUM = (v) => +v || 0;
const SEQ = "#8a3b12"; // one hue for magnitude
const SER = { novel: "#2f6f9f", criticism: "#c79a2e" };
const tint = (hex, a) => hex + Math.round((0.1 + 0.9 * a) * 255).toString(16).padStart(2, "0");

// horizontal bars; items: {label, sub, vals: [{v, color, name}]}
function hbars(items, { unit = "", max, legend } = {}) {
  max = max ?? Math.max(1e-9, ...items.flatMap((i) => i.vals.map((x) => x.v)));
  const fmt = (v) => (Number.isInteger(v) ? v : v.toFixed(v < 1 ? 3 : 1));
  return `${legend ? `<div class="lg">${legend.map(([n, c]) => `<span><i style="background:${c}"></i>${esc(n)}</span>`).join("")}</div>` : ""}
    <div class="hb">${items.map((i) => `<div class="hb-row"><div class="hb-l" title="${esc(i.label)}">${esc(i.label)}${i.sub ? `<small>${esc(i.sub)}</small>` : ""}</div>
      <div class="hb-b">${i.vals.map((x) => `<div class="hb-bar" title="${esc(i.label)}${x.name ? " · " + esc(x.name) : ""}: ${fmt(x.v)}${unit}">
        <i style="width:${(88 * x.v) / max}%;background:${x.color}"></i><span>${fmt(x.v)}${unit}</span></div>`).join("")}</div></div>`).join("")}</div>`;
}

// heat table; cell(r, c) -> number
function heat(rows, cols, cell, { color = SEQ, rowLabel = (r) => r, colLabel = (c) => c, unit = "", corner = "", rot = false } = {}) {
  const max = Math.max(1, ...rows.flatMap((r) => cols.map((c) => cell(r, c))));
  return `<div class="scroll"><table class="heat${rot ? " rot" : ""}"><thead><tr><th>${esc(corner)}</th>${cols.map((c) => `<th><div>${esc(colLabel(c))}</div></th>`).join("")}</tr></thead><tbody>
    ${rows.map((r) => `<tr><th>${esc(rowLabel(r))}</th>${cols.map((c) => { const v = cell(r, c);
      return v ? `<td title="${esc(rowLabel(r))}, ${esc(colLabel(c))}: ${v}${unit}" style="background:${tint(color, v / max)};color:${v / max > 0.5 ? "#fff" : "var(--ink)"}">${v}</td>` : "<td></td>"; }).join("")}</tr>`).join("")}
    </tbody></table></div>`;
}
const CH = Array.from({ length: 22 }, (_, i) => String(i + 1));
const byCluster = (labels) => { const id = Object.fromEntries(DATA.concepts.map((c) => [c.label, c]));
  return [...labels].sort((a, b) => (id[a]?.cluster - id[b]?.cluster) || a.localeCompare(b)); };
const uniq = (xs) => [...new Set(xs)];

// key -> {group, ask, read(rows), chart(rows), param}
const QV = {
  Q1_character_relation_concept: { group: "The novel", ask: "Which characters are linked to which concepts?",
    chart: (r) => hbars(r.slice().sort((a, b) => NUM(b.relCount) - NUM(a.relCount)).slice(0, 20).map((x) => ({ label: `${x.charLabel} × ${x.conceptLabel}`,
      sub: x.rel.split("#").pop(), vals: [{ v: NUM(x.relCount), color: SER.novel }] })), { unit: " ¶" }),
    read: (r) => { const t = r.slice().sort((a, b) => NUM(b.relCount) - NUM(a.relCount))[0]; return `The strongest link is ${t.charLabel} with ${t.conceptLabel} (${t.relCount} paragraphs). The 20 strongest of ${r.length} are shown.`; } },
  Q5_concepts_by_chapter: { group: "The novel", ask: "Where in the novel does each concept appear?",
    chart: (r) => heat(byCluster(uniq(r.map((x) => x.conceptLabel))), CH, (c, ch) => NUM(r.find((x) => x.conceptLabel === c && x.chapterNo === ch)?.passages), { corner: "chapter", unit: " paragraph(s)" }),
    read: (r) => { const t = r.slice().sort((a, b) => NUM(b.passages) - NUM(a.passages))[0]; return `Each cell counts the paragraphs of a chapter linked to a concept. The densest is ${t.conceptLabel} in chapter ${t.chapterNo} (${t.passages}).`; } },
  Q14_character_arc: { group: "The novel", ask: "How do one character's concepts change through the novel?", param: "entity", dflt: "Rachael_Rosen",
    chart: (r) => r.length ? heat(byCluster(uniq(r.map((x) => x.conceptLabel))), CH, (c, ch) => r.filter((x) => x.conceptLabel === c && x.chapterNo === ch).reduce((a, x) => a + NUM(x.mentions), 0), { corner: "chapter", unit: " link(s)" }) : "<p class='hint'>No links for this character.</p>",
    read: (r, who) => r.length ? `${who || "Rachael Rosen"} is linked to ${uniq(r.map((x) => x.conceptLabel)).length} concepts across chapters ${Math.min(...r.map((x) => +x.chapterNo))}–${Math.max(...r.map((x) => +x.chapterNo))}. Choose another character below.` : "" },
  Q6_human_vs_android: { group: "The novel", ask: "Do humans and androids meet different concepts?",
    chart: (r) => { const kinds = uniq(r.map((x) => x.kind)); const cs = byCluster(uniq(r.map((x) => x.conceptLabel)));
      return hbars(cs.map((c) => ({ label: c, vals: kinds.map((k) => ({ v: NUM(r.find((x) => x.kind === k && x.conceptLabel === c)?.mentions), color: COLORS[k] || "#888", name: k })) })),
        { legend: kinds.map((k) => [CLASS_LABEL[k] || k, COLORS[k] || "#888"]), unit: "" }); },
    read: (r) => { const top = (k) => r.filter((x) => x.kind === k).sort((a, b) => NUM(b.mentions) - NUM(a.mentions))[0]; const h = top("Human"), a = top("Android");
      return h && a ? `Humans are linked most to ${h.conceptLabel} (${h.mentions}), androids to ${a.conceptLabel} (${a.mentions}). Counts are links, and the novel has more human than android characters.` : ""; } },
  Q11_bridge_characters: { group: "The novel", ask: "Which characters connect otherwise separate themes?",
    chart: (r) => hbars(r.slice(0, 15).map((x) => ({ label: x.label, sub: `${x.concepts} concepts in ${x.clustersReached} of 4 clusters`, vals: [{ v: NUM(x.betweenness), color: COLORS[x.kind] || "#888" }] }))),
    read: (r) => `Bar length is betweenness: how often a character lies on the shortest path between two concepts. ${r[0].label} bridges most, reaching ${r[0].clustersReached} clusters.` },
  Q8_events: { group: "The novel", ask: "When do tests, retirements, fusions, animal care and revelations happen?",
    chart: (r) => heat(uniq(r.map((x) => x.type)), CH, (t, ch) => NUM(r.find((x) => x.type === t && x.chapterNo === ch)?.events), { corner: "chapter", unit: " event(s)", rowLabel: (t) => t.replace(/([a-z])([A-Z])/g, "$1 $2") }),
    read: (r) => `${r.reduce((a, x) => a + NUM(x.events), 0)} rule-detected events by type and chapter. Hover a cell for the count; the table view lists who takes part.` },
  Q3_concept_characters_events: { group: "The novel", ask: "For one concept: which characters and which events?", param: "concept", dflt: "Networked_Affect",
    chart: (r) => { const by = {}; for (const x of r) (by[x.characterLabel] ??= new Set()).add(x.eventLabel);
      return `<div class="evlist">${Object.entries(by).map(([k, v]) => `<div><b>${esc(k)}</b><ul>${[...v].map((e) => `<li>${esc(e)}</li>`).join("")}</ul></div>`).join("") || "<p class='hint'>No event shares a paragraph with this concept.</p>"}</div>`; },
    read: (r, what) => `Characters linked to ${what || "Networked Affect"} in a paragraph that is also part of an event. Choose another concept below.` },

  Q12_novel_vs_criticism: { group: "Novel and criticism compared", ask: "Where do the novel and its critics put their weight differently?",
    chart: (r) => hbars(r.map((x) => ({ label: x.conceptLabel, sub: `${NUM(x.difference) > 0 ? "+" : ""}${x.difference} points`, vals: [{ v: NUM(x.novelShare), color: SER.novel, name: "novel" }, { v: NUM(x.criticismShare), color: SER.criticism, name: "criticism" }] })),
      { unit: "%", legend: [["share of the novel's linked paragraphs", SER.novel], ["share of critical segments", SER.criticism]] }),
    read: (r) => { const a = r[0], z = r[r.length - 1]; return `The novel leans most toward ${a.conceptLabel} (${a.novelShare}% against ${a.criticismShare}% in the criticism); the critics lean most toward ${z.conceptLabel} (${z.criticismShare}% against ${z.novelShare}%).`; } },
  Q16_critics_vs_novel: { group: "Novel and criticism compared", ask: "How do critics read each character, beside the novel's own text?", filter: "characterLabel",
    chart: (r) => hbars(r.slice(0, 24).map((x) => ({ label: x.conceptLabel, sub: x.characterLabel, vals: [{ v: NUM(x.novelMentions), color: SER.novel, name: "novel paragraphs" }, { v: NUM(x.criticalSegments), color: SER.criticism, name: "critical passages" }] })),
      { legend: [["paragraphs of the novel", SER.novel], ["passages of criticism naming the character", SER.criticism]] }),
    read: (r) => { const only = r.filter((x) => NUM(x.novelMentions) === 0).length; return `${r.length} character–concept pairs appear in the criticism; in ${only} of them the novel's text has no matching link, which marks readings the critics bring to the character.`; } },
  Q2_concept_frequency: { group: "Novel and criticism compared", ask: "How often does each concept occur in the novel and in the criticism?",
    chart: (r) => { const rr = r.filter((x) => NUM(x.novelMentions) + NUM(x.criticismMentions)); const mn = Math.max(...rr.map((x) => NUM(x.novelMentions))), mc = Math.max(...rr.map((x) => NUM(x.criticismMentions)));
      return `<div class="two"><div><h3>Novel (paragraphs)</h3>${hbars(rr.map((x) => ({ label: x.conceptLabel, vals: [{ v: NUM(x.novelMentions), color: SER.novel }] })), { max: mn })}</div>
        <div><h3>Criticism (200-word segments)</h3>${hbars(rr.map((x) => ({ label: x.conceptLabel, vals: [{ v: NUM(x.criticismMentions), color: SER.criticism }] })), { max: mc })}</div></div>`; },
    read: () => "The two corpora differ in size and unit, so each has its own scale. For a like-for-like comparison see the question on shares." },

  Q13_critic_profiles: { group: "The criticism", ask: "Which concepts does each critical work emphasise?",
    chart: (r) => { const cs = byCluster(uniq(r.map((x) => x.conceptLabel))); const ss = uniq(r.map((x) => x.source));
      return heat(ss, cs, (s, c) => Math.round(NUM(r.find((x) => x.source === s && x.conceptLabel === c)?.share)), { unit: "% of the work's segments", rowLabel: (s) => s.length > 46 ? s.slice(0, 44) + "…" : s, corner: "share %", rot: true }); },
    read: (r) => { const t = r.slice().sort((a, b) => NUM(b.share) - NUM(a.share))[0]; return `Cells give the share of a work's segments mapped to a concept (only shares of 20% or more). The most concentrated: ${t.conceptLabel} in “${t.source.slice(0, 60)}” (${t.share}%).`; } },
  Q4_concept_linkage: { group: "The criticism", ask: "Which concepts do critics discuss together?",
    chart: (r) => hbars(r.slice(0, 20).map((x) => ({ label: `${x.c1Label} + ${x.c2Label}`, sub: x.relation.split("#").pop(), vals: [{ v: NUM(x.segments), color: SER.criticism }] })), { unit: " segments" }),
    read: (r) => `Pairs of concepts mapped to the same 200-word segment. Most frequent: ${r[0].c1Label} with ${r[0].c2Label} (${r[0].segments} segments).` },

  Q10_thematic_clusters: { group: "Structure of the concepts", ask: "Into which thematic clusters do the concepts fall?",
    chart: (r) => uniq(r.map((x) => x.clusterLabel)).map((cl, i) => `<h3><i class="sq" style="background:${CLUSTER_COLORS[i % 5]}"></i> ${esc(cl.replace(/^Cluster \d+: /, ""))}</h3>` +
      hbars(r.filter((x) => x.clusterLabel === cl).map((x) => ({ label: x.conceptLabel, vals: [{ v: NUM(x.novelPassages), color: CLUSTER_COLORS[i % 5] }] })), { unit: " ¶", max: Math.max(...r.map((x) => NUM(x.novelPassages))) })).join(""),
    read: () => "Concepts that tend to occur in the same paragraphs or critical segments are grouped by a community-detection algorithm. Bars count paragraphs of the novel. The Graph tab uses the same colours." },
  Q9_concept_cooccurrence: { group: "Structure of the concepts", ask: "Which concepts appear together more than chance would predict?",
    chart: (r) => ["novel", "criticism"].map((k) => `<h3>${k === "novel" ? "In the novel" : "In the criticism"}</h3>` + hbars(r.filter((x) => x.corpus === k).slice(0, 10).map((x) => ({ label: `${x.aLabel} + ${x.bLabel}`,
      sub: `${x.units} shared ${k === "novel" ? "paragraphs" : "segments"}`, vals: [{ v: NUM(x.lift), color: SER[k] }] })), { unit: "×" })).join(""),
    read: () => "Lift compares how often two concepts share a paragraph or segment with what independence would give: 2× means twice as often as chance." },
  Q15_concept_hierarchy: { group: "Structure of the concepts", ask: "How do the concepts nest, and how do counts add up?",
    chart: (r) => { const kids = (p) => r.filter((x) => x.broaderLabel === p); const out = []; const walk = (p, d) => kids(p).forEach((x) => { out.push([x, d]); walk(x.conceptLabel, d + 1); }); walk("(top)", 0);
      const mn = Math.max(...r.map((x) => NUM(x.novelPassages)));
      return `<div class="hb tree">${out.map(([x, d]) => `<div class="hb-row"><div class="hb-l" style="padding-left:${d * 18}px">${d ? "└ " : ""}${esc(x.conceptLabel)}</div>
        <div class="hb-b"><div class="hb-bar" title="${esc(x.conceptLabel)}: ${x.novelPassages} paragraphs, ${x.criticismSegments} critical segments"><i style="width:${(70 * NUM(x.novelPassages)) / mn}%;background:${SER.novel}"></i><span>${x.novelPassages} ¶ · ${x.criticismSegments} critical segments</span></div></div></div>`).join("")}</div>`; },
    read: () => "A paragraph linked to a narrower concept also counts for the broader ones above it, so broad themes can be read without being linked directly." },

  Q7_evidence: { group: "Evidence", ask: "What is the evidence behind one character–concept link?",
    chart: (r) => hbars(r.map((x) => ({ label: `Chapter ${x.chapterNo}, paragraph ${x.paragraph}`, sub: x.cue ? `cue “${x.cue}”` : "", vals: [{ v: NUM(x.similarity), color: SEQ }] })), { max: 0.6 }) +
      `<p><a href="#graph">Open the Graph tab</a> and click any cell to see this for every link, with the words that carry the match.</p>`,
    read: () => "Every link can be traced to its paragraphs. Shown: Rick Deckard and Cyborg Theory, with the similarity of each paragraph to the concept." },
};
const qv = (k) => QV[k] || { group: "Other", ask: QUERIES[k].title.replace(/^Q\d+\.\s*/, ""), chart: null, read: () => "" };
let QMODE = "chart";

function questions() {
  const groups = {};
  for (const k of Object.keys(QUERIES)) (groups[qv(k).group] ??= []).push(k);
  const order = ["The novel", "Novel and criticism compared", "The criticism", "Structure of the concepts", "Evidence", "Other"];
  $("#q-list").innerHTML = order.filter((g) => groups[g]).map((g) => `<li class="grp">${g}</li>` +
    groups[g].map((k) => `<li data-q="${k}">${esc(qv(k).ask)}</li>`).join("")).join("");
  $("#q-list").onclick = (ev) => { const li = ev.target.closest("li[data-q]"); if (li) location.hash = "questions/" + li.dataset.q; };
}

async function showQuestion(key, live) {
  if (!QUERIES[key]) key = Object.keys(QV)[0];
  const q = QUERIES[key], v = qv(key);
  document.querySelectorAll("#q-list li").forEach((li) => li.classList.toggle("active", li.dataset.q === key));
  let rows = live?.rows || q.rows, sparql = live?.sparql || q.sparql, who = live?.label;
  let pick = "";
  if (v.param) {
    const opts = v.param === "entity" ? DATA.entities.filter((e) => CHAR.has(e.class) && DATA.edges.some((x) => x.s === e.id)).sort((a, b) => a.label.localeCompare(b.label)) : DATA.concepts.filter((c) => c.novel);
    const cur = live?.id || v.dflt;
    pick = `<label class="qpick">${v.param === "entity" ? "Character" : "Concept"} <select id="q-param">${opts.map((o) => `<option value="${o.id}" ${o.id === cur ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select></label><span id="q-status" class="hint"></span>`;
  }
  if (v.filter) {
    const vals = uniq(q.rows.map((x) => x[v.filter])).sort(); const cur = live?.id || "";
    pick = `<label class="qpick">Character <select id="q-filter"><option value="">All (strongest 24)</option>${vals.map((o) => `<option ${o === cur ? "selected" : ""}>${esc(o)}</option>`).join("")}</select></label>`;
    if (cur) rows = q.rows.filter((x) => x[v.filter] === cur);
  }
  const modes = [["chart", "Chart"], ["table", "Table"], ["sparql", "Query"]].filter(([m]) => m !== "chart" || v.chart);
  const mode = v.chart ? QMODE : (QMODE === "chart" ? "table" : QMODE);
  const body = mode === "chart" ? v.chart(rows) : mode === "table" ? table(q.columns, rows) :
    `<p class="hint">The same question in SPARQL, the query language of the graph. <a href="#sparql" onclick="window.__preset('${key}')">Edit and run it in the browser</a>.</p><pre class="sparql">${esc(sparql)}</pre>`;
  $("#q-body").innerHTML = `<h2>${esc(v.ask)}</h2>
    <p class="reading">${esc(rows.length ? v.read(rows, who) : "")}</p>
    <div class="toolbar">${pick}<span class="seg" style="margin-left:auto">${modes.map(([m, l]) => `<button data-mode="${m}" class="${m === mode ? "seg-on" : ""}">${l}</button>`).join("")}</span></div>
    ${body}
    <details class="qnotes"><summary>Where this question comes from</summary>${[q.title, ...q.notes].map((n) => `<p class="hint">${esc(n)}</p>`).join("")}
      <p class="hint">${rows.length} rows. All counts are machine links that a reader can check in the Graph tab.</p></details>`;
  $("#q-body").querySelectorAll("button[data-mode]").forEach((b) => b.onclick = () => { QMODE = b.dataset.mode; showQuestion(key, live); });
  const f = $("#q-filter"); if (f) f.onchange = () => showQuestion(key, { id: f.value });
  const p = $("#q-param"); if (p) p.onchange = async () => {
    const id = p.value, label = p.selectedOptions[0].textContent;
    const text = q.sparql.replace(v.param === "entity" ? /id\/entity\/[A-Za-z0-9_]+/ : /id\/concept\/[A-Za-z0-9_]+/, `id/${v.param}/${id}`);
    try { const res = await runQuery(text, $("#q-status")); showQuestion(key, { rows: res.rows, sparql: text, id, label }); }
    catch (err) { $("#q-status").textContent = String(err.message || err); }
  };
}

// ------------------------------------------------------------ SPARQL: build a question, see the map
const PFX = `PREFIX pkd: <https://sjkkang.github.io/PKD-RDF-Project/ontology#>
PREFIX id: <https://sjkkang.github.io/PKD-RDF-Project/id/>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
PREFIX dcterms: <http://purl.org/dc/terms/>
`;
const ENTIRI = (e) => `<https://sjkkang.github.io/PKD-RDF-Project/id/entity/${e}>`;
const CONIRI = (c) => `<https://sjkkang.github.io/PKD-RDF-Project/id/concept/${c}>`;
const BUILD = [
  { say: "Which concepts is {e} linked to in the novel?", need: "e", q: (e) => `${PFX}# Each Mention is one link between a character and a concept, found in one paragraph.
SELECT ?concept (COUNT(?m) AS ?paragraphs) (MAX(?sim) AS ?bestSimilarity) WHERE {
  ?m a pkd:Mention ; pkd:subject ${ENTIRI(e)} ; pkd:object ?c ; pkd:similarity ?sim .
  ?c rdfs:label ?concept .
} GROUP BY ?concept ORDER BY DESC(?paragraphs)` },
  { say: "Which characters appear where {c} is in play?", need: "c", q: (_, c) => `${PFX}SELECT ?character ?kind (COUNT(?m) AS ?paragraphs) WHERE {
  ?m a pkd:Mention ; pkd:subject ?e ; pkd:object ${CONIRI(c)} .
  ?e rdfs:label ?character ; a ?cls . ?cls rdfs:label ?kind .
} GROUP BY ?character ?kind ORDER BY DESC(?paragraphs)` },
  { say: "In which paragraphs is {e} linked to {c}?", need: "ec", q: (e, c) => `${PFX}# The evidence behind one link: where it is, how similar, and how the character was attributed.
SELECT ?chapter ?paragraph ?similarity ?anchorSentence ?attribution ?status WHERE {
  ?m a pkd:Mention ; pkd:subject ${ENTIRI(e)} ; pkd:object ${CONIRI(c)} ;
     pkd:evidence ?p ; pkd:similarity ?similarity ; pkd:reviewStatus ?status .
  OPTIONAL { ?m pkd:anchorSentence ?anchorSentence ; pkd:attribution ?attribution }
  ?p pkd:paragraphNumber ?paragraph ; pkd:inChapter ?ch . ?ch pkd:chapterNumber ?chapter .
} ORDER BY ?chapter ?paragraph` },
  { say: "How do the critics read {e}?", need: "e", q: (e) => `${PFX}# A CriticalReading says: this work discusses this character under this concept, in so many passages.
SELECT ?concept ?author ?title ?passages WHERE {
  ?r a pkd:CriticalReading ; pkd:character ${ENTIRI(e)} ; pkd:concept ?c ; pkd:inWork ?w ; pkd:weight ?passages .
  ?c rdfs:label ?concept . ?w dcterms:creator ?author ; dcterms:title ?title .
} ORDER BY DESC(?passages) ?concept` },
  { say: "Which concepts stand out in chapter {n}?", need: "n", q: (_, __, n) => `${PFX}SELECT ?concept (COUNT(DISTINCT ?p) AS ?paragraphs) WHERE {
  ?c pkd:isMentionedIn ?p ; rdfs:label ?concept .
  ?p pkd:inChapter ?ch . ?ch pkd:chapterNumber ${n} .
} GROUP BY ?concept ORDER BY DESC(?paragraphs)` },
  { say: "Which narrower concepts fall under {c}?", need: "c", q: (_, c) => `${PFX}# skos:broader+ follows the concept hierarchy upward, any number of steps.
SELECT ?concept ?definition WHERE {
  ?x skos:broader+ ${CONIRI(c)} ; rdfs:label ?concept ; skos:scopeNote ?definition .
} ORDER BY ?concept` },
];

function builderSetup() {
  const ents = DATA.entities.filter((e) => DATA.edges.some((x) => x.s === e.id)).sort((a, b) => a.label.localeCompare(b.label));
  $("#sb-what").innerHTML = BUILD.map((b, i) => `<option value="${i}">${esc(b.say.replace("{e}", "a character").replace("{c}", "a concept").replace("{n}", "…"))}</option>`).join("");
  $("#sb-e").innerHTML = ents.map((e) => `<option value="${e.id}" ${e.id === "Rick_Deckard" ? "selected" : ""}>${esc(e.label)}</option>`).join("");
  $("#sb-c").innerHTML = DATA.concepts.map((c) => `<option value="${c.id}" ${c.id === "Posthuman_Animality" ? "selected" : ""}>${esc(c.label)}</option>`).join("");
  $("#sb-n").innerHTML = CH.map((n) => `<option>${n}</option>`).join("");
  const sync = () => { const b = BUILD[+$("#sb-what").value];
    $("#sb-e").parentElement.hidden = !b.need.includes("e"); $("#sb-c").parentElement.hidden = !b.need.includes("c"); $("#sb-n").parentElement.hidden = !b.need.includes("n");
    $("#sq-text").value = b.q($("#sb-e").value, $("#sb-c").value, $("#sb-n").value);
    $("#sb-say").textContent = b.say.replace("{e}", $("#sb-e").selectedOptions[0].textContent).replace("{c}", $("#sb-c").selectedOptions[0].textContent).replace("{n}", $("#sb-n").value); };
  for (const id of ["sb-what", "sb-e", "sb-c", "sb-n"]) $("#" + id).onchange = () => { sync(); runSparql(); };
  $("#sb-go").onclick = () => { sync(); runSparql(); };
  sync();
  // the map of the graph: click a box to list what it holds
  const N = { Reading: [395, 50, "pkd:CriticalReading", "a critic on a character"], Source: [650, 50, "pkd:CriticalSource", "17 critical works"],
    Character: [140, 140, "pkd:Entity", "people, animals, places, things"], Mention: [395, 140, "pkd:Mention", "one link, in one paragraph"], Concept: [650, 140, "pkd:Concept", "posthumanist concepts"],
    Event: [140, 230, "pkd:Event", "tests, retirements, fusions…"], Passage: [395, 230, "pkd:Passage", "chapter and number, no text"], Cluster: [650, 230, "pkd:ThematicCluster", "4 groups of concepts"] };
  const E = [["Mention", "Character", "subject"], ["Mention", "Concept", "object"], ["Mention", "Passage", "evidence"], ["Event", "Passage", "evidence"], ["Event", "Character", "participant"],
    ["Reading", "Character", "character"], ["Reading", "Concept", "concept"], ["Reading", "Source", "in work"], ["Concept", "Cluster", "in cluster"]];
  const W = 170, H = 44;
  const edge = ([a, b, l]) => { const [x1, y1] = N[a], [x2, y2] = N[b]; const ax = x1 + W / 2, ay = y1 + H / 2, bx = x2 + W / 2, by = y2 + H / 2;
    const dx = bx - ax, dy = by - ay, t = Math.min(Math.abs((W / 2 + 4) / (dx || 1e-9)), Math.abs((H / 2 + 4) / (dy || 1e-9)));
    const sx = ax + dx * t, sy = ay + dy * t, ex = bx - dx * t, ey = by - dy * t;
    return `<line x1="${sx}" y1="${sy}" x2="${ex}" y2="${ey}" marker-end="url(#arr)"/><text x="${(sx + ex) / 2}" y="${(sy + ey) / 2 - 4}" class="el">${l}</text>`; };
  $("#sb-map").innerHTML = `<svg viewBox="120 36 720 250" role="img" aria-label="How the graph is organised"><defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="#8a929b"/></marker></defs>
    ${E.map(edge).join("")}${Object.entries(N).map(([k, [x, y, cls, d]]) => `<g class="nd" data-cls="${cls}" data-k="${k}"><title>${d}. Click to list.</title><rect x="${x}" y="${y}" width="${W}" height="${H}" rx="6"/>
      <text x="${x + W / 2}" y="${y + 19}" class="nl">${k === "Reading" ? "Critical reading" : k === "Source" ? "Critical work" : k === "Passage" ? "Paragraph" : k}</text><text x="${x + W / 2}" y="${y + 34}" class="ns">${d}</text></g>`).join("")}</svg>`;
  $("#sb-map").querySelectorAll(".nd").forEach((g) => g.onclick = () => {
    $("#sq-text").value = `${PFX}# Everything of the kind ${g.dataset.cls}, with what the graph says about one example each.
SELECT ?thing ?label WHERE { ?thing a/rdfs:subClassOf* ${g.dataset.cls} . OPTIONAL { ?thing rdfs:label ?label } } LIMIT 200`;
    $("#sb-say").textContent = `List: ${g.dataset.k}`; runSparql(); });
}

function resultView(cols, rows, ms) {
  const numeric = cols.filter((c) => rows.length && rows.every((r) => r[c] !== "" && !isNaN(+r[c])));
  const texty = cols.filter((c) => !numeric.includes(c));
  const chart = numeric.length && texty.length && rows.length > 1 && rows.length <= 60 && !["chapter", "paragraph"].includes(numeric[0])
    ? hbars(rows.slice(0, 30).map((r) => ({ label: r[texty[0]].split("/").pop(), sub: texty[1] ? String(r[texty[1]]).slice(0, 60) : "", vals: [{ v: +r[numeric[0]], color: SEQ }] }))) +
      `<p class="hint">Bars show <code>${esc(numeric[0])}</code>.</p>` : "";
  return `<p class="hint">${rows.length} rows in ${ms} ms.</p>${chart}${chart ? "<details><summary>Table</summary>" : ""}${table(cols, rows, 1000)}${chart ? "</details>" : ""}`;
}

boot();
