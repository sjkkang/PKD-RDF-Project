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
    [s.triples.merged_with_ontology.toLocaleString(), "triples in the merged graph (with ontology)"],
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

function drawNetwork() {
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

function evidenceList(ms) {
  return ms.map((m) => `<div class="ev"><b>ch. ${m.ch}, ¶${+m.passage.split("-p")[1]}</b> <code>${m.passage}</code>
    · sim ${m.sim.toFixed(3)} · classifier ${m.score.toFixed(2)}${m.cue ? ` · cue “${esc(m.cue)}”` : ""}
    <span class="tag ${review[m.id] || m.status}">${review[m.id] || m.status}</span></div>`).join("");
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
function questions() {
  $("#q-list").innerHTML = Object.entries(QUERIES).map(([k, q]) => `<li data-q="${k}">${esc(q.title.replace(/^Q\d+\.\s*/, ""))}</li>`).join("");
  $("#q-list").onclick = (ev) => { const li = ev.target.closest("li"); if (li) location.hash = "questions/" + li.dataset.q; };
}

function table(cols, rows, limit = 400) {
  const short = (v) => esc(String(v).replace("https://sjkkang.github.io/PKD-RDF-Project/id/", "id:").replace("https://sjkkang.github.io/PKD-RDF-Project/ontology#", "pkd:"));
  return `<div class="scroll"><table class="grid"><thead><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${rows.slice(0, limit).map((r) =>
    `<tr>${cols.map((c) => `<td class="${/^[\d.]+$/.test(r[c]) ? "num" : ""}">${short(r[c])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
    ${rows.length > limit ? `<p class="hint">Showing ${limit} of ${rows.length} rows.</p>` : ""}`;
}

function showQuestion(key) {
  const q = QUERIES[key]; if (!q) return;
  document.querySelectorAll("#q-list li").forEach((li) => li.classList.toggle("active", li.dataset.q === key));
  $("#q-body").innerHTML = `<h2>${esc(q.title)}</h2>${q.notes.map((n) => `<p class="hint">${esc(n)}</p>`).join("")}
    <p>${q.rows.length} rows · <a href="#sparql" onclick="window.__preset('${key}')">edit and run in the browser</a> ·
      <a href="https://github.com/sjkkang/PKD-RDF-Project/blob/main/queries/${key}.rq">${key}.rq</a></p>
    ${table(q.columns, q.rows)}
    <details><summary>SPARQL</summary><pre class="sparql">${esc(q.sparql)}</pre></details>`;
}

// ------------------------------------------------------------ SPARQL (Oxigraph)
let store, oxi;
function sparqlSetup() {
  const opts = Object.entries(QUERIES).map(([k, q]) => `<option value="${k}">${esc(q.title)}</option>`).join("");
  $("#sq-preset").innerHTML = opts;
  $("#sq-preset").onchange = () => ($("#sq-text").value = QUERIES[$("#sq-preset").value].sparql);
  $("#sq-text").value = QUERIES[Object.keys(QUERIES)[0]].sparql;
  $("#sq-run").onclick = runSparql;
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
  };
}

async function runSparql() {
  const status = $("#sq-status");
  try {
    if (!store) {
      status.textContent = "Loading Oxigraph and the graph…";
      oxi = await import("./vendor/oxigraph/web.js");
      await oxi.default();
      store = new oxi.Store();
      let res = await fetch("data/pkd_merged.ttl");
      if (!res.ok) res = await fetch("data/pkd_merged.ttl.txt"); // hosts that refuse .ttl
      const ttl = await res.text();
      store.load(ttl, { format: "text/turtle" });
    }
    status.textContent = "Running…";
    const t0 = performance.now();
    const res = store.query($("#sq-text").value);
    const ms = Math.round(performance.now() - t0);
    if (typeof res === "boolean") { $("#sq-result").innerHTML = `<p>ASK → <b>${res}</b></p>`; }
    else if (Array.isArray(res) && (res.length === 0 || res[0] instanceof Map)) {
      const cols = res.length ? [...res[0].keys()] : [];
      const rows = res.map((b) => Object.fromEntries(cols.map((c) => [c, b.get(c)?.value ?? ""])));
      $("#sq-result").innerHTML = `<p class="hint">${rows.length} rows in ${ms} ms.</p>` + table(cols, rows, 1000);
    } else {
      const quads = [...res];
      $("#sq-result").innerHTML = `<p class="hint">${quads.length} triples in ${ms} ms.</p>` +
        table(["subject", "predicate", "object"], quads.map((q) => ({ subject: q.subject.value, predicate: q.predicate.value, object: q.object.value })));
    }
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
    <li><b>Score relevance.</b> The paper fine-tuned DistilBERT on ${c.n_positive} Posthuman Glossary definitions against ${c.n_negative} generated non-posthuman sentences.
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

boot();
