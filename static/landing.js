/* Landing page (/). Every figure comes from the API; helpers and the search are in common.js. */
const MIN_RANKED = 1000; // arrivals a route needs to be listed, because percentages from small counts swing widely
const PLACES = [["Seattle", 47.606, -122.335], ["Bellevue", 47.612, -122.19], ["Redmond", 47.676, -122.118], ["Kirkland", 47.69, -122.2],
  ["Shoreline", 47.757, -122.338], ["Renton", 47.479, -122.205], ["Burien", 47.468, -122.345], ["Issaquah", 47.535, -122.04]];
const put = (id, text) => { document.getElementById(id).textContent = text; };
const appRoute = (r) => `${APP}#/route/${encodeURIComponent(r.route_id)}`;

/* ---------- route map ---------- */
function drawMap(geo, byId, first) {
  const box = $("#netmap"), W = box.clientWidth, H = box.clientHeight, wide = innerWidth > 860;
  const lat0 = 47.61, lon0 = -122.235, k = H / (wide ? 0.36 : 0.4), kx = k * Math.cos((lat0 * Math.PI) / 180), cx = W * (wide ? 0.7 : 0.5);
  const xy = ([lon, lat]) => [cx + (lon - lon0) * kx, H / 2 - (lat - lat0) * k];
  const trace = (line) => { let d = "", px = 1e9, py = 1e9;
    line.forEach((p, i) => { const [x, y] = xy(p); if (i && i < line.length - 1 && Math.hypot(x - px, y - py) < 1.5) return;
      d += `${d ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`; px = x; py = y; });
    return d; };
  let lines = "", hits = "";
  geo.features.filter((f) => f.properties.part !== "out" && byId[f.properties.route_id]).forEach((f, i) => {
    const r = byId[f.properties.route_id], g = f.geometry;
    const d = (g.type === "MultiLineString" ? g.coordinates : [g.coordinates]).map(trace).join("");
    const col = r.otp_pct_ontime == null ? "#9aa3ad" : HEX[band(r.otp_pct_ontime)];
    lines += `<path class="ln" pathLength="1" data-r="${r.route_id}" d="${d}" stroke="${col}" style="animation-delay:${i * 3}ms"/>`;
    hits += `<path class="hit" data-r="${r.route_id}" d="${d}"/>`;
  });
  const names = PLACES.map(([n, lat, lon]) => { const [x, y] = xy([lon, lat]); return `<text x="${x}" y="${y}">${up(n)}</text>`; }).join("");
  box.classList.toggle("draw", first);
  box.innerHTML = `<svg role="img" aria-label="Map of King County bus routes, coloured by share of arrivals on time">${lines}${names}${hits}</svg>`;
  if (first) setTimeout(() => box.classList.remove("draw"), 2800);
}
function wireMap(byId) {
  const box = $("#netmap"), tip = $("#linetip"), hero = $(".hero");
  const clear = () => { box.classList.remove("on"); box.querySelectorAll(".sel").forEach((p) => p.classList.remove("sel")); tip.hidden = true; };
  let cur = null;
  box.addEventListener("pointermove", (e) => {
    const id = e.target.dataset?.r, r = byId[id];
    if (!r) { cur = null; clear(); return; }
    if (id !== cur) { clear(); cur = id; box.classList.add("on"); box.querySelectorAll(`.ln[data-r="${id}"]`).forEach((p) => p.classList.add("sel"));
      tip.innerHTML = `${badge(r)}<span>${esc(routeEnds(r.description).title)} · <b>${pct(r.otp_pct_ontime)}</b> on time</span>`; }
    tip.hidden = false;
    const b = hero.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
    tip.style.left = `${Math.max(8, Math.min(x + 16, b.width - tip.offsetWidth - 8))}px`;
    tip.style.top = `${y + 20 + tip.offsetHeight > b.height ? y - tip.offsetHeight - 14 : y + 20}px`;
  });
  box.addEventListener("pointerleave", () => { cur = null; clear(); });
  box.addEventListener("click", (e) => { const r = byId[e.target.dataset?.r]; if (r) location.href = appRoute(r); });
}

/* ---------- sections ---------- */
function showSplit(s) {
  const parts = [["early", "early", "t-none"], ["ontime", "on time", "t-good"], ["late", "late", "t-alert"]];
  put("split-lede", `Across King County, ${fraction(s.otp_pct_ontime)} arrivals are on time. They are measured at timepoints, the stops a schedule is built around.`);
  $("#blocks").innerHTML = parts.map(([k, l, t]) => { const v = s[`otp_pct_${k}`];
    return `<div class="${t} ${k === "ontime" ? "big" : ""}" style="flex:${v} 1 0"><b>${fmt(v, 0)}</b><span>${l}</span></div>`; }).join("");
  const t = S.meta.thresholds;
  put("split-fine", `${N(s.otp_n)} timepoint arrivals, all days, ${span()}. On time means no more than ${fmt(-t.early_s / 60)} minutes early or ${fmt(t.late_s / 60)} minutes late. Rounded to whole numbers.`);
}
function showHours(rows) {
  const by = Object.fromEntries(rows.map((r) => [r.hour, r])), hrs = HOURS.filter((h) => by[h]?.otp_pct_late != null);
  if (!hrs.length) throw new Error("no hourly figures");
  const val = (h) => by[h].otp_pct_late, top = Math.max(...hrs.map(val));
  const worst = hrs.reduce((a, b) => (val(b) > val(a) ? b : a)), best = hrs.reduce((a, b) => (val(b) < val(a) ? b : a));
  const name = (h) => `${h12(h)} ${ampm(h)}`;
  put("hours-lede", `On weekdays the ${name(worst)} hour is the worst: ${fmt(val(worst), 0)}% of arrivals are late. The ${name(best)} hour is the best, at ${fmt(val(best), 0)}%.`);
  const el = $("#hourbars");
  el.setAttribute("role", "img");
  el.setAttribute("aria-label", `Share of weekday arrivals that are late, by hour. ${hrs.map((h) => `${name(h)}: ${fmt(val(h), 0)}%`).join(", ")}.`);
  el.style.gridTemplateColumns = `repeat(${hrs.length}, minmax(0, 1fr))`;
  el.innerHTML = hrs.map((h, i) => `<div class="${h === worst ? "peak" : ""}" title="${name(h)}: ${pct(val(h))} late, ${N(by[h].otp_n)} arrivals"><div class="col"><b>${fmt(val(h), 0)}</b><i style="height:${(val(h) / top) * 84}%"></i></div><small>${h12(h)}${i === 0 || h === 12 ? ampm(h)[0] : ""}</small></div>`).join("");
  put("hours-fine", `Percent of arrivals more than ${fmt(S.meta.thresholds.late_s / 60)} minutes late, by hour. ${N(hrs.reduce((a, h) => a + by[h].otp_n, 0))} weekday timepoint arrivals, ${span()}.`);
}
function showRanks(routes) {
  const ok = routes.filter((r) => r.otp_n >= MIN_RANKED && r.otp_pct_ontime != null).sort((a, b) => a.otp_pct_ontime - b.otp_pct_ontime);
  put("ranks-lede", `Share of arrivals on time, all days. Ranked from the ${ok.length} routes with at least ${N(MIN_RANKED)} timepoint arrivals, because percentages from small counts swing widely.`);
  const list = (title, rows) => `<div><h3>${title}</h3><ol>${rows.map((r) => `<li><a href="${appRoute(r)}">${badge(r)}<span class="nm">${esc(routeEnds(r.description).title)}<small>${lean(r)} · ${N(r.otp_n)} arrivals</small></span><span class="v">${fmt(r.otp_pct_ontime, 0)}%</span></a></li>`).join("")}</ol></div>`;
  $("#boards").innerHTML = list("Least often on time", ok.slice(0, 5)) + list("Most often on time", ok.slice(-5).reverse());
}
/* each section fails on its own, and says so */
async function section(id, run) {
  try { await run(); } catch (e) { console.error(e); const el = document.getElementById(id); el.classList.add("oops"); el.textContent = "These figures didn't load. Reload the page to try again."; }
}

(function init() {
  wireSearch();
  const meta = api("/api/meta").then((m) => (S.meta = m)), all = { day_type: "all", period: "all" };
  const routes = api("/api/routes", all).then((r) => (S.routes = r));
  api("/api/areas", all).then((a) => (S.areas = a)).catch(console.error);
  section("split-lede", async () => { const [, c] = await Promise.all([meta, api("/api/areas/county:king", all)]); showSplit(c.summary); });
  section("hours-lede", async () => { const [, h] = await Promise.all([meta, api("/api/county/hours", { day_type: "weekday" })]); showHours(h); });
  section("ranks-lede", async () => showRanks(await routes));
  meta.then((m) => {
    const t = m.thresholds;
    put("how-window", `Up to ${fmt(-t.early_s / 60)} minutes early or ${fmt(t.late_s / 60)} minutes late counts as on time. Early and late are always shown apart, because an early bus can leave without you.`);
    put("how-span", `The data covers ${Object.keys(m.service_dates).length} days, ${span()}. Other seasons may differ.`);
    put("attribution", m.source.attribution);
  }).catch(console.error);
  Promise.all([routes, api("/api/routes/geojson")]).then(([rs, geo]) => {
    const byId = Object.fromEntries(rs.map((r) => [r.route_id, r]));
    drawMap(geo, byId, true); wireMap(byId);
    let w = innerWidth, h = $("#netmap").clientHeight, timer;
    addEventListener("resize", () => { clearTimeout(timer); timer = setTimeout(() => { const nh = $("#netmap").clientHeight;
      if (innerWidth !== w || nh !== h) { w = innerWidth; h = nh; drawMap(geo, byId, false); } }, 150); });
    const busiest = [...rs].sort((a, b) => b.otp_n - a.otp_n).slice(0, 3);
    $("#try").innerHTML = `Busiest in the data: ${busiest.map((r) => `<a href="${appRoute(r)}">${/^\d/.test(r.short_name) ? "Route " : ""}${esc(r.short_name)}</a>`).join(", ")}`;
  }).catch(console.error);
})();
