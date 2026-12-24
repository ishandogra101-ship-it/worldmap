{
const $ = (q) => document.querySelector(q), B = document.body, get = (f) => fetch(f).then((r) => { if (!r.ok) throw Error(f); return r.json(); });
const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => `&#${c.charCodeAt()};`);
const W = "https://en.wikipedia.org/wiki/";

// What each look is made of. States have nine colours and neighbours never share one;
// peoples have five close shades of one colour, so the crowded Americas stay calm.
const LOOKS = {
  1: {
    brand: "Spin Back", sea: "space", land: null, display: "Archivo", text: "Hanken Grotesk",
    states: ["#ff3b30", "#ffd60a", "#8ff0e4", "#8b3dff", "#00b86b", "#ff8a00", "#ff5fae", "#b4f03a", "#a3153f"], fill: .74,
    peoples: ["#ffd9a0", "#ffc27a", "#ffe6bd", "#f7b06a", "#ffcf90"], pfill: .3, edge: "#ffffff", river: "#8fe0ff",
    ink: "#ffffff", halo: "rgba(0,8,24,.85)", pick: "#ffffff", glow: "#8fd0ff", caps: true, space: .04, shade: .55,
  },
  2: {
    brand: "Once Upon Earth", sea: "paint", land: "#b9733a", display: "Rozha One", text: "Alegreya Sans",
    states: ["#e23a1e", "#f5b01f", "#1d9a6c", "#7a3fae", "#d62b6b", "#56c9bd", "#f7c6ab", "#8f1f2d", "#b7b52f"], fill: .93,
    peoples: ["#d58a45", "#c9793a", "#dd9a57", "#c26d35", "#d2823f"], pfill: .85, edge: "#3a1408", river: "#1a3fae",
    ink: "#fff3d2", halo: "rgba(44,12,8,.9)", pick: "#ffd84a", glow: "#ffcf5a", caps: false, space: .06, shade: .8,
  },
  3: {
    brand: "Whenabouts", sea: "day", land: "#eebb62", display: "Dela Gothic One", text: "Karla",
    states: ["#ff4a3d", "#ffd21f", "#6a35e8", "#ff8ec9", "#1c2f9c", "#ff8a1c", "#9bdc3f", "#a3552a", "#c2104a"], fill: .95,
    peoples: ["#ffb072", "#ff9f5e", "#ffc086", "#f79253", "#ffaa68"], pfill: .92, edge: "#10204f", river: "#0a7f9c",
    ink: "#ffffff", halo: "rgba(14,20,66,.95)", pick: "#10204f", glow: "#bff4ff", caps: true, space: .02, shade: .7,
  },
};

const MOMENTS = {
  1492: {
    say: "Three ships leave Spain to look for Asia", src: W + "Christopher_Columbus", go: "Sail with them",
    who: "Christopher Columbus", key: "Q7322", why: "He sailed west to reach Asia and ran into the Americas.", at: [-6.9, 37.2], view: [-30, 28], start: [-36, 24],
    pic: "columbus", focus: "50% 7%", credit: "Painted by Sebastiano del Piombo in 1519. No portrait from his lifetime is known.",
    facts: [
      ["He thought the Earth was about a third smaller than it is.", W + "Christopher_Columbus", [-25, 28]],
      ["On 12 October he landed on an island. The people there called it Guanahani.", W + "Christopher_Columbus", [-74.5, 24]],
    ],
  },
  1969: {
    say: "Two men walk on the Moon", src: W + "Apollo_11", go: "Fly with them",
    who: "Neil Armstrong", key: "Q1615", why: "The first person to step onto another world.", at: [-80.6, 28.6], view: [-80.6, 24], start: [-70, 22],
    pic: "armstrong", focus: "63% 38%", credit: "Photo: NASA, 20 July 1969",
    facts: [
      ["About 600 million people watched the moonwalk live, roughly one in five people alive.", W + "Apollo_11", [-80.6, 28.6]],
      ["A third man, Michael Collins, stayed in orbit. On every lap he lost contact with Earth for 48 minutes.", W + "Apollo_11", [-60, 20]],
      ["They broke the switch that arms the engine home. A felt-tip pen fixed it.", W + "Apollo_11", [-95, 29.5]],
    ],
  },
};

// the app's own stretched timeline
const SEG = [[-3000, -1000, .1], [-1000, 0, .1], [0, 500, .1], [500, 1000, .1], [1000, 1400, .12], [1400, 1700, .16], [1700, 1900, .18], [1900, 2024, .14]];
const frac = (y) => { let a = 0; for (const [f, t, w] of SEG) { if (y <= t) return a + ((y - f) / (t - f)) * w; a += w; } return 1; };
const say = (y) => (y < 0 ? `${-y} BCE` : String(y));
const TICKS = [-3000, -2000, -1000, -500, 1, 500, 1000, 1200, 1400, 1600, 1700, 1800, 1900, 1950, 2024];
const ERAS = [["Ancient", -3000], ["Classical", -500], ["Middle Ages", 500], ["Early Modern", 1450], ["Industrial", 1780], ["Modern", 1914]];

let look = +(location.hash.match(/look-([123])/)?.[1] ?? 1), year = 1492, data = {}, water, land, faces, map, marks = [], step = 0;
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const phone = () => innerWidth < 700, flat = () => innerHeight < 500;

function style() {
  const L = LOOKS[look], d = data[year], pal = (k) => ["match", ["get", "c"], ...L[k].slice(1).flatMap((c, i) => [i + 1, c]), L[k][0]];
  const tiles = (n, ext) => ({ type: "raster", tiles: [new URL(`tiles/${n}/`, document.baseURI).href + `{z}-{x}-{y}.${ext}`], tileSize: 512, maxzoom: 2 });
  const old = year === 1492, sel = ["boolean", ["feature-state", "on"], false], gone = ["case", ["boolean", ["feature-state", "off"], false], 0, 1];
  const src = (v) => ({ type: "geojson", data: v ?? { type: "FeatureCollection", features: [] } });
  return {
    version: 8, projection: { type: "globe" },
    sky: { "atmosphere-blend": look === 1 ? ["interpolate", ["linear"], ["zoom"], 0, .6, 5, .6, 7, 0] : look === 3 ? .5 : 0 },
    light: { anchor: "map", position: [1.5, 210, 60] },
    sources: {
      sea: tiles(L.sea, "jpg"), shade: tiles("shade", "webp"), land: src(land), states: src(d.states), peoples: src(d.peoples),
      names: src(d.stateNames), pnames: src(d.peopleNames), rivers: src(water.rivers), lakes: src(water.lakes),
    },
    layers: [
      { id: "sea", type: "raster", source: "sea", paint: { "raster-fade-duration": 0, "raster-saturation": look === 1 && !old ? .15 : 0 } },
      ...(L.land ? [{ id: "land", type: "fill", source: "land", paint: { "fill-color": L.land, "fill-antialias": false } }] : []),
      { id: "peoples", type: "fill", source: "peoples", paint: { "fill-color": pal("peoples"), "fill-opacity": L.pfill, "fill-antialias": false } },
      { id: "peoples-edge", type: "line", source: "peoples", paint: { "line-color": L.edge, "line-width": .6, "line-opacity": ["interpolate", ["linear"], ["zoom"], 2, .1, 4, .5] } },
      { id: "states", type: "fill", source: "states", paint: { "fill-color": pal("states"), "fill-opacity": ["case", sel, 1, L.fill], "fill-antialias": false } },
      // old borders were rarely lines on the ground, so they end softly; modern ones are sharp
      { id: "states-soft", type: "line", source: "states", paint: { "line-color": L.edge, "line-width": ["interpolate", ["linear"], ["zoom"], 1, old ? 4 : 1.5, 5, old ? 13 : 3], "line-blur": ["interpolate", ["linear"], ["zoom"], 1, old ? 4 : 1, 5, old ? 12 : 2], "line-opacity": look === 1 ? .22 : old ? .55 : .3 } },
      { id: "rivers", type: "line", source: "rivers", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": L.river, "line-opacity": .85, "line-width": ["interpolate", ["linear"], ["zoom"], 1, ["interpolate", ["linear"], ["get", "r"], 1, 1.1, 6, 0], 5, ["interpolate", ["linear"], ["get", "r"], 1, 3, 9, .6]] } },
      { id: "lakes", type: "fill", source: "lakes", paint: { "fill-color": L.river, "fill-opacity": look === 1 ? .55 : .95 } },
      { id: "shade", type: "raster", source: "shade", paint: { "raster-opacity": L.shade, "raster-fade-duration": 0 } },
      { id: "states-edge", type: "line", source: "states", paint: { "line-color": L.edge, "line-width": ["interpolate", ["linear"], ["zoom"], 1, old ? .4 : .8, 5, old ? .8 : 1.8], "line-opacity": old ? .45 : .9 } },
      { id: "picked", type: "line", source: "states", paint: { "line-color": L.pick, "line-width": ["case", sel, 4, 0] } },
      { id: "names", type: "symbol", source: "names", filter: [">", ["get", "a"], ["step", ["zoom"], 900000, 2.2, 350000, 3, 120000, 4, 20000]],
        layout: { "text-field": ["get", "n"], "text-font": [L.display], "text-transform": L.caps ? "uppercase" : "none", "text-letter-spacing": L.space * (old ? 2 : 1), "text-max-width": 7,
          "symbol-sort-key": ["-", ["get", "a"]], "text-padding": 6, "text-size": ["interpolate", ["linear"], ["zoom"], 1, ["interpolate", ["linear"], ["sqrt", ["get", "a"]], 900, 11, 4000, 19], 5, ["interpolate", ["linear"], ["sqrt", ["get", "a"]], 200, 13, 4000, 34]] },
        paint: { "text-color": L.ink, "text-halo-color": L.halo, "text-halo-width": 1.5, "text-halo-blur": .5, "text-opacity": gone } },
      { id: "pnames", type: "symbol", source: "pnames", filter: [">", ["get", "a"], ["step", ["zoom"], 2600000, 2.4, 700000, 3.2, 250000, 4, 60000]],
        layout: { "text-field": ["get", "n"], "text-font": [L.text], "text-size": 13, "text-max-width": 7, "symbol-sort-key": ["-", ["get", "a"]], "text-padding": 10 },
        paint: { "text-color": L.ink, "text-halo-color": L.halo, "text-halo-width": 1.3, "text-opacity": gone } },
    ],
  };
}

/** Where the globe sits, and how big: every look frames it in its own way. */
function frame(person) {
  const main = $("main"), w = main.clientWidth, h = main.clientHeight, p = phone(), f = flat();
  // zoom at which the globe is `d` pixels across, at the given latitude
  const size = (d, lat) => Math.log2((d * Math.PI) / 512 / Math.cos((lat * Math.PI) / 180) ) ;
  let c, d, o;     // centre, diameter, offset from the middle of the screen
  const M = MOMENTS[year];
  c = person ? M.view : look === 3 ? [M.start[0], M.start[1] - 15] : M.start;
  if (look === 1) {
    if (p) [d, o] = person ? [w * 1.1, [0, -h * .34]] : [w * (year === 1969 ? 1.02 : 1.16), [0, -h * .115]];
    else [d, o] = person ? [h * 1.02, [-w * .2, -h * .04]] : [h * (year === 1969 ? 1 : 1.16), [w * .19, year === 1969 ? -h * .1 : -h * .02]];
  } else if (look === 2) {
    if (p) [d, o] = person ? [w * .9, [0, -h * .3]] : [w * .96, [0, -h * (year === 1969 ? .05 : .11)]];
    else [d, o] = person ? [h * .84, [w * .235, -h * .05]] : [h * .84, [0, -h * .03]];
  } else {
    if (p) [d, o] = person ? [w * .98, [0, -h * .31]] : [w * 1.75, [0, h * .44]];
    else [d, o] = person ? [h * .98, [w * .26, h * .02]] : [w * (f ? .9 : 1.02), [0, w * (f ? .42 : .5) + h * (f ? .02 : .13)]];
  }
  return { center: c, zoom: size(d, c[1]), offset: o };
}
function fly(person, to, ms = 1600) {
  const { center, zoom, offset } = frame(person), z = to ? zoom + .5 : zoom;
  map.stop();
  // padding, not an offset: the globe then also spins round its own middle when dragged
  const main = $("main"), pad = { left: Math.max(0, offset[0] * 2), right: Math.max(0, -offset[0] * 2), top: Math.max(0, offset[1] * 2), bottom: Math.max(0, -offset[1] * 2) };
  for (const [a, b, most] of [["left", "right", main.clientWidth], ["top", "bottom", main.clientHeight]]) { pad[a] = Math.min(pad[a], most * 1.9); pad[b] = Math.min(pad[b], most * 1.9); }
  map.easeTo({ center: to ?? center, zoom: z, padding: pad, bearing: 0, pitch: 0, duration: still || !ms ? 0 : ms, essential: true });
}

function drawTime() {
  const t = $(".track"), now = `<i class="now" style="left:${frac(year) * 100}%"></i>`;
  const stops = [1492, 1969].map((y) => `<button class="stop" data-year="${y}" aria-pressed="${y === year}" style="left:${frac(y) * 100}%">${y}</button>`).join("");
  const few = t.clientWidth < 600 ? [-3000, 1, 1000, 1700, 2024] : t.clientWidth < 1000 ? [-3000, -1000, 1, 1000, 1400, 1700, 1900, 2024] : TICKS;
  const ticks = few.map((y) => `<span class="tick" style="left:${frac(y) * 100}%${y === -3000 ? ";translate:-20px" : ""}">${say(y)}</span>`).join("");
  const eras = ERAS.map(([n, y], i) => `<span class="era e${i}" style="left:${frac(y) * 100}%;width:${(frac(ERAS[i + 1]?.[1] ?? 2024) - frac(y)) * 100}%"><b>${n}</b></span>`).join("");
  const wide = t.clientWidth, gap = phone() ? 42 : 52; let last = -99;
  const shown = faces.line.filter((p) => { const x = frac(p.y) * wide; if (x - last < gap) return false; last = x; return true; });
  const row = look === 3 ? shown.map((p) => `<span class="face" title="${esc(p.n)}" style="left:${frac(p.y) * 100}%">${face(p)}</span>`).join("") : "";
  t.innerHTML = eras + row + ticks + now + stops;
}
const face = ({ f, c }) => `<img src="pics/faces/${f}" alt="" style="width:${1e5 / c[2]}%;left:${-c[0] / c[2] * 100}%;top:${-c[1] / c[2] * 100}%">`;

/** Names near the rim of the globe, or under a face, would float over the sky or the picture: hide them. */
let due = 0;
function tidyNames() {
  due = 0; if (!map.isStyleLoaded()) return;
  const c = map.getCenter(), rad = Math.PI / 180, wide = map.getZoom() > 3.4, boxes = marks.map((m) => [map.project(m.getLngLat()), m.getElement().offsetWidth / 2 + 6]);
  for (const [src, set] of [["names", data[year].stateNames], ["pnames", data[year].peopleNames]]) for (const f of set?.features ?? []) {
    const [x, y] = f.geometry.coordinates, cos = Math.sin(y * rad) * Math.sin(c.lat * rad) + Math.cos(y * rad) * Math.cos(c.lat * rad) * Math.cos((x - c.lng) * rad);
    let off = !wide && cos < .68;
    if (!off) { const p = map.project([x, y]); if (p.y < 80) off = true; const w = 5 * f.properties.n.length / (f.properties.n.includes(" ") ? 1.6 : 1); off ||= boxes.some(([q, r]) => Math.abs(q.x - p.x) < r + w && p.y > q.y - r - 14 && p.y < q.y + r + 32); }
    if (off !== !!f.off) { f.off = off; map.setFeatureState({ source: src, id: f.id }, { off }); }
  }
}
const tidySoon = () => { due ||= setTimeout(tidyNames, 90); };

function drawMarks() {
  marks.forEach((m) => m.remove());
  const M = MOMENTS[year], main = { n: M.who, at: M.at, own: `pics/${M.pic}-face.jpg` };
  marks = [...faces[year].slice(0, phone() ? 5 : 8), main].map((p) => {
    const b = document.createElement("button");
    b.className = p.own ? "mark lead" : "mark"; b.innerHTML = `<span>${p.own ? `<img src="${p.own}" alt="">` : face(p)}</span><em>${esc(p.n)}</em>`;
    b.onclick = (e) => { e.stopPropagation(); p.own ? openPerson() : note(`<b>${esc(p.n)}</b><span>${esc(p.d)}</span>`); };
    return new maplibregl.Marker({ element: b, opacityWhenCovered: "0" }).setLngLat(p.at).addTo(map);
  });
}

function words() {
  const M = MOMENTS[year], L = LOOKS[look], [fact, src] = M.facts[step];
  document.title = "Three looks for the atlas";
  $(".brand").textContent = L.brand; $(".tale h1").textContent = M.say; $(".go").textContent = M.go; $(".tale .src").href = M.src;
  $(".year").textContent = year;
  $(".person img").src = `pics/${M.pic}.jpg`; $(".person img").alt = M.who; $(".person img").style.objectPosition = M.focus;
  $("#who").textContent = M.who; $(".why").textContent = M.why; $(".fact").textContent = fact; $(".words .src").href = src; $(".credit").textContent = M.credit;
  $(".next").textContent = step < M.facts.length - 1 ? "What happened next" : year === 1492 ? "Jump to 1969" : "Jump to 1492";
  document.querySelectorAll(".pick button").forEach((b) => b.setAttribute("aria-pressed", +b.dataset.go === look));
}
function openPerson() { step = 0; note(); B.dataset.view = "person"; $(".person").hidden = false; words(); drawTime(); fly(true); $(".person").focus({ preventScroll: true }); }
function closePerson() { B.dataset.view = "open"; $(".person").hidden = true; drawTime(); fly(false); $(".go").focus({ preventScroll: true }); }
function note(html) { const p = $(".place"); p.hidden = !html; p.innerHTML = html ? html + '<button aria-label="Close">×</button>' : ""; if (html) p.lastChild.onclick = () => { note(); pickState(null); }; }

let picked = null;
function pickState(name) {
  for (const f of data[year].states.features) if (f.properties.n === picked || f.properties.n === name) map.setFeatureState({ source: "states", id: f.id }, { on: f.properties.n === name });
  picked = name;
}
const inRing = (r, x, y) => { let o = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) o = !o; return o; };
const holds = (g, x, y) => (g.type === "Polygon" ? [g.coordinates] : g.coordinates).some((p) => inRing(p[0], x, y) && !p.slice(1).some((h) => inRing(h, x, y)));
/** Who held this spot in both years. */
function whatWasHere({ lng, lat }) {
  const x = ((lng + 540) % 360) - 180, rows = [1492, 1969].map((y) => {
    const s = data[y].states.features.find((f) => holds(f.geometry, x, lat)), many = s ? [] : (data[y].peoples?.features ?? []).filter((f) => holds(f.geometry, x, lat));
    if (y === year) pickState(s ? s.properties.n : null);
    return s || many.length ? `<span><b>${y}</b> ${esc(s ? s.properties.n : many.slice(0, 3).map((f) => f.properties.n).join(", "))}</span>` : `<span><b>${y}</b> No state on our map</span>`;
  });
  if (!land.features.some((f) => holds(f.geometry, x, lat))) return note();
  note(`<b>What was here?</b>${rows.join("")}`);
}

async function show(first) {
  B.dataset.look = look; B.dataset.year = year; step = 0; picked = null; note();
  for (const k of ["stateNames", "peopleNames"]) data[year][k]?.features.forEach((f) => { f.off = false; });
  await Promise.all([LOOKS[look].display, LOOKS[look].text].flatMap((f) => ["400", "700", "800"].map((w) => document.fonts.load(`${w} 20px "${f}"`, "Aéā1"))));
  words(); drawTime();
  if (!map) {
    map = new maplibregl.Map({ container: "map", style: style(), center: MOMENTS[year].start, zoom: 1, minZoom: -.5, maxZoom: 6, attributionControl: false, dragRotate: false, pitchWithRotate: false, renderWorldCopies: false });
    map.touchZoomRotate.disableRotation(); map.on("click", (e) => whatWasHere(e.lngLat)); window.__map = map; map.on("move", tidySoon); map.on("idle", tidySoon);
    map.once("load", () => { $(".wait").remove(); });
  } else map.setStyle(style(), { diff: false });
  drawMarks(); fly(B.dataset.view === "person", null, first ? 0 : 1200);
}

const MADE = [
  ["Star photo", "ESO/S. Brunier, CC BY 4.0", "https://www.eso.org/public/images/eso0932a/"],
  ["Star ceiling, Palazzo Farnese, Caprarola", "photo by Livioandronico2013, CC BY-SA 4.0, cropped to size", "https://commons.wikimedia.org/wiki/File:Fresco_of_costellations_in_Palazzo_Farnese_(Caprarola).jpg"],
  ["Ships leaving Palos", "Ivan Aivazovsky, 1892, public domain", "https://commons.wikimedia.org/wiki/File:Aivazovsky_Ivan_Konstantinovic_-_Colon_Sortint_de_Palos.jpg"],
  ["Portrait said to be Columbus", "Sebastiano del Piombo, 1519, The Met, public domain", "https://commons.wikimedia.org/wiki/File:Portrait_of_a_Man,_Said_to_be_Christopher_Columbus.jpg"],
  ["Moon photos and Neil Armstrong", "NASA", "https://images.nasa.gov/details/as11-37-5528"],
  ["The Earth from space", "NASA Blue Marble", "https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/"],
  ["Mountains, sea floor, rivers and coasts", "Natural Earth", "https://www.naturalearthdata.com/"],
];
function credits() {
  const list = MADE.map(([a, b, u]) => `<li><a href="${u}" target="_blank" rel="noopener">${a}</a>: ${b}</li>`).join("");
  const used = [...faces[1492], ...faces[1969], ...faces.line], small = [...new Map(used.map((p) => [p.n, faces.credits[p.f]])).entries()].map(([n, c]) => `<li>${esc(n)}: ${esc(c)}</li>`).join("");
  note(`<b>Credits</b><ul>${list}${small}</ul>`);
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.go) { look = +b.dataset.go; history.replaceState(null, "", `#look-${look}`); show(true); }
  else if (b.dataset.year && b.classList.contains("stop")) { year = +b.dataset.year; show(); }
  else if (b.dataset.zoom) { b.dataset.zoom === "0" ? fly(B.dataset.view === "person") : map.zoomTo(map.getZoom() + +b.dataset.zoom * .8); }
  else if (b.matches(".who-made")) credits();
  else if (b.matches(".go")) openPerson();
  else if (b.matches(".back")) closePerson();
  else if (b.matches(".ask")) note("<b>What was here?</b><span>Tap any spot on the globe</span>");
  else if (b.matches(".next")) {
    const M = MOMENTS[year];
    if (step < M.facts.length - 1) { step++; words(); fly(true, M.facts[step][2]); } else { year = year === 1492 ? 1969 : 1492; show(); }
  }
});
addEventListener("keydown", (e) => { if (e.key === "Escape") { if (!$(".place").hidden) { note(); pickState(null); } else if (B.dataset.view === "person") closePerson(); } });
let wait; addEventListener("resize", () => { clearTimeout(wait); wait = setTimeout(() => { if (map) { map.resize(); drawTime(); fly(B.dataset.view === "person", null, 0); } }, 200); });

Promise.all(["data/water.json", "data/land.json", "data/faces.json", "data/1492.json", "data/1969.json"].map(get))
  .then(([w, l, f, a, b]) => { water = w; land = l; faces = f; data = { 1492: a, 1969: b }; return show(true); })
  .catch((e) => { console.error(e); $(".wait").textContent = "The map didn't load. Reload the page to try again."; });
}
