/* Bus reliability explorer — "Enamel — web app" front end (no build step), served at /app.
   Shared helpers and the search live in common.js. Hash routes:
   #/map[/<route_id>]  #/routes[/<route_id>]  #/stops  #/areas[/<area_id>]   (map home, W1)
   #/route/<route_id>  (route page, W2)   #/stops/<station>  (stop page)   #/method[/sources] */
const pill = (act, items, cur, label) => `<label class="pill"><select data-chg="${act}" aria-label="${esc(label)}">${items.map(([k, l]) =>
  `<option value="${k}" ${k === cur ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`;
const seg = (act, items, cur) => `<div class="seg">${items.map(([k, l]) => `<button class="${k === cur ? "on" : ""}" data-act="${act}" data-val="${k}">${esc(l)}</button>`).join("")}</div>`;
const csvOf = (rows) => rows.map((row) => row.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
function download(name, text) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" })); a.download = name; a.click(); }

/* ---------- shared page pieces ---------- */
function hourChart(rows, county, { label = "route" } = {}) {
  const small = innerWidth <= 600;   // drawn at phone size there, or the labels shrink too much to read
  const W = small ? 320 : 780, H = 220, L = 34, B = 22, T = 8, R = 4;
  const vals = rows.map((r) => r?.otp_pct_ontime).concat(county.map((c) => c?.otp_pct_ontime)).filter((v) => v != null);
  const lo = Math.max(0, Math.min(40, Math.floor((Math.min(...vals, 100) - 2) / 20) * 20));
  const y = (v) => T + (H - B - T) * (1 - (Math.max(v, lo) - lo) / (100 - lo));
  const slot = (W - L - R) / HOURS.length, bw = slot * 0.72;
  const x = (i) => L + slot * i + (slot - bw) / 2;
  let g = "";
  for (let v = lo; v <= 100; v += 20) g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#d5d8dc"/><text x="0" y="${y(v) + 3}">${v}%</text>`;
  HOURS.forEach((h, i) => {
    const v = rows[i]?.otp_pct_ontime;
    if (v != null) g += `<rect x="${x(i)}" y="${y(v)}" width="${bw}" height="${H - B - y(v)}" fill="${HEX[band(v)]}"><title>${h12(h)} ${ampm(h)}: ${pct(v)} on time (${label})</title></rect>`;
    if (!small || i % 2 === 1) g += `<text x="${x(i) + bw / 2}" y="${H - 6}" text-anchor="middle">${h === 5 ? "5a" : h === 12 ? "12p" : h12(h)}</text>`;
  });
  g += `<line x1="${L}" x2="${W - R}" y1="${y(70)}" y2="${y(70)}" stroke="${HEX.alert}" stroke-dasharray="4 3"/>${small ? `<text class="ref" x="0" y="${y(70) + 3}">70%</text>` : `<text class="ref" x="${L + 2}" y="${y(70) - 4}">70% line</text>`}`;
  const pts = HOURS.map((h, i) => (county[i]?.otp_pct_ontime == null ? null : `${x(i) + bw / 2},${y(county[i].otp_pct_ontime)}`)).filter(Boolean);
  g += `<polyline points="${pts.join(" ")}" fill="none" stroke="${HEX.ink}" stroke-width="1.5"/>`;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="On time by hour: bars for this ${label}, line for the county">${g}</svg>`;
}
function hourSentence(name, rows, county) {
  const pairs = HOURS.map((h, i) => ({ h, v: rows[i]?.otp_pct_ontime, c: county[i]?.otp_pct_ontime }));
  const below = pairs.findIndex((p, i) => p.v != null && p.c != null && p.v < p.c && pairs[i + 1]?.v != null && pairs[i + 1].v < (pairs[i + 1].c ?? 101));
  let w = null;
  for (let i = 0; i < pairs.length - 1; i++) {
    if (pairs[i].v == null || pairs[i + 1].v == null) continue;
    const avg = (pairs[i].v + pairs[i + 1].v) / 2;
    if (!w || avg < w.avg) w = { i, avg };
  }
  if (!w) return "Too few observations by hour to describe the day.";
  const h0 = pairs[w.i].h, h1 = h0 + 2;
  const win = `${h12(h0)}${ampm(h0) === ampm(h1) ? "" : " " + ampm(h0)}–${h12(h1)} ${ampm(h1)}`;
  const start = below >= 0 ? `${name} drops below the county from ${h12(pairs[below].h)} ${ampm(pairs[below].h)}` : `${name} stays at or above the county most of the day`;
  return `${start} and is weakest at ${win}, when ${fraction(w.avg)} of arrivals are on time.`;
}
function crumb(parts, right) {
  return `<div class="crumb"><nav aria-label="Breadcrumb">${parts.map(([l, h], i) =>
    (i ? `<span>/</span>` : "") + (h ? `<a href="${h}">${esc(l)}</a>` : `<b>${esc(l)}</b>`)).join("")}</nav><span>${esc(right)}</span></div>`;
}
const kpi = (l, v, sub, cls = "") => `<div class="kpi"><small>${esc(l)}</small><b class="${cls}">${v}</b><em>${esc(sub)}</em></div>`;

/* ---------- map home (W1) ---------- */
S.home = { tab: "routes", sort: "worst", ssort: "busy", asort: "worst", sq: "", by: "otp", tp: false, view: null, scroll: {}, pageY: {} };
const BUCKETS = {
  otp: { val: (r) => r.otp_pct_ontime, labels: ["80% or more", "70 – 80%", "Under 70%"], cut: (v) => (v >= 80 ? 0 : v >= 70 ? 1 : 2), word: "on time" },
  late: { val: (r) => r.otp_pct_late, labels: ["Under 15% late", "15 – 25% late", "25% or more"], cut: (v) => (v < 15 ? 0 : v < 25 ? 1 : 2), word: "late" },
  early: { val: (r) => r.otp_pct_early, labels: ["Under 5% early", "5 – 10% early", "10% or more"], cut: (v) => (v < 5 ? 0 : v < 10 ? 1 : 2), word: "early" },
};
const CUT_TONE = ["good", "mid", "alert"];
const SORTS = [["worst", "Sort: least on time"], ["best", "Sort: most on time"], ["number", "Sort: route number"], ["trips", "Sort: most trips"]];
const SSORTS = [["busy", "Sort: busiest"], ["worst", "Sort: least on time"], ["best", "Sort: most on time"]];
const ASORTS = [["worst", "Sort: least on time"], ["best", "Sort: most on time"], ["name", "Sort: name"], ["busy", "Sort: busiest"]];
const periodPill = () => pill("period", [["all", "All day"], ...PERIODS.map(([k, l]) => [k, l])], S.period, "Time of day");
const dayPill = () => pill("day", DAYS.map(([k, l]) => [k, l]), S.day, "Service day");
let routeGeo = null;
const narrowMq = matchMedia("(max-width: 860px)");   // same width as in style.css
const isNarrow = () => narrowMq.matches;

async function viewHome(tab, sel) {
  if (tab !== "map") S.home.tab = tab;
  else if (sel) S.home.tab = "routes";   // #/map/<id> is always a route
  const side = S.home.tab;
  const base = tab === "map" ? "#/map" : `#/${side}`;
  const county = await api("/api/areas/county:king", fp());
  const cs = county.summary || {};
  let list = "", filters = "", summary = "";
  if (side === "routes") {
    let rows = S.routes.filter((r) => r.otp_pct_ontime != null);
    const sorters = { worst: (a, b) => a.otp_pct_ontime - b.otp_pct_ontime, best: (a, b) => b.otp_pct_ontime - a.otp_pct_ontime,
      number: (a, b) => routeNum(a) - routeNum(b) || a.short_name.localeCompare(b.short_name), trips: (a, b) => (b.otp_trips || 0) - (a.otp_trips || 0) };
    rows.sort(sorters[S.home.sort]);
    filters = periodPill() + pill("sort", SORTS, S.home.sort, "Sort routes") + dayPill();
    summary = `<span>${rows.filter((r) => isAlert(r.otp_pct_ontime)).length} of ${rows.length} routes under 70%</span><b>County ${pct(cs.otp_pct_ontime)}</b>`;
    list = rows.map((r) => `<a class="rrow ${r.route_id === sel ? "on" : ""}" href="${base}/${r.route_id}" data-id="${r.route_id}">${badge(r)}
      <div class="txt"><span>${esc(routeEnds(r.description).title)}</span><div class="bar ${tone(r.otp_pct_ontime)}"><i style="width:${r.otp_pct_ontime}%"></i></div></div>
      <div class="val"><b>${pct(r.otp_pct_ontime)}</b><small>${esc(lean(r))}</small></div></a>`).join("") || `<p class="empty">No routes have enough observations for this selection.</p>`;
  } else if (side === "stops") {
    const st = await api("/api/stations", { q: S.home.sq, limit: 60, ...fp() });
    const rows = [...st];
    if (S.home.ssort !== "busy") rows.sort((a, b) => (a.otp_pct_ontime == null) - (b.otp_pct_ontime == null) ||
      (S.home.ssort === "worst" ? a.otp_pct_ontime - b.otp_pct_ontime : b.otp_pct_ontime - a.otp_pct_ontime));
    filters = `<input class="find" type="search" data-chg="sq" value="${esc(S.home.sq)}" placeholder="Find a stop" aria-label="Find a stop">` + pill("ssort", SSORTS, S.home.ssort, "Sort stops") + periodPill();
    summary = `<span>${S.home.sq ? `${rows.length} stops match “${esc(S.home.sq)}”` : `${rows.length} busiest stops and stations`}</span><b>County ${pct(cs.otp_pct_ontime)}</b>`;
    const kind = (n) => (/Transit Center$/i.test(n) ? "TC" : /(Park (&|and) Ride|P&R)$/i.test(n) ? "P&R" : /Station$/i.test(n) ? "STN" : "STOP");
    list = rows.map((s) => `<a class="rrow" href="#/stops/${encodeURIComponent(s.station)}"><span class="badge ${tone(s.otp_pct_ontime)}">${kind(s.station)}</span>
      <div class="txt"><span>${esc(s.station)}</span><div class="bar ${tone(s.otp_pct_ontime)}"><i style="width:${s.otp_pct_ontime || 0}%"></i></div></div>
      <div class="val"><b>${pct(s.otp_pct_ontime)}</b><small>${s.otp_pct_ontime == null ? "not a timepoint" : `${N(s.arrivals)} arrivals`}</small></div></a>`).join("")
      || `<p class="empty">No stop matches “${esc(S.home.sq)}”.</p>`;
  } else {
    let rows = S.areas.filter((a) => a.kind === "city" && a.otp_pct_ontime != null);
    const sorters = { worst: (a, b) => a.otp_pct_ontime - b.otp_pct_ontime, best: (a, b) => b.otp_pct_ontime - a.otp_pct_ontime,
      name: (a, b) => a.name.localeCompare(b.name), busy: (a, b) => b.otp_n - a.otp_n };
    rows.sort(sorters[S.home.asort]);
    filters = periodPill() + pill("asort", ASORTS, S.home.asort, "Sort areas") + dayPill();
    summary = `<span>${rows.filter((a) => isAlert(a.otp_pct_ontime)).length} of ${rows.length} areas under 70%</span><b>County ${pct(cs.otp_pct_ontime)}</b>`;
    list = rows.map((a) => `<a class="rrow ${a.area_id === sel ? "on" : ""}" href="#/areas/${encodeURIComponent(a.area_id)}" data-id="${esc(a.area_id)}">
      <span class="badge ${tone(a.otp_pct_ontime)}">${fmt(a.otp_pct_ontime, 0)}</span>
      <div class="txt"><span>${esc(a.name.replace("Unincorporated King County", "Unincorporated King Co."))}</span><div class="bar ${tone(a.otp_pct_ontime)}"><i style="width:${a.otp_pct_ontime}%"></i></div></div>
      <div class="val"><b>${pct(a.otp_pct_ontime)}</b><small>${N(a.otp_n)} arrivals${a.otp_n < S.meta.thresholds.low_n ? " · low sample" : ""}</small></div></a>`).join("");
  }
  const B = BUCKETS[S.home.by];
  const counts = [0, 1, 2].map((i) => S.routes.filter((r) => B.val(r) != null && B.cut(B.val(r)) === i).length);
  const html = `<aside class="sidebar">
      <nav class="stabs">${[["routes", "Routes"], ["stops", "Stops"], ["areas", "Areas"]].map(([k, l]) =>
        `<a href="#/${k}" class="${k === side ? "on" : ""}">${l}</a>`).join("")}</nav>
      <div class="filters">${filters}</div><div class="summary">${summary}</div>
      <div class="rlist" id="rlist">${list}</div></aside>
    <div class="mapview"><div id="map" role="region" aria-label="Route map"></div><div class="grid"></div>
      <div class="mapctl">${seg("colorby", [["otp", "On time"], ["late", "Late"], ["early", "Early"]], S.home.by)}${periodPill()}</div>
      <div class="maplegend"><h4>${esc(up(`${DAY_ADJ[S.day] || "All-day"} ${B.word}`))}</h4>
        ${B.labels.map((l, i) => `<div class="t-${CUT_TONE[i]}"><i></i><span>${esc(l)}</span><em>${counts[i]}</em></div>`).join("")}</div>
      <div class="attrib">Route shapes: Metro GTFS · Not affiliated with King County Metro</div>
      <svg class="leader" id="leader" aria-hidden="true"></svg><div id="popslot"></div></div>`;
  const listOnly = !sel && tab !== "map";   // on narrow screens these pages are just the list; CSS hides the map
  return { cls: `v-home${sel ? " picked" : ""}${listOnly ? " listonly" : " mapfirst"}`, full: true, html, after: (el) => {
    if (listOnly && isNarrow()) {   // the page scrolls, not the list: keep the place while one of its items is open
      S.home.keep = false;
      if (S.home.pageY[side]) window.scrollTo(0, S.home.pageY[side]);
      S.leave = () => { S.home.pageY[side] = location.hash.split("/")[1] === side ? window.scrollY : 0; };
      return;
    }
    const rl = $("#rlist", el); rl.scrollTop = S.home.scroll[side] || 0;
    const on = $(".rrow.on", rl);   // scroll the list only, not the page
    if (on) { const dy = on.getBoundingClientRect().top - rl.getBoundingClientRect().top; if (dy < 0 || dy > rl.clientHeight - 40) rl.scrollTop += dy - rl.clientHeight / 2; }
    rl.addEventListener("scroll", () => (S.home.scroll[side] = rl.scrollTop));
    return drawHome({ sel: side === "areas" ? null : sel, areaId: side === "areas" ? sel : null, base, B, tok: S.tok });
  } };
}

async function drawHome({ sel, areaId, base, B, tok }) {
  routeGeo = routeGeo || await api("/api/routes/geojson");
  const [cityGeo, countyGeo] = await Promise.all([api("/api/areas/geojson", { kind: "city" }), api("/api/areas/geojson", { kind: "county" })]);
  const byId = Object.fromEntries(S.routes.map((r) => [r.route_id, r]));
  let pick = null;
  if (sel && byId[sel]) {
    const [d, stops, prof] = await Promise.all([api(`/api/routes/${sel}`, fp()), api(`/api/routes/${sel}/stops`, fp()), api(`/api/routes/${sel}/profile`, fp())]);
    pick = { d, stops, prof, r: byId[sel] };
  }
  let area = null;
  if (areaId) area = await api(`/api/areas/${encodeURIComponent(areaId)}`, fp());
  if (tok !== S.tok || !document.getElementById("map")) return;
  const map = baseMap("map", { cityGeo, countyGeo, zoom: true });
  if (S.home.view) map.setView(S.home.view.c, S.home.view.z, { animate: false }); else map.setView([47.62, -122.22], 11, { animate: false });
  S.leave = () => { S.home.view = { c: map.getCenter(), z: map.getZoom() }; killMap(map); };
  L.control.scale({ position: "bottomright", imperial: false, maxWidth: 118 }).addTo(map);
  const faded = !!(pick || area), narrow = isNarrow();
  const pad = (l, r) => (narrow ? { paddingTopLeft: [45, 70], paddingBottomRight: [45, 330] } : { paddingTopLeft: [l, 80], paddingBottomRight: [r, 150] });
  L.geoJSON(routeGeo, {
    filter: (f) => f.properties.part !== "out",
    style: (f) => { const r = byId[f.properties.route_id], v = r && B.val(r);
      return { color: v == null ? "#9aa3ad" : HEX[CUT_TONE[B.cut(v)]], weight: 2, opacity: faded ? 0.28 : 0.8 }; },
    onEachFeature: (f, l) => { const r = byId[f.properties.route_id];
      l.bindTooltip(`<b>${esc(f.properties.short_name)}</b> · ${r ? pct(B.val(r)) + " " + B.word : "no data"}`, { sticky: true, className: "tip" });
      l.on("click", (e) => { L.DomEvent.stop(e); location.hash = `${base === "#/routes" ? base : "#/map"}/${f.properties.route_id}`; }); },
  }).addTo(map);
  map.on("click", () => { if (pick || area) location.hash = base; });
  const slot = $("#popslot"), leader = $("#leader");
  if (area) {
    const shape = cityGeo.features.find((f) => f.properties.area_id === areaId);
    let b = null;
    if (shape) { const lay = L.geoJSON(shape, { style: { color: HEX.navy || HEX.none, weight: 2, fill: true, fillColor: HEX.none, fillOpacity: 0.06 }, interactive: false }).addTo(map); b = lay.getBounds(); }
    if (b && !S.home.keep) map.fitBounds(b, { ...pad(40, 380), animate: false });
    slot.innerHTML = areaPopover(area);
    placePopover(map, b, null);
  }
  if (pick) {
    const t = band(pick.d.summary?.otp_pct_ontime), col = HEX[t];
    const grp = routeOverlay(map, pick, col, { labels: true, tp: S.home.tp });
    if (!S.home.keep || !map.getBounds().contains(grp.bounds)) map.fitBounds(grp.bounds, { ...pad(60, 400), animate: false });
    slot.innerHTML = routePopover(pick);
    placePopover(map, grp.bounds, grp.anchor);
  }
  S.home.keep = false;
  function placePopover(m, bounds, anchor) {
    const pop = slot.firstElementChild; if (!pop || narrow) return;   // on narrow screens CSS docks it to the bottom
    const W = m.getSize().x, H = m.getSize().y, pw = pop.offsetWidth, ph = pop.offsetHeight;
    const ne = bounds ? m.latLngToContainerPoint(bounds.getNorthEast()) : { x: W - pw - 80, y: 80 };
    const c = bounds ? m.latLngToContainerPoint(bounds.getCenter()) : { y: H / 2 };
    const left = Math.max(16, Math.min(ne.x + 60, W - pw - 60)), top = Math.max(60, Math.min(c.y - ph / 3, H - ph - 50));
    pop.style.left = `${left}px`; pop.style.top = `${top}px`;
    const draw = () => {
      if (!anchor) { leader.innerHTML = ""; return; }
      const a = m.latLngToContainerPoint(anchor);
      if (a.x < 0 || a.y < 0 || a.x > W || a.y > H || a.x > left - 20) { leader.innerHTML = ""; return; }
      const py = Math.max(top + 24, Math.min(a.y, top + ph - 24)), mx = left - 24;
      leader.innerHTML = `<polyline points="${a.x},${a.y} ${mx},${a.y} ${mx},${py} ${left},${py}" fill="none" stroke="${HEX.ink}" stroke-width="1"/>`;
    };
    draw(); m.on("move zoom", draw);
  }
}

/* removing a map with a canvas redraw still queued throws inside Leaflet, so cancel the redraw first */
function killMap(map) {
  const r = map.options.renderer;
  if (r?._redrawRequest) { L.Util.cancelAnimFrame(r._redrawRequest); r._redrawRequest = null; }
  map.off(); map.remove();
}
function baseMap(id, { cityGeo, countyGeo, zoom = false, interactive = true }) {
  const map = L.map(id, { zoomControl: false, attributionControl: false, renderer: L.canvas({ tolerance: 6 }), zoomSnap: 0.25,
    dragging: interactive, scrollWheelZoom: interactive, doubleClickZoom: interactive, boxZoom: false, keyboard: interactive });
  if (zoom) L.control.zoom({ position: "topright" }).addTo(map);
  L.geoJSON(countyGeo, { style: { color: HEX.slate, weight: 1, dashArray: "4 4", fill: false, opacity: 0.5 }, interactive: false }).addTo(map);
  const big = new Set(S.areas.filter((a) => a.kind === "city" && a.otp_n >= 5000 && !/^Unincorporated/.test(a.name)).map((a) => a.area_id));
  cityGeo.features.forEach((f) => { if (!big.has(f.properties.area_id)) return;
    L.marker(L.geoJSON(f).getBounds().getCenter(), { interactive: false, icon: L.divIcon({ className: "place", html: esc(up(f.properties.name.replace(" Island", " Is."))), iconSize: null }) }).addTo(map); });
  return map;
}
const tagIcon = (cls, text, side = "r") => L.divIcon({ className: "", iconSize: [0, 0], html:
  `<span class="tag ${cls}" style="position:absolute;top:0;${side === "r" ? "left:10px" : "right:10px"};transform:translateY(-50%)">${esc(up(text))}</span>` });
/* selected route: tone line over a map-paper casing, white timepoints ringed in the route colour */
function routeOverlay(map, pick, col, { labels = true, tp = false } = {}) {
  const grp = L.featureGroup().addTo(map);
  pick.d.shapes.forEach((s) => s.geojson_in_kc && L.geoJSON(s.geojson_in_kc, { style: { color: HEX.paper, weight: 11, opacity: 1 }, interactive: false }).addTo(grp));
  pick.d.shapes.forEach((s) => s.geojson_in_kc && L.geoJSON(s.geojson_in_kc, { style: { color: col, weight: 5.5, opacity: 1 }, interactive: false }).addTo(grp));
  const tps = pick.stops.filter((x) => x.timepoint && x.in_king_county !== 0);
  const worst = tps.filter((x) => x.otp_pct_ontime != null).reduce((a, b) => (!a || b.otp_pct_ontime < a.otp_pct_ontime ? b : a), null);
  tps.forEach((x) => L.circleMarker([x.lat, x.lon], x === worst ? { radius: 7, color: HEX.paper, weight: 2, fillColor: HEX.ink, fillOpacity: 1 }
    : { radius: 4.5, color: col, weight: 2, fillColor: "#fff", fillOpacity: 1 })
    .bindTooltip(`${esc(x.name)} · ${pct(x.otp_pct_ontime)} on time`, { className: "tip" }).on("click", (e) => L.DomEvent.stop(e)).addTo(grp));
  const bounds = grp.getBounds(), midLon = bounds.getCenter().lng;
  if (labels) {
    const order = pick.prof.filter((p) => p.timepoint && p.direction_id === pick.prof[0]?.direction_id);
    const ends = [order[0], order[order.length - 1]].filter(Boolean).map((p) => tps.find((t) => t.stop_id === p.stop_id)).filter(Boolean);
    ends.forEach((x) => x !== worst && L.marker([x.lat, x.lon], { interactive: false, icon: tagIcon("", stationName(x.name), x.lon < midLon ? "l" : "r") }).addTo(grp));
    if (tp) tps.forEach((x) => x !== worst && !ends.includes(x) && L.marker([x.lat, x.lon], { interactive: false, icon: tagIcon("light", `${stationName(x.name)} ${pct(x.otp_pct_ontime)}`, x.lon < midLon ? "l" : "r") }).addTo(grp));
    if (worst) L.marker([worst.lat, worst.lon], { interactive: false, icon: tagIcon("alert", `${stationName(worst.name)} ${pct(worst.otp_pct_ontime)}`, worst.lon <= midLon ? "l" : "r") }).addTo(grp);
  }
  const east = tps.reduce((a, b) => (!a || b.lon > a.lon ? b : a), null);
  return { bounds, worst, anchor: east ? L.latLng(east.lat, east.lon) : null };
}
function periodCols(by) {
  return `<div class="cols">${PERIODS.map(([k, , a]) => { const v = by.find((x) => x.period === k)?.otp_pct_ontime;
    return `<div class="${tone(v)}"><b class="${isAlert(v) ? "alert-ink" : ""}">${v == null ? "—" : fmt(v, 0)}</b><i style="height:${v == null ? 0 : Math.max(3, (v - 40) * 0.9)}px"></i><small>${a}</small></div>`; }).join("")}</div>`;
}
function routePopover(pick) {
  const s = pick.d.summary || {}, ends = routeEnds(pick.r.description), t = tone(s.otp_pct_ontime);
  const tps = pick.stops.filter((x) => x.timepoint && x.otp_pct_ontime != null);
  const worst = tps.reduce((a, b) => (!a || b.otp_pct_ontime < a.otp_pct_ontime ? b : a), null);
  const when = S.period === "all" ? "" : ` ${periodRange(S.period)}`;
  return `<div class="popover ${t}" role="dialog" aria-label="Route ${esc(pick.r.short_name)}"><div class="stripe"></div>
    <div class="head">${badge(pick.r, s.otp_pct_ontime)}<div><b>${esc(ends.title)}</b><small>${esc([ends.via, `${N(pick.d.trips?.trips_scheduled ?? s.otp_trips)} trips`].filter(Boolean).join(" · "))}</small></div>
      <a class="close" href="${location.hash.split("/").slice(0, 2).join("/")}" aria-label="Close">✕</a></div>
    <div class="stats"><div><small>On time</small><b class="${isAlert(s.otp_pct_ontime) ? "alert-ink" : ""}">${pct(s.otp_pct_ontime)}</b></div>
      <div><small>Late</small><b>${pct(s.otp_pct_late)}</b></div><div><small>Typical delay</small><b>${mins(s.delay_median_min)}</b></div>
      <div><small>1 in 10</small><b>${mins(s.delay_p90_min)}</b></div></div>
    <div class="byperiod"><small>On time by time of day</small>${periodCols(pick.d.by_period)}</div>
    ${worst ? `<div class="worststop"><i></i><span>Worst${esc(when)}: ${esc(stationName(worst.name))}, ${pct(worst.otp_pct_ontime)} on time</span></div>` : ""}
    <div class="acts"><a class="btn solid" href="#/route/${pick.r.route_id}">Open route page →</a><button class="btn" data-act="tps">${S.home.tp ? "Hide timepoints" : "Show timepoints"}</button></div></div>`;
}
function areaPopover(a) {
  const s = a.summary || {}, t = tone(s.otp_pct_ontime);
  const routes = a.routes.filter((r) => r.otp_pct_ontime != null && r.otp_n >= S.meta.thresholds.low_n).sort((x, y) => x.otp_pct_ontime - y.otp_pct_ontime);
  const w = routes[0];
  return `<div class="popover ${t}" role="dialog" aria-label="${esc(a.area.name)}"><div class="stripe"></div>
    <div class="head"><span class="badge ${t}">${fmt(s.otp_pct_ontime, 0)}</span><div><b>${esc(a.area.name)}</b><small>${N(s.otp_n)} timepoint arrivals · ${a.routes.length} routes</small></div>
      <a class="close" href="#/areas" aria-label="Close">✕</a></div>
    <div class="stats"><div><small>On time</small><b class="${isAlert(s.otp_pct_ontime) ? "alert-ink" : ""}">${pct(s.otp_pct_ontime)}</b></div>
      <div><small>Late</small><b>${pct(s.otp_pct_late)}</b></div><div><small>Typical delay</small><b>${mins(s.delay_median_min)}</b></div>
      <div><small>1 in 10</small><b>${mins(s.delay_p90_min)}</b></div></div>
    <div class="byperiod"><small>On time by time of day</small>${periodCols(a.by_period)}</div>
    ${w ? `<div class="worststop"><i></i><span>Least on time here: route ${esc(w.short_name)}, ${pct(w.otp_pct_ontime)}</span></div>` : ""}
    <div class="acts">${w ? `<a class="btn solid" href="#/route/${w.route_id}">Route ${esc(w.short_name)} page →</a>` : ""}<a class="btn" href="#/areas">Close</a></div></div>`;
}

/* ---------- route page (W2) ---------- */
S.rp = { dir: "both", tp: null, id: null };
async function viewRoute([id]) {
  const P = { day_type: S.day, period: "all" };
  const [d, county, chours] = await Promise.all([api(`/api/routes/${id}`, P), api("/api/areas/county:king", P), api("/api/county/hours", { day_type: S.day })]);
  const r = d.route, s = d.summary || {}, cs = county.summary || {}, ends = routeEnds(r.description), t = tone(s.otp_pct_ontime);
  if (S.rp.id !== id) { S.rp = { dir: "both", tp: null, id }; }
  const per = d.by_period.filter((p) => p.period !== "all");
  const worstP = per.filter((p) => p.otp_pct_ontime != null).reduce((a, b) => (!a || b.otp_pct_ontime < a.otp_pct_ontime ? b : a), null);
  const tpPeriod = S.rp.tp || worstP?.period || "all";
  const TP = { day_type: S.day, period: tpPeriod };
  const [stops, prof] = await Promise.all([api(`/api/routes/${id}/stops`, TP), api(`/api/routes/${id}/profile`, TP)]);
  const dayKey = S.day === "all" ? "weekday" : S.day;
  const hrs = HOURS.map((h) => d.hour_heatmap.find((x) => x.hour === h && x.day_type === dayKey));
  const ch = HOURS.map((h) => chours.find((x) => x.hour === h));
  const tr = d.trips || {};
  const days = dayCount(S.day);
  const dayAdj = DAY_ADJ[S.day];

  // directions, named after their last timepoint
  const endParts = ends.full.split(" – ");
  const dirs = [0, 1].filter((x) => prof.some((p) => p.direction_id === x && p.timepoint));
  const toward = (dir) => {
    const name = stationName([...prof.filter((p) => p.direction_id === dir && p.timepoint)].pop()?.name);
    const end = [endParts[0], endParts[endParts.length - 1]].find((e) => e && name.toLowerCase().startsWith(e.split(" ")[0].toLowerCase()));
    return end ? stationName(end) : name;
  };
  if (S.rp.dir !== "both" && !dirs.includes(Number(S.rp.dir))) S.rp.dir = "both";
  const byStop = Object.fromEntries(stops.map((x) => [x.stop_id, x]));
  const showDirs = S.rp.dir === "both" ? dirs : [Number(S.rp.dir)];
  const lines = showDirs.map((dir) => ({ dir, line: prof.filter((p) => p.direction_id === dir && p.timepoint).map((p) => ({ ...p, otp: byStop[p.stop_id] })) }));
  const scored = lines.flatMap((l) => l.line).filter((p) => p.otp?.otp_pct_ontime != null);
  const worst = scored.reduce((w, p) => (!w || p.otp.otp_pct_ontime < w.otp.otp_pct_ontime ? p : w), null);
  const tpRows = (line) => line.map((p, i) => {
    const v = p.otp?.otp_pct_ontime, last = i === line.length - 1, first = i === 0, isW = p === worst;
    const off = p.sched_min != null && line[0].sched_min != null ? `+${p.sched_min - line[0].sched_min} min` : "—";
    const col = HEX[band(s.otp_pct_ontime)];
    const svg = `<svg width="36" height="100%" aria-hidden="true"><line x1="18" x2="18" y1="${first ? "50%" : 0}" y2="${last ? "50%" : "100%"}" stroke="${col}" stroke-width="4"/>
      <circle cx="18" cy="50%" r="${isW ? 6 : 5}" fill="${isW ? HEX.ink : "#fff"}" stroke="${isW ? HEX.paper : col}" stroke-width="2.5"/></svg>`;
    const st = stationOf(p.name);
    return `<tr class="${isW ? "worst" : ""}" data-href="#/stops/${encodeURIComponent(st)}" title="Open ${esc(st)}"><td class="ln">${svg}</td><td class="l">${esc(p.name.replace(/ - Bay \w+$/, ""))}</td>
      <td class="sched">${off}</td>
      <td>${v == null ? `<span class="ns">${last ? "Last stop, not scored" : "Too few arrivals"}</span>`
        : `<span class="ot"><span class="bar ${tone(v)}"><i style="width:${v}%"></i></span><b class="${isW ? "alert-ink" : ""}">${pct(v)}</b></span>`}</td>
      <td>${last && v == null ? "—" : mins(p.delay_median_min)}</td><td class="${isW ? "alert-ink" : ""}" style="${isW ? "font-weight:600" : ""}">${last && v == null ? "—" : mins(p.delay_p90_min)}</td></tr>`;
  }).join("");
  const tpHead = `<tr><th></th><th class="l">Stop</th><th style="width:110px">Scheduled</th><th style="width:300px">On time</th><th style="width:120px">Typical delay</th><th style="width:120px">1 trip in 10</th></tr>`;
  const tpTables = lines.map(({ dir, line }) => `${lines.length > 1 ? `<div class="tpdir">Toward ${esc(toward(dir))}</div>` : ""}
    ${line.length ? `<table class="tps"><thead>${tpHead}</thead><tbody>${tpRows(line)}</tbody></table>` : `<p class="note">No timepoints recorded for this direction.</p>`}`).join("");
  const tpTitle = ["Timepoints", tpPeriod === "all" ? "All day" : periodRange(tpPeriod), lines.length === 1 ? `Toward ${toward(lines[0].dir)}` : ""].filter(Boolean).join(" · ");

  // time-of-day table and the connection callout
  const p90max = per.filter((p) => p.delay_p90_min != null).reduce((a, b) => (!a || b.delay_p90_min > a.delay_p90_min ? b : a), null);
  const todRows = PERIODS.map(([k, l]) => { const p = per.find((x) => x.period === k) || {};
    return `<tr><td>${l}</td><td class="fig ${isAlert(p.otp_pct_ontime) ? "alert-ink" : ""}">${pct(p.otp_pct_ontime)}</td><td>${mins(p.delay_median_min)}</td>
      <td class="${p === p90max ? "alert-ink" : ""}">${mins(p.delay_p90_min)}</td><td class="n">${p.otp_n ?? "—"}</td></tr>`; }).join("");
  const callout = p90max ? `Planning a connection ${periodRange(p90max.period)}? On 1 trip in 10 the bus is ${fmt(p90max.delay_p90_min)} min or more late.` : "";

  // other routes in the same band
  const b = band(s.otp_pct_ontime);
  const others = S.routes.filter((x) => x.route_id !== id && x.otp_pct_ontime != null && x.otp_n >= S.meta.thresholds.low_n && band(x.otp_pct_ontime) === b).sort((a, c) => a.otp_pct_ontime - c.otp_pct_ontime).slice(0, 5);
  const otherTitle = { alert: "Other routes under 70%", mid: "Other routes at 70–80%", good: "Other routes at 80% or more", none: "Other routes" }[b];
  const neverSeen = tr.trips_not_seen || 0, cancelled = tr.trips_canceled_in_feed || 0;
  const outcomeNote = !tr.trips_scheduled ? "No scheduled trips fell inside the observed period."
    : neverSeen + cancelled === 0 ? "Every scheduled trip appeared in the live feed, so the on-time figures cover the whole timetable."
    : `${N(neverSeen)} trips (${pct(tr.pct_not_seen)}) never appeared in the live feed. They may have been cancelled or dropped by the feed, and are not counted as on time or late.`;
  const diff = s.otp_pct_ontime != null && cs.otp_pct_ontime != null ? s.otp_pct_ontime - cs.otp_pct_ontime : null;

  S.rp.csv = () => csvOf([["direction", "stop", "scheduled_min", "on_time_pct", "median_late_min", "p90_late_min"],
    ...lines.flatMap(({ dir, line }) => line.map((p) => [toward(dir), p.name, p.sched_min ?? "", p.otp?.otp_pct_ontime ?? "", p.delay_median_min ?? "", p.delay_p90_min ?? ""]))]);
  S.rp.file = `route-${r.short_name}-${S.day}-${tpPeriod}.csv`;

  const html = `${crumb([["Routes", "#/routes"], [r.short_name]], `Observed ${(DAYS.find((x) => x[0] === S.day)?.[2] || "").toLowerCase()} ${span()} · ${N(s.otp_n)} timepoint arrivals`)}
    <div class="phead"><div class="enamel ${t}"><span>${esc(r.short_name)}</span></div>
      <div class="ttl"><h1>${esc(ends.full)}</h1><p>${N(tr.trips_scheduled)} ${dayAdj} trips scheduled, about ${N(Math.round((tr.trips_scheduled || 0) / Math.max(1, days)))} a day in both directions</p></div>
      <div class="acts"><button class="btn" data-act="csv">Download CSV</button><button class="btn" data-act="copy">Copy link</button><a class="btn solid" href="#/map/${r.route_id}">Show on map</a></div></div>
    <div class="pctl">${dirs.length > 1 ? seg("dir", [...dirs.map((x) => [String(x), `Toward ${toward(x)}`]), ["both", "Both"]], String(S.rp.dir)) : ""}
      ${seg("day", DAYS.slice(0, 3).map(([k, l]) => [k, l]), S.day)}</div>
    <nav class="ptabs" id="ptabs">${[["overview", "Overview"], ["timepoints", "Timepoints"], ["hour", "By hour"], ["trips", "Trip outcomes"]].map(([k, l], i) =>
      `<a href="#/route/${id}" data-scroll="sec-${k}" class="${i ? "" : "on"}">${l}</a>`).join("")}<a href="#/method">Method</a></nav>
    <div class="content">
      <div class="kpis" id="sec-overview">
        ${kpi("On time", pct(s.otp_pct_ontime), `County ${pct(cs.otp_pct_ontime)}  ·  ${diff == null ? "—" : `${diff < 0 ? "−" : "+"}${fmt(Math.abs(diff))} pts`}`, isAlert(s.otp_pct_ontime) ? "alert-ink" : "")}
        ${kpi("Late", pct(s.otp_pct_late), `More than ${fmt(S.meta.thresholds.late_s / 60)} min late`)}
        ${kpi("Early", pct(s.otp_pct_early), `More than ${fmt(-S.meta.thresholds.early_s / 60)} min early`)}
        ${kpi("Typical delay", mins(s.delay_median_min), "Median, all stops")}
        ${kpi("1 trip in 10", s.delay_p90_min == null ? "—" : `${fmt(s.delay_p90_min)} min late`, "90th percentile")}</div>
      <div class="row" id="sec-hour">
        <section class="card grow"><div class="ch"><h2>On time by hour</h2><span>Bars: route ${esc(r.short_name)} · line: county</span></div>
          ${hourChart(hrs, ch)}<p class="lede">${esc(hourSentence(`Route ${r.short_name}`, hrs, ch))}</p></section>
        <section class="card" style="width:480px;flex-shrink:0"><div class="ch"><h2>Time of day</h2></div>
          <table class="tbl"><thead><tr><th>Period</th><th>On time</th><th>Typical</th><th>1 in 10</th><th>Arrivals</th></tr></thead><tbody>${todRows}</tbody></table>
          ${callout ? `<div class="callout">${esc(callout)}</div>` : ""}</section></div>
      <section class="card" id="sec-timepoints"><div class="ch"><h2>${esc(tpTitle)}</h2>
          <span>Sorted in route order · tap a stop for its own page &nbsp; ${pill("tpperiod", [["all", "All day"], ...PERIODS.map(([k, l]) => [k, l])], tpPeriod, "Timepoint period")}</span></div>
        ${tpTables}</section>
      <div class="row">
        <section class="card" style="width:560px;flex-shrink:0"><div class="ch"><h2>Where it runs</h2></div>
          <div class="minimap"><div id="mini" role="img" aria-label="Map of route ${esc(r.short_name)}"></div><div class="grid"></div></div>
          <div class="ch"><span>Dimmed lines are other routes.</span><a class="morelink" href="#/map/${r.route_id}">Open full map →</a></div></section>
        <div class="stackcol">
          <section class="card" id="sec-trips"><div class="ch"><h2>Trip outcomes</h2><span>${esc(DAYS.find((x) => x[0] === S.day)?.[2] || "")}, all periods</span></div>
            <div class="outcomes"><div><small>Scheduled</small><b>${N(tr.trips_scheduled)}</b></div>
              <div><small>Seen in feed</small><b class="good-ink">${N(tr.trips_seen)} · ${pct(tr.pct_seen).replace(".0%", "%")}</b></div>
              <div><small>Cancelled in feed</small><b>${N(tr.trips_canceled_in_feed)}</b></div><div><small>Never seen</small><b>${N(tr.trips_not_seen)}</b></div></div>
            <p class="note">${esc(outcomeNote)}</p></section>
          <section class="card"><div class="ch"><h2>${esc(otherTitle)}</h2><span>${esc(DAYS.find((x) => x[0] === S.day)?.[1] || "")}, all day</span></div>
            <div class="others">${others.map((x) => `<a href="#/route/${x.route_id}">${badge(x)}<span>${esc(routeEnds(x.description).title)}</span><b>${pct(x.otp_pct_ontime)}</b><em>→</em></a>`).join("") || `<p class="note">No other routes in this band.</p>`}</div></section>
        </div></div>
    </div>`;
  return { cls: "v-page", html, after: async (el) => {
    const tok = S.tok;
    el.querySelectorAll("tr[data-href]").forEach((tr) => tr.addEventListener("click", () => (location.hash = tr.dataset.href)));
    const tabs = [...el.querySelectorAll("#ptabs [data-scroll]")];
    tabs.forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); document.getElementById(a.dataset.scroll)?.scrollIntoView({ behavior: "smooth" }); }));
    const onScroll = () => { let cur = tabs[0], best = -Infinity;
      tabs.forEach((a) => { const top = document.getElementById(a.dataset.scroll)?.getBoundingClientRect().top; if (top != null && top < 140 && top > best) { best = top; cur = a; } });
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) cur = tabs[tabs.length - 1];
      tabs.forEach((a) => a.classList.toggle("on", a === cur)); };
    window.addEventListener("scroll", onScroll, { passive: true });
    S.leave = () => window.removeEventListener("scroll", onScroll);
    // mini map
    routeGeo = routeGeo || await api("/api/routes/geojson");
    const [cityGeo, countyGeo, rstops, rprof] = await Promise.all([api("/api/areas/geojson", { kind: "city" }), api("/api/areas/geojson", { kind: "county" }),
      api(`/api/routes/${id}/stops`, P), api(`/api/routes/${id}/profile`, P)]);
    if (tok !== S.tok || !document.getElementById("mini")) return;
    const map = baseMap("mini", { cityGeo, countyGeo, interactive: false });
    const byId = Object.fromEntries(S.routes.map((x) => [x.route_id, x]));
    L.geoJSON(routeGeo, { filter: (f) => f.properties.part !== "out" && f.properties.route_id !== id, interactive: false,
      style: (f) => { const v = byId[f.properties.route_id]?.otp_pct_ontime; return { color: v == null ? "#9aa3ad" : HEX[band(v)], weight: 1.5, opacity: 0.28 }; } }).addTo(map);
    const g = routeOverlay(map, { d, stops: rstops, prof: rprof, r }, HEX[band(s.otp_pct_ontime)], { labels: true });
    map.fitBounds(g.bounds, { padding: [30, 30], animate: false });
    const prev = S.leave; S.leave = () => { prev(); killMap(map); };
  } };
}

/* ---------- stop page ---------- */
const sumCounts = (rows) => {
  const t = { otp_n: 0, otp_early: 0, otp_ontime: 0, otp_late: 0, delay_n: 0 };
  rows.forEach((r) => r && Object.keys(t).forEach((k) => (t[k] += r[k] || 0)));
  const ok = t.otp_n >= S.meta.thresholds.min_n;
  return { ...t, otp_pct_ontime: ok ? 100 * t.otp_ontime / t.otp_n : null, otp_pct_late: ok ? 100 * t.otp_late / t.otp_n : null,
    otp_pct_early: ok ? 100 * t.otp_early / t.otp_n : null };
};
const plus = (v) => (v == null ? "—" : `${v < 0 ? "−" : "+"}${fmt(Math.abs(v))} min`);
const bayName = (n) => (n.match(/ - (Bay \w+)$/)?.[1] || "All routes");
async function viewStop([station]) {
  const P = { day_type: S.day, period: S.period };
  const found = await api("/api/stations", { q: station, limit: 50, ...P });
  const st = found.find((g) => g.station === station) || found[0];
  if (!st) return { cls: "v-page", html: `${crumb([["Stops", "#/stops"], [station]], "")}<p class="loading">No stop found for “${esc(station)}”.</p>` };
  const [details, chours] = await Promise.all([Promise.all(st.stops.map((x) => api(`/api/stops/${x.stop_id}`, P))), api("/api/county/hours", { day_type: S.day })]);
  const ds = details.filter((d) => d.summary || d.by_route.length);
  const all = sumCounts(ds.map((d) => d.summary));
  const dayKey = S.day === "all" ? "weekday" : S.day;
  const hours = HOURS.map((h) => sumCounts(ds.map((d) => d.by_hour.find((x) => x.hour === h && x.day_type === dayKey))));
  const ch = HOURS.map((h) => chours.find((x) => x.hour === h));
  const rname = (id) => S.routes.find((r) => r.route_id === id);
  const bays = ds.map((d) => ({ name: bayName(d.stop.name), rows: d.by_route.filter((r) => r.otp_pct_ontime != null || r.delay_median_min != null)
    .map((r) => ({ ...r, route: rname(r.route_id) })).filter((r) => r.route).sort((a, b) => (a.otp_pct_ontime ?? 999) - (b.otp_pct_ontime ?? 999)) }))
    .filter((b) => b.rows.length).sort((a, b) => (parseInt(a.name.slice(4), 10) || 0) - (parseInt(b.name.slice(4), 10) || 0));
  const served = new Map(); details.forEach((d) => d.routes.forEach((r) => served.set(r.route_id, r)));
  const isTp = details.some((d) => d.routes.some((r) => r.timepoint));
  const bayList = bays.filter((b) => b.name.startsWith("Bay ")).map((b) => b.name.slice(4));
  const kindM = st.station.match(/^(.*?)\s+(Transit Center|Station|Park and Ride|Park & Ride)$/i);
  const short = /Transit Center/i.test(kindM?.[2] || "") ? "TC" : /Station/i.test(kindM?.[2] || "") ? "STN" : kindM ? "P&R" : "STOP";
  const sub = [st.city, bayList.length ? `Bay${bayList.length > 1 ? "s" : ""} ${bayList.length > 1 ? bayList.slice(0, -1).join(", ") + " & " + bayList.slice(-1) : bayList[0]}` : "",
    isTp ? "Timepoint" : "Not a timepoint: on-time figures come from routes that time here", `${served.size} routes`].filter(Boolean).join(" · ");
  const lowH = hours.map((h, i) => ({ ...h, hour: HOURS[i] })).reduce((acc, h) => { if (isAlert(h.otp_pct_ontime)) acc.cur.push(h); else acc.cur = []; if (acc.cur.length > acc.best.length) acc.best = [...acc.cur]; return acc; }, { cur: [], best: [] }).best;
  const hs = hours.map((h, i) => ({ ...h, hour: HOURS[i] })).filter((h) => h.otp_pct_ontime != null);
  const worstH = hs.reduce((a, b) => (!a || b.otp_pct_ontime < a.otp_pct_ontime ? b : a), null);
  const rows = bays.flatMap((b) => b.rows.filter((r) => r.otp_pct_ontime != null && r.otp_n >= S.meta.thresholds.low_n).map((r) => ({ ...r, bay: b.name })));
  const worstR = rows.reduce((a, b) => (!a || b.otp_pct_late > a.otp_pct_late ? b : a), null);
  const bestR = rows.reduce((a, b) => (!a || b.otp_pct_late < a.otp_pct_late ? b : a), null);
  const runTxt = lowH.length ? `${h12(lowH[0].hour)}–${h12(lowH[lowH.length - 1].hour + 1)} ${ampm(lowH[lowH.length - 1].hour + 1)}` : null;
  const means = [
    ["Worst hours", worstH ? (runTxt ? `${runTxt}. At ${h12(worstH.hour)} ${ampm(worstH.hour)} only ${fmt(worstH.otp_pct_ontime, 0)}% of arrivals are on time.`
      : `No hour falls under 70% on time; the weakest is ${h12(worstH.hour)} ${ampm(worstH.hour)} at ${fmt(worstH.otp_pct_ontime, 0)}%.`) : "Too few observations by hour.", lowH.length > 0],
    ["Worst route", worstR ? `Route ${worstR.route.short_name}${worstR.bay.startsWith("Bay") ? ` at ${worstR.bay}` : ""}: ${fmt(worstR.otp_pct_late)}% of arrivals late${worstR.delay_p90_min != null ? `, 1 in 10 more than ${Math.round(worstR.delay_p90_min)} min late` : ""}.` : "Too few observations.", !!worstR],
    ["Most dependable", bestR ? `Route ${bestR.route.short_name}${bestR.bay.startsWith("Bay") ? ` at ${bestR.bay}` : ""}: only ${fmt(bestR.otp_pct_late)}% late${bestR.otp_pct_early > 10 ? `, but ${fmt(bestR.otp_pct_early)}% early, so arrive a little ahead.` : "."}` : "Too few observations.", false],
  ];
  const html = `${crumb([["Stops", "#/stops"], [stationName(st.station)]], `${DAYS.find((x) => x[0] === S.day)?.[2]} ${span()} · ${periodName(S.period).toLowerCase()} · ${N(all.otp_n)} timepoint arrivals`)}
    <div class="phead"><div class="enamel sm ${tone(all.otp_pct_ontime)}"><span>${short}</span></div>
      <div class="ttl"><h1>${esc(st.station)}</h1><p>${esc(sub)}</p></div>
      <div class="acts"><button class="btn" data-act="copy">Copy link</button></div></div>
    <div class="pctl">${seg("day", DAYS.slice(0, 3).map(([k, l]) => [k, l]), S.day)}${seg("period", [["all", "All day"], ...PERIODS.map(([k, l]) => [k, l])], S.period)}</div>
    <div class="content">
      <div class="kpis">${kpi("On time", pct(all.otp_pct_ontime), "Timepoint arrivals", isAlert(all.otp_pct_ontime) ? "alert-ink" : "")}
        ${kpi("Late", pct(all.otp_pct_late), `More than ${fmt(S.meta.thresholds.late_s / 60)} min late`)}${kpi("Early", pct(all.otp_pct_early), `More than ${fmt(-S.meta.thresholds.early_s / 60)} min early`)}
        ${kpi("Arrivals", N(all.delay_n), "All routes, all bays")}${kpi("Routes", N(served.size), bays.length > 1 ? `${bays.length} bays` : "One stop")}</div>
      <div class="row stretch">
        <section class="card grow"><div class="ch"><h2>On time by hour</h2><span>Bars: this stop · line: county</span></div>${hourChart(hours, ch, { label: "stop" })}
          <p class="lede">${esc(hourSentence(stationName(st.station), hours, ch))}</p></section>
        <section class="card" style="width:480px;flex-shrink:0"><div class="ch"><h2>For a rider here</h2></div>
          <div class="means" style="grid-template-columns:1fr">${means.map(([h, t, a]) => `<div class="${a ? "alert" : ""}"><h3>${esc(h)}</h3><p>${esc(t)}</p></div>`).join("")}</div></section></div>
      <div class="bays">${bays.map((b) => `<section class="card"><div class="ch"><h2>${esc(b.name)}</h2><span>${b.rows.length} routes</span></div>
        <table class="tbl"><thead><tr><th>Route</th><th>On time</th><th>Late</th><th>Typical</th><th>1 in 10</th><th>Arrivals</th></tr></thead><tbody>
        ${b.rows.map((r) => `<tr><td><a href="#/route/${r.route_id}">${badge(r.route, r.otp_pct_ontime)}</a></td><td class="fig ${isAlert(r.otp_pct_ontime) ? "alert-ink" : ""}">${pct(r.otp_pct_ontime)}</td>
          <td>${pct(r.otp_pct_late)}</td><td>${plus(r.delay_median_min)}</td><td>${plus(r.delay_p90_min)}</td><td class="n">${N(r.otp_n || r.delay_n)}</td></tr>`).join("")}</tbody></table></section>`).join("")}</div>
      <section class="card"><div class="ch"><h2>Routes serving this stop</h2><span>Open a route for its timepoints</span></div>
        <div class="serving">${[...served.values()].sort((a, b) => routeNum(a) - routeNum(b)).map((x) => { const rr = rname(x.route_id) || x;
          return `<a href="#/route/${x.route_id}">${badge(rr)}<span>${esc(routeEnds(x.description).title)}</span><em class="muted">→</em></a>`; }).join("")}</div>
        <p class="note">Delay figures cover arrivals at this stop only. Routes with under ${S.meta.thresholds.min_n} arrivals in the period are left out.</p></section>
    </div>`;
  return { cls: "v-page", html };
}

/* ---------- method & sources ---------- */
async function viewMethod([sub]) {
  const m = S.meta, t = m.thresholds;
  const days = Object.values(m.service_dates);
  const cnt = (k) => days.filter((d) => d === k).length;
  const county = await api("/api/areas/county:king", { day_type: "all", period: "all" });
  const up = await getJSON(new URL("/api/update", location.origin)).catch(() => null);   // not api(), which caches
  const when = (iso) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
  const upText = !up ? "Update status is unavailable." : up.published ? `Figures built ${when(up.figures_built)}. This public copy was published ${when(up.published)} and is updated by hand.` : [
    `Figures built ${when(up.figures_built)}.`,
    up.running ? "Checking for new days now." : up.last_checked ? `Last checked for new days ${when(up.last_checked)}.` : "",
    up.automatic ? "" : "Automatic updates are off.",
  ].filter(Boolean).join(" ");
  const ex = S.routes.find((r) => r.short_name === "250") || S.routes.filter((r) => r.otp_pct_ontime != null).sort((a, b) => a.otp_pct_ontime - b.otp_pct_ontime)[0];
  const exd = ex ? await api(`/api/routes/${ex.route_id}`, { day_type: "weekday", period: "all" }) : null;
  const es = exd?.summary || {}, et = exd?.trips || {};
  const mn = (sec) => fmt(Math.abs(sec) / 60);
  const fv = m.feed_versions[0];
  const ymd = (x) => `${x.slice(0, 4)}-${x.slice(4, 6)}-${x.slice(6)}`;
  const crossing = S.routes.filter((r) => r.crosses_county_line).length;
  const limits = [
    "Arrival times are inferred from the live feed, not read from the bus itself.",
    "“Never seen” means the feed never reported the trip. It may still have run.",
    "Cancellations are as reported by the feed and are not verified.",
    `Results from fewer than ${t.min_n} arrivals are hidden; fewer than ${t.low_n} are flagged as a low sample.`,
    `${Math.round((new Date(m.period_end) - new Date(m.period_start)) / 864e5 / 7)} weeks of data. Other seasons may differ.`,
    "Time periods (AM peak 5–9 and so on) are this app's own, not Metro's.",
  ];
  const html = `${crumb([["Method & limits"]], `Data ${span()}`)}
    <div class="phead"><div class="ttl"><h1>Method &amp; limits</h1><p>How the figures on every page are worked out, where the data comes from and what it cannot tell you.</p></div></div>
    <div class="content"><div class="method-grid">
      <section class="card"><div class="ch"><h2>What counts as on time</h2></div>
        <p>Measured at timepoints, the stops a schedule is built around. Each arrival is compared with its scheduled time.</p>
        <div class="bands"><div><b>Early</b><span>more than ${mn(t.early_s)} min early</span></div>
          <div class="on"><b>On time</b><span>${mn(t.early_s)} min early to ${mn(t.late_s)} min late</span></div>
          <div><b class="alert-ink">Late</b><span>more than ${mn(t.late_s)} min late</span></div></div>
        <p class="lede">Early, on time and late are always shown apart. An early bus is not a good result: a rider who arrives on time will miss it.</p></section>
      <section class="card" id="sec-sources"><div class="ch"><h2>Sources</h2></div><table class="src">
        <tr><th>Schedule</th><td>Metro GTFS ${esc(fv.feed_version)}, service ${shortDate(ymd(fv.feed_start_date))} ${ymd(fv.feed_start_date).slice(0, 4)} – ${shortDate(ymd(fv.feed_end_date))} ${ymd(fv.feed_end_date).slice(0, 4)}</td></tr>
        <tr><th>Live data</th><td>${esc(m.source.observations)}</td></tr>
        <tr><th>Period</th><td>${span()}: ${cnt("weekday")} weekdays, ${cnt("saturday")} Saturday, ${cnt("sunday")} Sunday${cnt("holiday") ? `, ${cnt("holiday")} holiday` : ""}</td></tr>
        <tr><th>Updated</th><td>${esc(upText)}${up?.error ? `<br><b class="alert-ink">The last update had a problem and will be retried.</b> ${esc(up.error)}` : ""}${up?.schedule_warning ? `<br><b class="alert-ink">${esc(up.schedule_warning)}</b>` : ""}</td></tr>
        <tr><th>Volume</th><td>${fmt(m.qa.observations / 1e6, 2)} M stop observations; ${Math.round((county.summary?.otp_n || 0) / 1000)} k at King County timepoints</td></tr>
        <tr><th>Routes</th><td>${S.routes.length} Metro bus routes serve King County; ${crossing} cross the county line</td></tr>
        <tr><th>Boundaries</th><td>US Census TIGERweb (county, cities); City of Seattle Neighborhood Map Atlas</td></tr></table>
        <p class="note">${esc(m.source.attribution)} Map lines are Metro's own route shapes.</p></section>
      <section class="card"><div class="ch"><h2>Three measures, never blended</h2></div>
        <ol class="measures">${[["On-time performance", "Share of timepoint arrivals that were early, on time and late."],
          ["Delay", "Median and 90th percentile lateness at every stop, not only timepoints. The 90th percentile reads as “1 trip in 10 is this late or worse”."],
          ["Trip outcomes", "Each scheduled trip is seen, marked cancelled by the feed, or never seen. Kept apart from punctuality."]]
          .map(([h, d], i) => `<li><span class="num">${i + 1}</span><div><b>${esc(h)}</b><p class="lede">${esc(d)}</p></div></li>`).join("")}</ol>
        ${ex ? `<div class="callout">Read together, route ${esc(ex.short_name)} on weekdays: ${pct(es.otp_pct_ontime)} on time, typically ${mins(es.delay_median_min)} late, 1 trip in 10 at least ${mins(es.delay_p90_min)} late, and ${N(et.trips_seen)} trips seen in the feed.</div>` : ""}</section>
      <section class="card limits"><div class="ch"><h2 class="alert-ink">Limits</h2></div><ul>${limits.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
        <div class="callout"><b>Not affiliated with King County Metro.</b> An independent prototype built on public data. Metro's own reports are the official figures.</div></section>
      <section class="card" style="grid-column:1/-1"><div class="ch"><h2>Colours</h2><span>Weekday share of arrivals on time</span></div>
        <div class="palette">${[["good", "80% or more", "Blue"], ["mid", "70 to 80%", "Amber"], ["alert", "Under 70%", "Orange-red"]].map(([k, l, n]) =>
          `<div><span class="badge t-${k}">250</span><span><b>${n}</b> · ${l}</span></div>`).join("")}</div>
        <p class="lede">Blue, amber and orange-red stay distinct with red-green colour blindness, and badge text keeps a contrast of at least 4.5:1. Orange-red also marks alert figures in text and the 70% reference line.</p></section>
    </div></div>`;
  return { cls: "v-page", html, after: () => { if (sub === "sources") document.getElementById("sec-sources")?.scrollIntoView(); } };
}

/* ---------- shared control handling ---------- */
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]"); if (!b) return;
  const v = b.dataset.val;
  switch (b.dataset.act) {
    case "day": setDay(v); break;
    case "period": setPeriod(v); break;
    case "dir": S.rp.dir = v; render(); break;
    case "colorby": S.home.by = v; S.home.keep = true; render(); break;
    case "tps": S.home.tp = !S.home.tp; S.home.keep = true; render(); break;
    case "csv": download(S.rp.file, S.rp.csv()); break;
    case "copy": navigator.clipboard?.writeText(location.href).then(() => { b.textContent = "Link copied"; }); break;
  }
});
let qTimer = null;
document.addEventListener("input", (e) => {
  const k = e.target.dataset?.chg; if (!k) return;
  if (k === "sq") { clearTimeout(qTimer); qTimer = setTimeout(() => { S.home.sq = e.target.value; render().then(() => { const i = $('[data-chg="sq"]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }); }, 250); return; }
  const v = e.target.value;
  if (k === "day") setDay(v);
  else if (k === "period") setPeriod(v);
  else if (k === "sort") { S.home.sort = v; render(); }
  else if (k === "ssort") { S.home.ssort = v; render(); }
  else if (k === "asort") { S.home.asort = v; render(); }
  else if (k === "tpperiod") { S.rp.tp = v; render(); }
});
function setDay(v) { S.day = v; S.home.keep = true; syncDay(); reloadData().then(render); }
function setPeriod(v) { S.period = v; S.home.keep = true; reloadData().then(render); }
function syncDay() {
  $("#daysel").innerHTML = DAYS.map(([k, , w]) => `<option value="${k}" ${k === S.day ? "selected" : ""}>${w} · ${span()}</option>`).join("");
}

/* ---------- router ---------- */
async function render() {
  const [name = "map", ...rest] = location.hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  let view, args, tab;
  if (name === "route" && rest[0]) [view, args, tab] = [viewRoute, rest, "routes"];
  else if (name === "stops" && rest[0]) [view, args, tab] = [viewStop, rest, "stops"];
  else if (name === "method") [view, args, tab] = [viewMethod, rest, "method"];
  else if (["routes", "stops", "areas"].includes(name)) [view, args, tab] = [() => viewHome(name, rest[0]), [], name];
  else if (name === "map" && rest[0] === "area") { location.replace(`#/areas/${encodeURIComponent(rest[1] || "")}`); return; }
  else [view, args, tab] = [() => viewHome("map", rest[0]), [], "map"];
  document.querySelectorAll(".nav a").forEach((t) => t.classList.toggle("on", t.dataset.tab === tab));
  if (S.leave) { S.leave(); S.leave = null; }
  const tok = ++S.tok;
  const el = $("#view");
  try {
    const out = await view(args);
    if (!out || tok !== S.tok) return;
    const samePage = el.dataset.page === location.hash.split("/").slice(0, 3).join("/");
    const y = window.scrollY;
    document.body.classList.toggle("full", !!out.full);
    el.className = out.cls; el.innerHTML = out.html; el.dataset.page = location.hash.split("/").slice(0, 3).join("/");
    window.scrollTo(0, samePage ? y : 0);
    await out.after?.(el);
  } catch (e) {
    console.error(e);
    el.className = ""; el.innerHTML = `<p class="loading">Could not load this view (${esc(e.message)}).</p>`;
  }
}
async function reloadData() {
  S.cache = {};
  [S.routes, S.areas] = await Promise.all([api("/api/routes", fp()), api("/api/areas", fp())]);
}
window.addEventListener("hashchange", render);
narrowMq.addEventListener("change", () => S.routes && render());   // the map is only drawn where it shows
$("#daysel").addEventListener("change", (e) => setDay(e.target.value));
$("#dl-all").addEventListener("click", (e) => { e.preventDefault();
  download(`routes-${S.day}-${S.period}.csv`, csvOf([["route", "description", "on_time_pct", "late_pct", "early_pct", "median_late_min", "p90_late_min", "timepoint_arrivals", "trips_scheduled", "trips_seen", "trips_never_seen"],
    ...S.routes.map((r) => [r.short_name, r.description, r.otp_pct_ontime, r.otp_pct_late, r.otp_pct_early, r.delay_median_min, r.delay_p90_min, r.otp_n, r.trips_scheduled, r.trips_seen, r.trips_not_seen])])); });

(async function init() {
  S.meta = await api("/api/meta");
  syncDay(); wireSearch();
  await reloadData();
  if (/^#\/?(county.*)?$/.test(location.hash) || !location.hash) { location.replace("#/map"); return; }
  render();
})();
