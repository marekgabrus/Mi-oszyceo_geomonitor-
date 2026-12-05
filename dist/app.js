"use strict";
const $ = (id) => document.getElementById(id),
  cv = $("canvas"),
  ctx = cv.getContext("2d");
const esc = (v) =>
  String(v ?? "brak danych").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const fmt = (v, n = 1) =>
  Number(v).toLocaleString("pl-PL", { maximumFractionDigits: n });
const metric = (a) =>
  a < 10000 ? fmt(a, 0) + " m²" : fmt(a / 10000, 2) + " ha";
const length = (d) => (d < 1000 ? fmt(d, 1) + " m" : fmt(d / 1000, 2) + " km");
const src = (url, label) =>
  /^https:\/\//.test(url)
    ? '<a rel="noopener noreferrer" target="_blank" href="' +
      esc(url) +
      '">' +
      esc(label) +
      "</a>"
    : esc(label);
const modes = {
  swipe: ["◧", "Suwak porównawczy"],
  dual: ["◫", "Dwie mapy"],
  overlay: ["▱", "Nakładanie warstw"],
  diff: ["◇", "Punkty porównawcze"],
  ortho: ["▧", "Ortofotomapa"],
};
const palette = {
  SP: "#ac8dcb",
  SU: "#f0a17e",
  SJ: "#eac278",
  SW: "#dba280",
  SZ: "#e2d3a0",
  SI: "#97aab4",
  SO: "#bbd8a0",
  SN: "#93c5a7",
  SK: "#b9b5ab",
  SG: "#cfa4ab",
  SC: "#aab8a1",
  SH: "#e8a295",
  SR: "#ced99c",
};
const col = (z) =>
  palette[z.properties.symbol.replace(/[0-9]/g, "")] || "#a4c7b9";
let parcels = [],
  parcelSearch = [],
  zones = [],
  plans = [],
  rasters = [],
  evidence = {},
  context = {},
  bySymbol = new Map(),
  byPlan = new Map(),
  W = 1,
  H = 1,
  ready = false,
  pending = false;
let state = {
  x: 6452773,
  y: 5658207,
  mpp: 2.2,
  mode: "swipe",
  cut: 0.5,
  selected: null,
  risk: null,
  layers: {
    topo: true,
    ortho: false,
    zones: true,
    plans: true,
    drawings: true,
    labels: true,
  },
  alpha: { zones: 0.65, plans: 0.8, drawings: 1, topo: 1, ortho: 1 },
};
let pts = [],
  buffer = null,
  gapStart = null,
  results = [],
  measureText = "",
  privatePoint = false;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
function toast(s) {
  $("toast").textContent = s;
  $("toast").style.display = "block";
  clearTimeout(toast.t);
  toast.t = setTimeout(() => ($("toast").style.display = "none"), 3000);
}
function tab(n) {
  for (let t of ["map", "risk", "tools"]) $(t + "Panel").hidden = t !== n;
  document
    .querySelectorAll("[data-tab]")
    .forEach((b) => b.classList.toggle("active", b.dataset.tab === n));
  if (n !== "tools") $("tool").value = "select";
}
function modal(title, tag, body) {
  $("title").textContent = title;
  $("eyebrow").textContent = tag;
  $("dialogbody").innerHTML = body;
  if (!$("dialog").open) $("dialog").showModal();
  $("dialog").scrollTop = 0;
}
$("hidePanel").onclick = () => $("side").classList.remove("open");
$("close").onclick = () => $("dialog").close();
$("mobile").onclick = () => $("side").classList.toggle("open");
document
  .querySelectorAll("[data-tab]")
  .forEach((b) => (b.onclick = () => tab(b.dataset.tab)));
function mainView() {
  return [0, 0, W, H];
}
function viewFor(x) {
  return state.mode === "dual"
    ? [x < W / 2 ? 0 : W / 2, 0, W / 2, H]
    : mainView();
}
function world(x, y, v = viewFor(x)) {
  return [
    state.x + (x - v[0] - v[2] / 2) * state.mpp,
    state.y - (y - v[1] - v[3] / 2) * state.mpp,
  ];
}
function screen(p, v) {
  return [
    v[0] + v[2] / 2 + (p[0] - state.x) / state.mpp,
    v[1] + v[3] / 2 - (p[1] - state.y) / state.mpp,
  ];
}
function frame() {
  if (!pending) {
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      draw();
    });
  }
}
function focus(b, pad = 1.28) {
  state.x = (b[0] + b[2]) / 2;
  state.y = (b[1] + b[3]) / 2;
  state.mpp = clamp(
    Math.max(
      (b[2] - b[0]) / (state.mode === "dual" ? W / 2 : W),
      (b[3] - b[1]) / H,
    ) * pad,
    0.12,
    100,
  );
  frame();
}
function imageFor(item) {
  if (!item.img && !item.failed) {
    item.img = new Image();
    item.img.onload = frame;
    item.img.onerror = () => {
      item.failed = true;
      frame();
    };
    item.img.src = item.file || item.url;
  }
  return item.img?.naturalWidth ? item.img : null;
}
function raster(item, v, b, opacity) {
  if (!item.extent || !G.near(b, item.extent)) return false;
  let img = imageFor(item);
  if (!img) return false;
  let e = item.extent,
    [x, y] = screen([e[0], e[3]], v);
  ctx.globalAlpha = opacity;
  ctx.drawImage(
    img,
    x,
    y,
    (e[2] - e[0]) / state.mpp,
    (e[3] - e[1]) / state.mpp,
  );
  ctx.globalAlpha = 1;
  return true;
}
function path(f, v) {
  ctx.beginPath();
  for (let r of G.rings(f)) {
    r.forEach((p, i) => {
      let [x, y] = screen(p, v);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.closePath();
  }
}
function paint(f, v, color, fill, stroke, width = 1) {
  path(f, v);
  if (fill) {
    ctx.globalAlpha = fill;
    ctx.fillStyle = color;
    ctx.fill("evenodd");
  }
  ctx.globalAlpha = stroke;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
  ctx.globalAlpha = 1;
}
function label(s, x, y, color = "#243a34") {
  ctx.font = "600 12px Arial";
  ctx.textAlign = "center";
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#fffffff0";
  ctx.strokeText(s, x, y);
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
}
function drawView(v, clip, old, project, difference) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(...clip);
  ctx.clip();
  let upper = world(v[0], 0, v),
    lower = world(v[0] + v[2], H, v),
    b = [upper[0], lower[1], lower[0], upper[1]],
    L = state.layers,
    A = state.alpha;
  ctx.fillStyle = "#e4eae3";
  ctx.fillRect(...v);
  for (let m of context.basemaps || [])
    if (L[m.id] || (m.id === "ortho" && state.mode === "ortho"))
      raster(m, v, b, A[m.id] ?? 1);
  if (old && L.drawings) for (let r of rasters) raster(r, v, b, A.drawings);
  if (old && L.plans) {
    ctx.setLineDash([6, 3]);
    for (let f of plans)
      if (G.near(f.b, b)) paint(f, v, "#315e60", 0, A.plans, 1.4);
    ctx.setLineDash([]);
  }
  if (L.parcels && state.mpp < 18) {
    for (let f of parcels)
      if (G.near(f.b, b)) {
        paint(f, v, "#534431", 0, A.parcels ?? 0.7, 0.8);
        if (state.mpp < 0.65) {
          let [x, y] = screen(f.properties.xy, v);
          label(f.properties.number, x, y);
        }
      }
  }
  let vis = project && L.zones ? zones.filter((f) => G.near(f.b, b)) : [];
  for (let f of vis)
    paint(f, v, col(f), difference ? 0.12 : A.zones, 0.98, 1.3);
  for (let m of context.overlays || [])
    if (L[m.id]) raster(m, v, b, A[m.id] ?? 1);
  let zone = bySymbol.get(state.selected);
  if (project && L.zones && zone && G.near(zone.b, b))
    paint(zone, v, "#2f4944", 0, 1, 2.4);
  if (difference || L.findings) {
    for (let a of evidence.points || []) {
      if (!Number.isFinite(a.x)) continue;
      let [x, y] = screen([a.x, a.y], v);
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, 2 * Math.PI);
      ctx.fillStyle = a.status === "POTWIERDZONE" ? "#216744" : "#ce7928";
      ctx.fill();
      if (state.mpp < 3) label(a.symbol || a.label, x, y - 8);
    }
  }
  if (difference || L.issues) {
    for (let r of evidence.risks) {
      if (r.status === "POTWIERDZONE" && !difference) continue;
      let f = bySymbol.get(r.zone);
      if (!f?.anchor || !G.near(f.b, b)) continue;
      let [x, y] = screen(f.anchor, v);
      ctx.fillStyle = r.status === "POTWIERDZONE" ? "#236c45" : "#a8641f";
      ctx.fillRect(x - 6, y + 6, 12, 12);
      label(r.id, x, y + 34);
    }
  }
  if (L.labels) {
    let taken = [];
    for (let f of vis.sort(
      (a, b) => b.properties.area_m2 - a.properties.area_m2,
    )) {
      let e = f.b;
      if ((e[2] - e[0]) / state.mpp < 34) continue;
      let p = f.properties.label || f.anchor;
      if (!p) continue;
      let [x, y] = screen(p, v);
      if (
        x < clip[0] + 12 ||
        x > clip[0] + clip[2] - 12 ||
        y < 35 ||
        y > H - 12 ||
        taken.some((q) => Math.abs(x - q[0]) < 50 && Math.abs(y - q[1]) < 16)
      )
        continue;
      label(f.properties.symbol, x, y);
      taken.push([x, y]);
    }
  }
  if (buffer) {
    let [x, y] = screen(buffer.p, v);
    ctx.beginPath();
    ctx.arc(x, y, buffer.r / state.mpp, 0, Math.PI * 2);
    ctx.fillStyle = "#1e695820";
    ctx.fill();
    ctx.strokeStyle = "#145748";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "#165846";
    ctx.fillRect(x - 3, y - 3, 6, 6);
  }
  if (pts.length) {
    ctx.beginPath();
    pts.forEach((p, i) => {
      let [x, y] = screen(p, v);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    if (["area", "intersection"].includes($("tool").value)) ctx.closePath();
    ctx.strokeStyle = "#174b40";
    ctx.lineWidth = 3;
    ctx.stroke();
    for (let p of pts) {
      let [x, y] = screen(p, v);
      ctx.fillStyle = "white";
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}
function draw() {
  if (!ready) return;
  ctx.clearRect(0, 0, W, H);
  let mode = state.mode,
    cut = W * state.cut,
    v = mainView();
  if (mode === "swipe") {
    drawView(v, [0, 0, cut, H], true, false, false);
    drawView(v, [cut, 0, W - cut, H], false, true, false);
  } else if (mode === "dual") {
    for (let i = 0; i < 2; i++) {
      let s = [(i * W) / 2, 0, W / 2, H];
      drawView(s, s, !i, !!i, false);
    }
    ctx.fillStyle = "white";
    ctx.fillRect(W / 2 - 1, 0, 2, H);
  } else
    drawView(
      v,
      v,
      mode === "overlay" || mode === "diff",
      true,
      mode === "diff",
    );
  $("divider").hidden = mode !== "swipe";
  $("divider").style.left = state.cut * 100 + "%";
  $("divider").setAttribute("aria-valuenow", Math.round(state.cut * 100));
  $("leftBadge").hidden = !["swipe", "dual", "overlay", "diff"].includes(mode);
  $("rightBadge").textContent =
    mode === "diff" ? "Porównanie · punkty kontrolne" : "POG · projekt";
  $("scale").textContent =
    "100 px ≈ " + length(100 * state.mpp) + " · EPSG:2177";
  let b = [
    state.x - (W * state.mpp) / 2,
    state.y - (H * state.mpp) / 2,
    state.x + (W * state.mpp) / 2,
    state.y + (H * state.mpp) / 2,
  ];
  $("mapStatus").textContent =
    mode === "diff"
      ? "Punkty odniesienia · brak wektorowych granic dawnych funkcji"
      : state.layers.drawings && rasters.some((r) => G.near(r.extent, b))
        ? "Rysunki MPZP · GISON   /   projekt POG · Gmina Jelcz-Laskowice"
        : "Granice APP i projekt POG · zakres rysunków MPZP ograniczony";
}
function resize() {
  W = cv.clientWidth;
  H = cv.clientHeight;
  let d = Math.min(devicePixelRatio || 1, 2);
  cv.width = Math.round(W * d);
  cv.height = Math.round(H * d);
  ctx.setTransform(d, 0, 0, d, 0, 0);
  frame();
}
new ResizeObserver(resize).observe(cv);
function mode(n) {
  state.mode = n;
  document
    .querySelectorAll("[data-mode]")
    .forEach((b) => b.classList.toggle("activeMode", b.dataset.mode === n));
  frame();
}
function zoom(f, x = W / 2, y = H / 2) {
  let v = viewFor(x),
    p = world(x, y, v);
  state.mpp = clamp(state.mpp * f, 0.1, 150);
  let q = world(x, y, v);
  state.x += p[0] - q[0];
  state.y += p[1] - q[1];
  frame();
}
$("plus").onclick = () => zoom(0.67, state.mode === "dual" ? W / 4 : W / 2);
$("minus").onclick = () => zoom(1.5, state.mode === "dual" ? W / 4 : W / 2);
cv.onwheel = (e) => {
  e.preventDefault();
  zoom(Math.exp(clamp(e.deltaY, -400, 400) * 0.002), e.offsetX, e.offsetY);
};
cv.onkeydown = (e) => {
  if (e.key === "+" || e.key === "=") $("plus").click();
  else if (e.key === "-") $("minus").click();
  else if (e.key.startsWith("Arrow")) {
    e.preventDefault();
    let step = state.mpp * 60;
    state.x += (e.key === "ArrowRight") * step - (e.key === "ArrowLeft") * step;
    state.y += (e.key === "ArrowUp") * step - (e.key === "ArrowDown") * step;
    frame();
  }
};
let pointers = new Map(),
  drag = null,
  pinch = 0;
cv.onpointerdown = (e) => {
  cv.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, [e.offsetX, e.offsetY]);
  if (pointers.size === 1) drag = { x: e.offsetX, y: e.offsetY, moved: false };
  else {
    drag.moved = true;
    let a = [...pointers.values()];
    pinch = Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]);
  }
};
cv.onpointermove = (e) => {
  let p = pointers.get(e.pointerId);
  if (!p) return;
  let x = e.offsetX,
    y = e.offsetY;
  pointers.set(e.pointerId, [x, y]);
  if (pointers.size === 2) {
    let [a, b] = [...pointers.values()],
      d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (d > 1 && pinch > 1)
      zoom(pinch / d, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    pinch = d;
    return;
  }
  if (!drag) return;
  if (Math.hypot(x - drag.x, y - drag.y) > 3) drag.moved = true;
  state.x -= (x - p[0]) * state.mpp;
  state.y += (y - p[1]) * state.mpp;
  frame();
};
cv.onpointerup = (e) => {
  pointers.delete(e.pointerId);
  if (!pointers.size) {
    if (drag && !drag.moved && ready) clickPoint(world(e.offsetX, e.offsetY), e.offsetX);
    drag = null;
  }
};
cv.onpointercancel = () => {
  pointers.clear();
  drag = null;
};
function divider(e) {
  state.cut = clamp(
    (e.clientX - cv.getBoundingClientRect().left) / W,
    0.02,
    0.98,
  );
  frame();
}
$("divider").onpointerdown = (e) => {
  $("divider").setPointerCapture(e.pointerId);
  divider(e);
};
$("divider").onpointermove = (e) => {
  if ($("divider").hasPointerCapture(e.pointerId)) divider(e);
};
$("divider").onkeydown = (e) => {
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    state.cut = clamp(
      state.cut + (e.key === "ArrowLeft" ? -0.02 : 0.02),
      0.02,
      0.98,
    );
    frame();
  }
};
const limits = (p) => [
  ["Powierzchnia strefy", metric(p.area_m2)],
  ["Maks. wysokość", p.height == null ? "brak danych" : fmt(p.height) + " m"],
  [
    "Maks. intensywność nadziemna",
    p.intensity == null ? "brak danych" : fmt(p.intensity, 3),
  ],
  [
    "Maks. udział zabudowy",
    p.coverage == null ? "brak danych" : fmt(p.coverage) + "%",
  ],
  [
    "Min. pow. biologicznie czynna",
    p.green == null ? "brak danych" : fmt(p.green) + "%",
  ],
];
const dl = (rows) =>
  "<dl>" +
  rows
    .map(([a, b]) => "<dt>" + esc(a) + "</dt><dd>" + esc(b) + "</dd>")
    .join("") +
  "</dl>";
function sourceList(ids) {
  return (evidence.sources || [])
    .filter((s) => ids?.includes(s.id))
    .map((s) => src(s.url, s.title))
    .join(" · ");
}
function pointsTable() {
  return (
    "<table><tr><th>MPZP 2001</th><th>Strefa punktu</th><th>Dotychczasowa funkcja</th></tr>" +
    (evidence.north || [])
      .map(
        (a) =>
          "<tr><td>" +
          esc(a.symbol) +
          "</td><td>" +
          esc(a.zone || a.relation) +
          "</td><td>" +
          esc(a.old) +
          "</td></tr>",
      )
      .join("") +
    "</table><p>Źródła: " +
    sourceList(["N01", "NR", "POG"]) +
    "</p>"
  );
}
function card(f) {
  let p = f.properties;
  resetMeasure();
  state.selected = p.symbol;
  frame();
  let list = p.plans
    .map((a) => {
      let h = byPlan.get(a.id)?.properties;
      return h
        ? "<p>" +
            src(h.source, h.name) +
            (h.act === "XXXVII/331/2001"
              ? "<br>Uchwała z 27 czerwca 2001 r. (tekst uchwały, s. 2)."
              : "") +
            "<br>Data w rejestrze APP " +
            esc(h.date) +
            " · wspólna powierzchnia " +
            metric(a.area_m2) +
            "</p>"
        : "";
    })
    .join("");
  let north = p.symbol === "40SP",
    risks = (evidence.risks || []).filter((r) => r.zone === p.symbol);
  modal(
    p.symbol + " · " + p.name,
    "KARTA STREFY · PROJEKT Z 09.11.2026",
    '<b class="status">POTWIERDZONE · GML projektu</b><p>'+pointScope+' '+ouz+'</p>' +
      dl(limits(p)) +
      "<h3>Profil podstawowy</h3><p>" +
      esc(p.basic.join(", ") || "brak danych") +
      "</p><h3>Profil dodatkowy</h3><p>" +
      esc(p.additional.join(", ") || "brak pozycji w GML") +
      "</p><h3>Obowiązujące MPZP w granicach strefy</h3>" +
      (list ||
        "<p>BRAK DANYCH o przecięciu z planami zakwalifikowanymi w rejestrze APP.</p>") +
      (north
        ? "<h3>Miłoszyce Północ · kontrola rysunku</h3><p>Test lokalizacji punktów wewnątrz wydzieleń. Zasięg całych wydzieleń wymaga wektoryzacji linii rozgraniczających.</p>" +
          pointsTable() + "<h3>Odległość od granicy 40SP</h3>" + dl(["6SI","50SU","141SJ","227SU","9SU","22SP","6SU"].map(k=>[k,length(G.gap(f,bySymbol.get(k)))])) + "<p>POTWIERDZONE · najkrótsza odległość między granicami stref projektu.</p>"
        : "<p>BRAK DANYCH o pełnym podziale strefy według dotychczasowych funkcji. Dotychczasowe przeznaczenie wymaga odczytu rysunku i uchwały dla wskazanego miejsca.</p>") +
      risks
        .map(
          (r) =>
            '<div class="notice"><b>' +
            esc(r.status) +
            "</b> · " +
            esc(r.title) +
            "<br>" +
            esc(r.consequences) +
            "</div>",
        )
        .join("") +
      "<p>Projekt określa proponowane ramy planowania. Przy ocenie konkretnego zamierzenia sprawdź ustalenia obowiązującego MPZP.</p>" +
      src(p.source, "Dokumentacja konsultacyjna BIP") +
      '<hr><button id="zonePDF">Pobierz PDF tej strefy</button> <button id="makeNote">Przygotuj uwagę</button> <button id="zoneLink">Kopiuj link do strefy</button> <a href="uwagi.html?zone='+encodeURIComponent(p.symbol)+'">Generator uwag</a>',
  );
  $("zonePDF").onclick=()=>zonePDF(f);
  $("makeNote").onclick = () => note(f);
  $("zoneLink").onclick = () => share();
}
function riskCard(r, open = true) {
  resetMeasure();
  let f = bySymbol.get(r.zone);
  if (f) {
    state.selected = r.zone;
    focus(f.b, 1.4);
  }
  state.risk = r.id;
  if (!open) return;
  modal(
    r.title,
    "REJESTR · " + r.id,
    dl([
      ["Poziom potwierdzenia", r.status],
      ["Lokalizacja", r.location],
      ["Priorytet", r.priority],
      ["Stan obowiązujący", r.old],
      ["Projekt", r.proposed],
      ["Możliwe skutki", r.consequences],
      ["Proponowane działanie", r.action],
      ["Aktualizacja", r.updated],
    ]) +
      sourceList(r.sources) +
      '<hr><button id="risklink">Kopiuj link do wpisu</button> ' +
      (f ? '<button id="riskNote">Przygotuj uwagę</button>' : ""),
  );
  $("risklink").onclick = share;
  if (f) $("riskNote").onclick = () => note(f, r);
}
function note(f, r) {
  let p = f.properties;
  let legal = (evidence.legal || []).map((l) => l.text).join("\n");
  let body = [
    "Projekt uwagi do projektu planu ogólnego gminy Jelcz-Laskowice",
    "Obszar: " + p.symbol + " – " + p.name + ".",
    "W projekcie w profilu podstawowym wskazano: " + p.basic.join(", ") + ".",
    ...limits(p).map((a) => a[0] + ": " + a[1]),
    "Wniosek: proszę o ponowną analizę granic i profilu strefy " +
      p.symbol +
      " w odniesieniu do sąsiedniej zabudowy i funkcji określonych w obowiązujących MPZP.",
    r?.status === "POTWIERDZONE"
      ? r.action
      : "Proponowana korekta granic lub profilu: [uzupełnij proponowane rozwiązanie].",
    "Uzasadnienie: [opisz wpływ na wskazany teren i swoje argumenty].",
    r?.status === "POTWIERDZONE" ? r.old+" "+r.proposed : "",
    legal,
    ...evidence.sources.filter(s=>["UPZP","FORM",...(r?.sources||[])].includes(s.id)).map(s=>s.title+" · "+s.url),
    "Źródło danych: " + p.source,
    ...p.plans.map((a) => byPlan.get(a.id)?.properties.source).filter(Boolean),
    "Mapa poglądowa w załączniku. Dane POG z 09.11.2026. Parametry: POTWIERDZONE w GML.",
  ]
    .filter(Boolean)
    .join("\n\n");
  modal(
    "Projekt uwagi",
    "KONSULTACJE SPOŁECZNE",
    '<p>Uzupełnij wniosek i uzasadnienie. Tekst i mapę możesz dołączyć do oficjalnego formularza.</p><textarea id="noteText"></textarea><p>' +
      src(
        "https://www.gov.pl/web/rozwoj-technologia/formularz-pisma-dotyczacego-aktu-planowania-przestrzennego",
        "Oficjalny formularz pisma dotyczącego aktu planowania przestrzennego",
      ) +
      '</p><button id="copyNote">Kopiuj tekst</button> <button id="printNote">Pobierz PDF z mapą</button>',
  );
  $("noteText").value = body;
  $("copyNote").onclick = () => copy($("noteText").value);
  $("printNote").onclick = () =>
    printReport(
      "Projekt uwagi · " + p.symbol,
      "<pre>" + esc($("noteText").value) + "</pre>",
    );
}
function isPlanSide(x) {
  return (state.mode === "swipe" && x < W * state.cut) ||
    (state.mode === "dual" && x < W / 2);
}
const pointScope = "Wynik dotyczy wskazanego punktu. Działka może obejmować kilka różnych przeznaczeń lub stref.";
const beta = "BETA – materiał poglądowy";
const ouz = "Analiza nie uwzględnia obszarów uzupełnienia zabudowy (OUZ).";
function planCard(p) {
  state.selected = null;
  state.risk = null;
  const hits = plans.filter(f => G.has(f,p));
  const body = hits.map(({properties:h}) => "<p>"+src(h.source,h.name)+"<br>Uchwała "+esc(h.act)+" · data w rejestrze APP "+esc(h.date)+"</p>").join("");
  const info = "<p>"+pointScope+"</p>"+(body || "<p>BRAK DANYCH o zasięgu obowiązującego planu w tym punkcie.</p>")+"<p>Brak zweryfikowanego odczytu przeznaczenia dla wskazanego punktu. Sprawdź linie rozgraniczające na rysunku i ustalenia właściwej uchwały.</p>";
  modal("MPZP we wskazanym punkcie","STAN OBECNY · ZASIĘGI WEDŁUG APP",info+'<button id="pointPDF">Pobierz PDF dla punktu</button>');
  $("pointPDF").onclick=()=>printReport("MPZP we wskazanym punkcie",info);
  frame();
}
function clickPoint(p, x) {
  let t = $("tool").value,
    f = zones.find((f) => G.has(f, p));
  if (t === "buffer") {
    runBuffer(p);
    return;
  }
  if (t === "intersection" || t === "line" || t === "area") {
    pts.push(p);
    let n =
      t !== "line"
        ? G.area(pts)
        : pts.reduce(
            (n, a, i) =>
              n +
              (i ? Math.hypot(a[0] - pts[i - 1][0], a[1] - pts[i - 1][1]) : 0),
            0,
          );
    if (t === "intersection" && pts.length >= 3) {
      let f = bySymbol.get(state.selected);
      if (!f) {
        toast("Najpierw wybierz strefę w karcie");
        return;
      }
      try {
        let cut = polygonClipping.intersection(f.geometry.coordinates, [
          [...pts, pts[0]],
        ]);
        n = cut.reduce(
          (n, p) => n + p.reduce((a, r, i) => a + (i ? -1 : 1) * G.area(r), 0),
          0,
        );
        measureText =
          "Przecięcie obrysu ze strefą " + state.selected + ": " + metric(n);
        $("analysis").textContent = measureText;
        frame();
        return;
      } catch {
        toast("Sprawdź obrys poligonu");
        return;
      }
    }
    measureText =
      (t !== "line" ? "Powierzchnia: " + metric(n) : "Długość: " + length(n)) +
      " · " +
      pts.length +
      " pkt";
    $("analysis").textContent = measureText;
    frame();
    return;
  }
  if (t === "gap") {
    if (!f) {
      toast("Wskaż punkt wewnątrz strefy");
      return;
    }
    if (!gapStart) {
      gapStart = f;
      $("analysis").textContent =
        "Pierwsza strefa: " + f.properties.symbol + ". Wskaż drugą.";
    } else {
      measureText =
        gapStart.properties.symbol +
        " ↔ " +
        f.properties.symbol +
        " · " +
        length(G.gap(gapStart, f));
      $("analysis").textContent = measureText;
      gapStart = null;
    }
    return;
  }
  resetMeasure();
  state.selected=null;
  state.risk=null;
  frame();
  if (isPlanSide(x)) return planCard(p);
  if (f) {
    card(f);
  } else toast("Brak strefy projektu w tym punkcie");
}
function resetMeasure() {
  pts = [];
  buffer = null;
  gapStart = null;
  results = [];
  measureText = "";
  privatePoint = false;
  $("analysis").innerHTML = "";
  frame();
}
const hints = {
  intersection:
    "Wybierz najpierw strefę w karcie. Następnie klikaj wierzchołki obszaru do przecięcia z wybraną strefą.",
  select: "Kliknij strefę, aby otworzyć kartę.",
  buffer:
    "Kliknij punkt na mapie albo wyszukaj adres. Analiza odbywa się na Twoim urządzeniu.",
  line: "Klikaj kolejne punkty linii. Wynik aktualizuje się po każdym punkcie.",
  area: "Wskaż kolejno wierzchołki obwodu bez przecinania boków. Obrys zamyka się automatycznie.",
  gap: "Kliknij kolejno dwie strefy. Wynik określa odległość między ich granicami.",
};
$("tool").onchange = () => {
  resetMeasure();
  $("hint").textContent = hints[$("tool").value];
  if (innerWidth < 651) $("side").classList.remove("open");
};
$("clear").onclick = resetMeasure;
$("radius").onchange = () => {
  if (buffer) runBuffer(buffer.p);
};
function bufferTable() {
  return (
    "<table><tr><th>Strefa</th><th>Do granicy</th><th>W buforze</th></tr>" +
    results
      .map(
        ({ f, d, a }) =>
          "<tr><td>" +
          esc(f.properties.symbol) +
          "</td><td>" +
          length(d) +
          "</td><td>" +
          metric(a) +
          "</td></tr>",
      )
      .join("") +
    "</table>"
  );
}
function bufferDetails() {
  return "<p>"+pointScope+" Podczas wyszukiwania działki środek bufora jest punktem wewnątrz działki.</p>" + (
    ["produkc", "skład|magazyn", "zieleni|lasu"]
      .map((s, i) => {
        let found = results.filter(({ f }) =>
          f.properties.basic
            .concat(f.properties.additional)
            .some((v) => new RegExp(s, "i").test(v)),
        );
        return (
          "<p><b>" +
          ["Produkcja", "Składy i magazyny¹", "Zieleń lub las"][i] +
          "</b> · " +
          (found.map(({ f }) => esc(f.properties.symbol)).join(", ") ||
            "brak bezpośredniego wskazania w nazwach profili") +
          "</p>"
        );
      })
      .join("") +
    "<p>¹ Klasyfikacja według dosłownych nazw profili. Dopuszczalność konkretnej funkcji magazynowej wymaga sprawdzenia pełnej klasyfikacji i MPZP.</p>" +
    ((evidence.risks || [])
      .filter((r) => results.some((a) => a.f.properties.symbol === r.zone))
      .map((r) => "<p>" + esc(r.status) + " · " + esc(r.title) + "</p>")
      .join("") || "<p>Brak wpisu rejestru dla stref w promieniu.</p>")
  );
}
function runBuffer(p) {
  let r = Number($("radius").value);
  if (!Number.isFinite(r) || r < 1 || r > 20000) {
    toast("Wybierz promień od 1 do 20 000 m");
    return;
  }
  state.selected=null;
  state.risk=null;
  buffer = { p, r };
  privatePoint = true;
  let b = [p[0] - r, p[1] - r, p[0] + r, p[1] + r];
  results = zones
    .filter((f) => G.near(b, f.b))
    .map((f) => ({ f, d: G.boundary(f, p), a: G.disk(f, p, r) }))
    .filter((o) => o.d <= r || G.has(o.f, p))
    .sort((a, b) => a.d - b.d);
  measureText = "Otoczenie punktu · " + length(r);
  $("analysis").innerHTML =
    "<h3>" +
    esc(measureText) +
    "</h3>" +
    bufferTable() +
    bufferDetails() +
    '<button id="reportRadius">Raport PDF</button>';
  $("reportRadius").onclick = () =>
    printReport(measureText, bufferTable() + bufferDetails());
  frame();
  if (innerWidth < 651) $("side").classList.add("open");
}
function withData(id, cb) {
  let f = bySymbol.get(id);
  if (!f) return;
  state.risk = null;
  state.selected = id;
  focus(f.b, 1.45);
  if (cb) cb(f);
}
$("north").onclick = () => {
  withData("40SP", card);
};
$("home").onclick = () => {
  resetMeasure();
  state.selected = null;
  state.risk = null;
  let f = bySymbol.get("40SP");
  if (f) {
    let n = context.addresses || [];
    let b = n.length
      ? n.reduce(
          (v, a) => [
            Math.min(v[0], a.x),
            Math.min(v[1], a.y),
            Math.max(v[2], a.x),
            Math.max(v[3], a.y),
          ],
          [Infinity, Infinity, -Infinity, -Infinity],
        )
      : [f.b[0] - 2900, f.b[1] - 1700, f.b[2] + 700, f.b[3] + 1200];
    focus(b);
  }
};
function search() {
  let s = $("search").value.trim().toLocaleLowerCase("pl");
  if (!s) return;
  let sym = bySymbol.get(s.toUpperCase());
  if (sym) {
    $("side").classList.remove("open");
    withData(sym.properties.symbol, card);
    return;
  }
  let a = [...(context.addresses || []), ...parcelSearch].find(
    (a) => a.name.toLocaleLowerCase("pl") === s,
  );
  if (a) {
    if (a.parcel) {
      state.layers.parcels = true;
      let c = document.querySelector("[data-layer=parcels]");
      if (c) c.checked = true;
    }
    tab("tools");
    $("tool").value = "buffer";
    state.x = a.x;
    state.y = a.y;
    state.mpp = Math.max(1, (Number($("radius").value) * 2.5) / Math.min(W, H));
    runBuffer([a.x, a.y]);
    return;
  }
  $("searchMsg").textContent =
    "Wybierz nazwę z listy lub wskaż punkt na mapie.";
}
$("search").oninput = () => {
  let s = $("search").value.toLocaleLowerCase("pl");
  let names = [
    ...bySymbol.keys(),
    ...(context.addresses || []).map((a) => a.name),
    ...parcelSearch.map((a) => a.name),
  ];
  $("suggest").innerHTML = names
    .filter((n) => n.toLocaleLowerCase("pl").includes(s))
    .slice(0, 35)
    .map((n) => '<option value="' + esc(n) + '">')
    .join("");
  $("searchMsg").textContent = "";
};
// A modal changes focus, which can dispatch a nested change event.
let searchInProgress = false;
function submitSearch() {
  if (!ready || searchInProgress) return;
  searchInProgress = true;
  try {
    search();
  } finally {
    searchInProgress = false;
  }
}
$("search").onchange = submitSearch;
$("search").onkeydown = (e) => {
  if (e.key !== "Enter" || e.isComposing) return;
  // Do not let the default Enter action activate the newly focused modal button.
  e.preventDefault();
  submitSearch();
};
function copy(s) {
  const clip = navigator.clipboard;
  return (clip ? clip.writeText(s) : Promise.reject())
    .then(() => toast("Skopiowano"))
    .catch(() =>
      modal(
        "Skopiuj ręcznie",
        "UDOSTĘPNIANIE",
        "<textarea readonly>" + esc(s) + "</textarea>",
      ),
    );
}
function share() {
  let p = new URLSearchParams({
    x: state.x.toFixed(1),
    y: state.y.toFixed(1),
    s: state.mpp.toFixed(4),
    m: state.mode,
    c: state.cut.toFixed(3),
    l: Object.keys(state.layers)
      .filter((k) => state.layers[k])
      .join(","),
    a: JSON.stringify(state.alpha),
  });
  if (state.selected) p.set("z", state.selected);
  if (state.risk) p.set("r", state.risk);
  let u = new URL(location.href);
  u.hash = p;
  function send() {
    copy(u.href);
  }
  if (privatePoint) {
    modal(
      "Udostępnić położenie widoku?",
      "PRYWATNOŚĆ",
      '<p>Link zawiera współrzędne środka mapy. Mogą wskazać okolicę wybranego adresu.</p><button id="agree">Skopiuj link z położeniem</button>',
    );
    $("agree").onclick = send;
  } else send();
}
$("share").onclick = share;
function legendItems() {
  let types = new Map();
  for (let f of zones)
    types.set(f.properties.symbol.replace(/[0-9]/g, ""), [
      col(f),
      f.properties.name,
    ]);
  return [...types].sort((a, b) => a[0].localeCompare(b[0]));
}
function exportCanvas(symbol = null) {
  draw();
  let out = document.createElement("canvas"),
    legend = legendItems(),
    scale = 2,
    extra = 120 + Math.ceil(legend.length / 2) * 20;
  out.width = Math.max(W, 640) * scale;
  out.height = (H + extra) * scale;
  let c = out.getContext("2d");
  c.scale(scale, scale);
  c.fillStyle = "white";
  c.fillRect(0, 0, out.width, out.height);
  c.drawImage(cv, 0, 0, W, H);
  c.font = "bold 14px Arial";
  c.fillStyle = "#173e34";
  c.fillText(
    "GeoMonitor v1.1.0 · " +
      modes[state.mode][1] +
      " · " +
      (symbol || "widok mapy")+" · "+beta,
    12,
    H + 22,
  );
  if (["dual", "swipe"].includes(state.mode)) {
    let x = state.mode === "dual" ? W / 2 : W * state.cut;
    c.fillStyle = "white";
    c.fillRect(x - 1, 0, 2, H);
    for (let [s, xx] of [
      ["MPZP", 8],
      ["POG · projekt", x + 6],
    ]) {
      c.fillStyle = "#174b40";
      c.fillRect(xx, 8, 94, 21);
      c.fillStyle = "white";
      c.fillText(s, xx + 4, 24);
    }
  }
  c.fillStyle = "#314e43";
  c.font = "12px Arial";
  c.fillText(
    "POG 09.11.2026 · MPZP / GISON · GUGiK · EGiB pow. oławski | odczyt 29.11.2026 | EPSG:2177",
    12,
    H + 43,
  );
  c.fillText(
    "Geometria GML: POTWIERDZONE. Porównania punktowe. Pominięto OUZ.",
    12,
    H + 62,
  );
  legend.forEach(([k, [color, name]], i) => {
    let x = 12 + ((i % 2) * Math.max(W, 640)) / 2,
      y = H + 82 + Math.floor(i / 2) * 20;
    c.fillStyle = color;
    c.fillRect(x, y - 10, 14, 11);
    c.fillStyle = "#314e43";
    c.fillText(k + " · " + name, x + 20, y);
  });
  return out;
}
async function printReport(title, body, symbol = null) {
  try {
    let map = exportCanvas(symbol),
      doc = new jspdf.jsPDF({ compress: true });
    let font = await fetch("vendor/GeoSans.ttf");
    if (!font.ok) throw Error("font");
    let bytes = new Uint8Array(await font.arrayBuffer()),
      bin = "";
    for (let i = 0; i < bytes.length; i += 8192)
      bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
    doc.addFileToVFS("GeoSans.ttf", btoa(bin));
    doc.addFont("GeoSans.ttf", "GeoSans", "normal");
    doc.setFont("GeoSans");
    doc.setFontSize(15);
    doc.text(title, 13, 18);
    doc.setFontSize(10);
    doc.text("Miłoszyceco · GeoMonitor v1.1.0 · dane 29.11.2026", 13, 27);
    let w = 184,
      h = (w * map.height) / map.width;
    if (h > 197) {
      w *= 197 / h;
      h = 197;
    }
    doc.addImage(map.toDataURL("image/jpeg", 0.91), "JPEG", 13, 34, w, h);
    let y = 42 + h;
    let box = document.createElement("div");
    box.innerHTML = body;
    for (let a of box.querySelectorAll("a")) a.append(" · " + a.href + "\n");
    for (let el of box.querySelectorAll("td,th,dt")) el.append("  ");
    for (let el of box.querySelectorAll("h2,h3,p,br,dd,tr,pre")) el.after("\n");
    let text =
      box.textContent +
      "\nMetoda: geometria płaska EPSG:2177. Pole przecięcia z buforem obliczono analitycznie dla okręgu. Dokładność położenia zależy od źródła. Porównania punktowe nie określają powierzchni całych wydzieleń.";
    for (let line of doc.splitTextToSize(text, 182)) {
      if (y > 280) {
        doc.addPage();
        y = 17;
      }
      doc.text(line, 13, y);
      y += 5.2;
    }
    for(let i=1;i<=doc.getNumberOfPages();i++){
      doc.setPage(i); doc.setFontSize(9); doc.text(beta+" · Pominięto OUZ",13,290);
    }
    doc.save("GeoMonitor_v1.1.0_raport.pdf");
  } catch (e) {
    toast("Błąd eksportu PDF: " + e.message);
  }
}
$("export").onclick = () => {
  modal(
    "Eksport widoku",
    "MAPA I RAPORT",
    '<p>Eksport obejmuje bieżący widok, legendę i źródła danych.</p><button id="png">Pobierz mapę PNG</button> <button id="pdf">Pobierz raport PDF</button>',
  );
  $("png").onclick = () =>
    exportCanvas().toBlob((blob) => {
      let a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "GeoMonitor_v1.1.0_mapa.png";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    });
  $("pdf").onclick = () => {
    if(buffer) return printReport(measureText,bufferTable()+bufferDetails());
    printReport("Raport z widoku mapy","<p>"+ouz+"</p><p>Szczegółowy raport dla strefy lub planu możesz pobrać bezpośrednio z jego karty.</p>"+(measureText?"<p>"+esc(measureText)+"</p>":""));
  };
};
function zonePDF(f) {
  printReport("Projekt POG · "+f.properties.symbol,
(f
        ? "<h2>" +
          esc(f.properties.symbol + " · " + f.properties.name) +
          "</h2>" +
          dl(limits(f.properties)) +
          dl([["Profil podstawowy",f.properties.basic.join(", ")],["Profil dodatkowy",f.properties.additional.join(", ")]])+
          f.properties.plans.map(m=>{let p=byPlan.get(m.id).properties;return "<p>"+src(p.source,p.name)+" · "+metric(m.area_m2)+" we wspólnym zasięgu.</p>"}).join("")+
          evidence.risks.filter(r=>r.zone===f.properties.symbol).map(r=>"<p>"+esc(r.status+" · "+r.old+" "+r.proposed+" Możliwy skutek: "+r.consequences)+"</p>").join("")+
          src(f.properties.source, "Projekt POG w BIP")
        : "") +
        (f?.properties.symbol === "40SP" ? pointsTable() : ""), f.properties.symbol);
}
function anchor(f) {
  let b = f.b;
  for (let t of [0.5, 0.36, 0.64, 0.23, 0.77]) {
    let y = b[1] + (b[3] - b[1]) * t,
      xx = [];
    for (let r of G.rings(f))
      for (let i = 1; i < r.length; i++) {
        let a = r[i - 1],
          c = r[i];
        if (a[1] > y !== c[1] > y)
          xx.push(a[0] + ((c[0] - a[0]) * (y - a[1])) / (c[1] - a[1]));
      }
    xx.sort((a, b) => a - b);
    let k = 0;
    for (let i = 2; i + 1 < xx.length; i += 2)
      if (xx[i + 1] - xx[i] > xx[k + 1] - xx[k]) k = i;
    if (xx.length > 1) return [(xx[k] + xx[k + 1]) / 2, y];
  }
  return null;
}
function controls() {
  for (let [k, [icon, name]] of Object.entries(modes)) {
    let b = document.createElement("button");
    b.dataset.mode = k;
    b.innerHTML = '<span aria-hidden="true">' + icon + "</span>" + esc(name);
    b.onclick = () => {
      mode(k);
      if (innerWidth < 651) $("side").classList.remove("open");
    };
    $("modes").append(b);
  }
  let layers = [
    ["zones", "Strefy projektu POG"],
    ["drawings", "Rysunki MPZP"],
    ["plans", "Granice MPZP"],
    ["labels", "Symbole stref"],
    ["parcels", "Działki ewidencyjne"],
    ...(context.basemaps || []).filter(Boolean).map((m) => [m.id, m.name]),
    ...(context.overlays || []).map((m) => [m.id, m.name]),
    ["findings", "Punkty porównania"],
    ["issues", "Miejsca do analizy"],
  ];
  for (let [k, t] of layers) {
    let d = document.createElement("div");
    d.className = "layer";
    d.innerHTML =
      '<label><input type="checkbox">' +
      esc(t) +
      "</label>" +
      (k === "labels" || k === "issues" || k === "findings"
        ? ""
        : '<input type="range" min="0" max="1" step=".05" aria-label="Przezroczystość: ' +
          esc(t) +
          '">');
    let c = d.querySelector("input");
    c.dataset.layer = k;
    c.checked = !!state.layers[k];
    c.onchange = () => {
      state.layers[k] = c.checked;
      frame();
    };
    let s = d.querySelector("[type=range]");
    if (s) {
      s.value = state.alpha[k] ?? 1;
      s.oninput = () => {
        state.alpha[k] = Number(s.value);
        frame();
      };
    }
    $("layers").append(d);
  }
  $("legend").innerHTML =
    legendItems()
      .map(
        ([k, [c, n]]) =>
          '<div class="key"><i class="swatch" style="background:' +
          c +
          '"></i>' +
          esc(k + " · " + n) +
          "</div>",
      )
      .join("") +
    "<p>Rysunki MPZP mają odrębne legendy.</p>" +
    rasters
      .filter((r, i, a) => a.findIndex((x) => x.legend === r.legend) === i)
      .map((r) => "<small>" + src(r.legend, r.planId) + "</small>")
      .join(" · ");
  for (let r of evidence.risks || []) {
    let b = document.createElement("button");
    b.className = "riskCard";
    b.innerHTML =
      '<small class="status">' +
      esc(r.zone + " · " + r.status) +
      "</small><br>" +
      esc(r.title);
    b.onclick = () => {
      riskCard(r);
      $("side").classList.remove("open");
    };
    $("risks").append(b);
  }
  $("risks").insertAdjacentHTML(
    "beforeend",
    "<h3>Konsultacje</h3><p>" +
      esc(evidence.consultation.meeting) +
      "</p><p>Termin uwag: " +
      esc(evidence.consultation.deadline) +
      "</p>" +
      sourceList(evidence.consultation.sources),
  );
  $("hint").textContent = hints.select;
}
async function boot() {
  const get = async (n) => {
    let r = await fetch("data/" + n + ".json");
    if (!r.ok) throw Error("Brak pliku " + n);
    return r.json();
  };
  let [zf, pf, rs, ev, c, par] = await Promise.all(
    ["zones", "plans", "rasters", "evidence", "context", "parcels"].map(get),
  );
  zones = zf.features;
  plans = pf.features;
  rasters = rs;
  evidence = ev;
  context = c;
  parcels = par.features;
  state.layers.parcels = false;
  const numbers = new Map();
  for (let f of parcels)
    numbers.set(
      f.properties.number,
      (numbers.get(f.properties.number) || 0) + 1,
    );
  for (let f of parcels) {
    f.b = G.bbox(f);
    let p = f.properties;
    parcelSearch.push({
      name:
        "Działka " +
        p.id +
        (numbers.get(p.number) > 1 ? " (" + p.fid + ")" : ""),
      x: p.xy[0],
      y: p.xy[1],
      parcel: true,
    });
  }
  for (let f of [...zones, ...plans]) f.b = G.bbox(f);
  for (let f of zones) {
    bySymbol.set(f.properties.symbol, f);
    f.anchor = anchor(f);
  }
  for (let f of plans) byPlan.set(f.properties.id, f);
  evidence.points = evidence.north.map((n) => ({
    ...n,
    x: n.xy[0],
    y: n.xy[1],
  }));
  resize();
  state.layers.findings = false;
  state.layers.issues = false;
  let q = new URLSearchParams(location.hash.slice(1));
  focus(bySymbol.get("40SP").b, 1.65);
  if (
    q.has("x") &&
    q.has("y") &&
    q.has("s") &&
    [+q.get("x"), +q.get("y"), +q.get("s")].every(Number.isFinite)
  ) {
    state.x = clamp(+q.get("x"), 6300000, 6700000);
    state.y = clamp(+q.get("y"), 5350000, 6100000);
    state.mpp = clamp(+q.get("s"), 0.1, 150);
    state.mode = Object.hasOwn(modes, q.get("m")) ? q.get("m") : "swipe";
    state.cut = clamp(Number(q.get("c")) || 0.5, 0.02, 0.98);
    state.selected = bySymbol.has(q.get("z")) ? q.get("z") : null;
    if (q.has("l"))
      for (let k of new Set([
        ...Object.keys(state.layers),
        ...context.overlays.map((o) => o.id),
      ]))
        state.layers[k] = q.get("l").split(",").includes(k);
    try {
      for (let [k, v] of Object.entries(JSON.parse(q.get("a") || "{}")))
        if (/^[a-z]+$/.test(k) && Number.isFinite(v))
          state.alpha[k] = clamp(v, 0, 1);
    } catch {}
  }
  controls();
  ready = true;
  mode(state.mode);
  $("welcome").showModal();
  $("welcome").oncancel = e => e.preventDefault();
  $("understood").onclick = () => {
  $("welcome").close();
  let r = evidence.risks.find((r) => r.id === q.get("r"));
  if (r) {
    let pos = [state.x, state.y, state.mpp];
    riskCard(r);
    [state.x, state.y, state.mpp] = pos;
  } else if (q.has("z") && state.selected) card(bySymbol.get(state.selected));
  };
  frame();
}
boot().catch((e) => {
  $("mapStatus").textContent = "Nie udało się załadować danych: " + e.message;
  console.error(e);
});
