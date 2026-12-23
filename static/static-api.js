/* Used only by the public copy (see app/publish.py): answers /api/... calls from files saved in advance.
   Everything is a saved response of app/server.py, except the station search, which mirrors api_stations(). */
window.STATIC_API = (() => {
  const files = {};
  const get = (f) => files[f] || (files[f] = fetch(`${SITE.data}${f}.json?v=${SITE.v}`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .catch((e) => { delete files[f]; throw e; }));
  const slug = (id) => id.replace(/[^A-Za-z0-9]+/g, "_");
  /* undo pack() in app/publish.py */
  const table = (pool, { n, t }) => Array.from({ length: n }, (_, i) => Object.fromEntries(Object.entries(t).map(([k, p]) => [k, pool[p][i]])));
  const part = (pool, x) => (typeof x === "number" ? structuredClone(pool[x]) : table(pool, x));
  const unpack = ({ pool, c }, combo) => { const x = c[combo]; if (x === undefined) throw new Error(404);
    return x.o ? Object.fromEntries(Object.entries(x.o).map(([k, v]) => [k, part(pool, v)])) : part(pool, x); };
  /* one decimal, with ties to even like Python's round() */
  const round1 = (v) => (v * 4 % 2 === 1 || v * 4 % 2 === -1 ? 2 * Math.round(v * 5) / 10 : Number(v.toFixed(1)));
  const lower = (s) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
  const like = (q) => new RegExp([...lower(q)].map((c) => (c === "%" ? "[^]*" : c === "_" ? "[^]" : c.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&"))).join(""), "u");
  async function stations(q, limit, combo) {
    const [ix, cn, meta] = await Promise.all([get("stations/index"), get(`stations/${combo}`), get("meta")]);
    const re = like(q.trim()), groups = new Map(), counts = ["otp_n", "otp_ontime", "otp_late", "otp_early"];
    ix.stop_id.forEach((id, i) => {
      if (!re.test(lower(ix.name[i])) && !re.test(lower(ix.stop_code[i] || ""))) return;
      const base = ix.name[i].split(" - Bay ")[0].trim();
      if (!groups.has(base)) groups.set(base, { station: base, city: ix.city[i], neighborhood: ix.neighborhood[i], stops: [], arrivals: 0, otp_n: 0, otp_ontime: 0, otp_late: 0, otp_early: 0 });
      const g = groups.get(base);
      g.stops.push({ stop_id: id, stop_code: ix.stop_code[i], name: ix.name[i] });
      g.arrivals += ix.delay_n[i];
      counts.forEach((k) => { g[k] += cn[k][i]; });
    });
    const out = [...groups.values()].filter((g) => g.arrivals > 0).sort((a, b) => b.arrivals - a.arrivals).slice(0, limit);
    out.forEach((g) => ["ontime", "late", "early"].forEach((k) => {
      g[`otp_pct_${k}`] = g.otp_n >= meta.thresholds.min_n ? round1(100 * g[`otp_${k}`] / g.otp_n) : null; }));
    return out;
  }
  return async (path, params) => {
    const p = path.split("/").slice(2).map(decodeURIComponent), combo = `${params.get("day_type") || "all"}-${params.get("period") || "all"}`;
    const [a, b, c] = p;
    if (a === "meta" || a === "update") return get(a);
    if (a === "stations") return stations(params.get("q") || "", Number(params.get("limit") || 20), combo);
    if (a === "county" && b === "hours") return get(`hours/${params.get("day_type") || "weekday"}`);
    if (b === "geojson") return get(a === "routes" ? "geo/routes" : `geo/${params.get("kind") || "city"}`);
    if (!b) return get(`${a}/${combo}`);
    if (a === "routes") return unpack(await get(`route/${slug(b)}${c ? `-${c}` : ""}`), combo);
    return unpack(await get(`${a === "stops" ? "stop" : "area"}/${slug(b)}`), combo);
  };
})();
