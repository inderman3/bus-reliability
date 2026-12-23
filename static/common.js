/* Shared by the landing page (/) and the app (/app): state, API access, formatting, tones and the search. */
/* links into the app: plain hashes when already there, full paths from the landing page.
   The public copy (app/publish.py) sets window.SITE, because it lives in a subfolder. */
const APP = window.SITE ? SITE.app : location.pathname.startsWith("/app") ? "" : "/app";
const getJSON = (u) => (window.STATIC_API ? STATIC_API(u.pathname, u.searchParams)
  : fetch(u).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }));
const S = { meta: null, day: "weekday", period: "all", routes: [], areas: [], cache: {}, tok: 0 };
const $ = (s, el = document) => el.querySelector(s);
const api = (p, params = {}) => {
  const u = new URL(p, location.origin);
  Object.entries(params).forEach(([k, v]) => v != null && u.searchParams.set(k, v));
  const key = u.pathname + u.search;
  if (!S.cache[key]) S.cache[key] = getJSON(u);
  return S.cache[key];
};
const fp = () => ({ day_type: S.day, period: S.period });
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (v, d = 1) => (v == null ? "—" : Number(v).toFixed(d));
const pct = (v) => (v == null ? "—" : fmt(v) + "%");
const mins = (v) => (v == null ? "—" : fmt(v) + " min");
const N = (v) => (v == null ? "0" : Number(v).toLocaleString("en-US"));
const up = (s) => String(s ?? "").toUpperCase();

/* reliability tones (colour-blind safe): blue ≥80%, amber 70–80%, orange-red under 70% */
const HEX = { good: "#0f6bd6", mid: "#e8a90e", alert: "#c8430b", none: "#16304f", ink: "#17202b", paper: "#f8f6ef", slate: "#52606f" };
const band = (v) => (v == null ? "none" : v >= 80 ? "good" : v >= 70 ? "mid" : "alert");
const tone = (v) => `t-${band(v)}`;
const isAlert = (v) => v != null && v < 70;
const badge = (r, v = r.otp_pct_ontime) => `<span class="badge ${tone(v)}">${esc(r.short_name)}</span>`;

const PERIODS = [["am_peak", "AM peak", "AM"], ["midday", "Midday", "Mid"], ["pm_peak", "PM peak", "PM"], ["evening", "Evening", "Eve"], ["night", "Night", "Night"]];
const DAYS = [["weekday", "Weekday", "Weekdays"], ["saturday", "Saturday", "Saturday"], ["sunday", "Sunday", "Sunday"], ["all", "All days", "All days"]];
const DAY_ADJ = { all: "", weekday: "weekday", saturday: "Saturday", sunday: "Sunday", holiday: "holiday" };
const HOURS = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23];
const h12 = (h) => String(((h + 11) % 12) + 1);
const ampm = (h) => (h % 24 >= 12 ? "pm" : "am");
const shortDate = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const year = (iso) => iso.slice(0, 4);
const span = () => `${shortDate(S.meta.period_start)} – ${shortDate(S.meta.period_end)} ${year(S.meta.period_end)}`;
const dayCount = (k) => Object.values(S.meta.service_dates).filter((d) => k === "all" || d === k).length;
const periodRange = (k) => S.meta.time_periods.find((p) => p.key === k)?.label.match(/\((.*)\)/)?.[1] || "";
const periodName = (k) => (k === "all" ? "All day" : PERIODS.find((p) => p[0] === k)?.[1] || k);
function fraction(p) {
  const f = [[25, "about a quarter"], [33.3, "about a third"], [50, "about half"], [60, "about three in five"], [66.7, "about two in three"],
    [75, "about three in four"], [80, "about four in five"], [90, "about nine in ten"]];
  return f.reduce((b, x) => (Math.abs(x[0] - p) < Math.abs(b[0] - p) ? x : b))[1];
}
const routeEnds = (desc) => {
  const d = String(desc || "");
  const parts = d.split(/\s-\s/.test(d) ? /\s+-\s+/ : /-/).map((x) => x.trim()).filter(Boolean);
  return { title: parts.length > 1 ? `${parts[0]} – ${parts[parts.length - 1]}` : parts[0] || "", full: parts.join(" – "),
    via: parts.length > 2 ? `via ${parts.slice(1, -1).join(" and ")}` : "" };
};
const routeNum = (r) => { const n = parseInt(r.short_name, 10); return isNaN(n) ? 10000 + r.short_name.charCodeAt(0) : n; };
const lean = (r) => (r.otp_pct_late == null ? "" : r.otp_pct_early > r.otp_pct_late ? `${fmt(r.otp_pct_early, 0)}% early` : `${fmt(r.otp_pct_late, 0)}% late`);
const stationName = (n) => String(n || "").split(" - Bay ")[0].split(" & ")[0].trim()
  .replace(/ Transit Center$/i, " TC").replace(/ Park (&|and) Ride$/i, " P&R").replace(/ Station$/i, "");
const stationOf = (n) => String(n || "").split(" - Bay ")[0].trim();

/* ---------- search (needs #search and #suggest on the page) ---------- */
let sugg = [], hi = 0, sTimer = null;
async function suggest(qs) {
  const q = qs.trim().toLowerCase(); if (!q) return [];
  const routes = S.routes.filter((r) => r.short_name.toLowerCase().startsWith(q) || (q.length > 2 && (r.description || "").toLowerCase().includes(q)))
    .sort((a, b) => (a.short_name.toLowerCase() === q ? -1 : 0) - (b.short_name.toLowerCase() === q ? -1 : 0) || routeNum(a) - routeNum(b)).slice(0, 5)
    .map((r) => ({ href: `${APP}#/route/${r.route_id}`, html: `${badge(r)}<span>${esc(routeEnds(r.description).title)}</span><em>Route</em>` }));
  const areas = q.length < 2 ? [] : S.areas.filter((a) => a.kind === "city" && a.name.toLowerCase().includes(q)).slice(0, 3)
    .map((a) => ({ href: `${APP}#/areas/${encodeURIComponent(a.area_id)}`, html: `<span class="badge ${tone(a.otp_pct_ontime)}">${fmt(a.otp_pct_ontime, 0)}</span><span>${esc(a.name)}</span><em>Place</em>` }));
  const stops = q.length < 3 ? [] : (await api("/api/stations", { q: qs.trim(), limit: 4 }))
    .map((s) => ({ href: `${APP}#/stops/${encodeURIComponent(s.station)}`, html: `<span class="badge t-none">STOP</span><span>${esc(s.station)}</span><em>Stop</em>` }));
  return [...routes, ...areas, ...stops];
}
function showSuggest() { $("#suggest").innerHTML = sugg.map((s, i) => `<a href="${s.href}" class="${i === hi ? "hi" : ""}" role="option">${s.html}</a>`).join(""); }
function wireSearch() {
  const f = $("#search"), inp = f.q;
  const say = (msg) => { $("#suggest").innerHTML = `<p role="status">${esc(msg)}</p>`; };
  const failed = (e) => { console.error(e); say("Search isn't responding. Try again in a moment."); };
  const noMatch = (v) => say(`No route, stop or place matches “${v.trim()}”.`);
  inp.addEventListener("input", () => { clearTimeout(sTimer); sugg = []; hi = 0; /* so Enter never uses the previous text's results */
    sTimer = setTimeout(async () => { const v = inp.value;
      try { const s = await suggest(v); if (inp.value !== v) return; sugg = s; showSuggest(); if (!s.length && v.trim()) noMatch(v); } catch (e) { failed(e); } }, 150); });
  inp.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); hi = (hi + (e.key === "ArrowDown" ? 1 : -1) + sugg.length) % Math.max(1, sugg.length); showSuggest(); }
    if (e.key === "Escape") { sugg = []; showSuggest(); }
  });
  f.addEventListener("submit", async (e) => { e.preventDefault(); const v = inp.value;
    try { const s = sugg.length ? sugg : await suggest(v), go = s[hi] || s[0];
      if (go) { location.href = go.href; inp.value = ""; sugg = []; showSuggest(); inp.blur(); } else if (v.trim()) noMatch(v); else inp.focus();
    } catch (err) { failed(err); } });
  document.addEventListener("click", (e) => { if (!f.contains(e.target)) { sugg = []; showSuggest(); } else if (e.target.closest(".suggest a")) { inp.value = ""; sugg = []; setTimeout(showSuggest); } });
}
