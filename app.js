(function () {
  "use strict";
  var C = window.TRIP_CONFIG;
  var RATE = C.EUR_TO_JPY;
  var CATS = {
    logement:   { label: "Logement",        c: "var(--c-logement)" },
    activite:   { label: "Activité",        c: "var(--c-activite)" },
    interet:    { label: "Lieu d'intérêt",  c: "var(--c-interet)" },
    restaurant: { label: "Restaurant",      c: "var(--c-restaurant)" },
    transport:  { label: "Transport",       c: "var(--c-transport)" }
  };
  var ORDER = ["logement", "activite", "interet", "restaurant", "transport"];
  var STATUS_LABEL = { ok: "Confirmé", idea: "Idée", todo: "À trouver" };
  var CITY_VIEWS = [
    ["Tout", null],
    ["Tokyo", [[35.60, 139.62], [35.80, 139.88]]],
    ["Mont Fuji", [[35.20, 138.55], [35.55, 138.95]]],
    ["Kyoto", [[34.94, 135.69], [35.07, 135.83]]],
    ["Osaka", [[34.60, 135.40], [34.78, 135.60]]]
  ];
  var LS_KEY = "jp27-key", LS_BLOB = "jp27-blob";
  var TRIP = { start: "", end: "", flights: [], infos: [] }, cryptoKey = null;

  var $ = function (id) { return document.getElementById(id); };
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function norm(s) { return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim(); }
  function num(s) {
    if (s == null) return null;
    var t = String(s).replace(/[\s  ¥€]/g, "").replace(",", ".");
    if (t === "") return null;
    var n = parseFloat(t); return isFinite(n) ? n : null;
  }
  function fmtYen(n) { return "¥" + Math.round(n).toLocaleString("fr-FR").replace(/[  ]/g, " "); }
  function fmtEur(n) { return n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/[  ]/g, " ") + " €"; }
  function isoDay(s) { var m = String(s || "").match(/(\d{4})-(\d{2})-(\d{2})/); if (m) return m[0]; var f = String(s || "").match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); return f ? f[3] + "-" + ("0" + f[2]).slice(-2) + "-" + ("0" + f[1]).slice(-2) : ""; }
  function dateObj(iso) { var p = iso.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(iso, n) { var d = dateObj(iso); d.setDate(d.getDate() + n); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function nights(a, b) { return Math.round((dateObj(b) - dateObj(a)) / 864e5); }
  function shortDate(iso) { return dateObj(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }); }
  function tokyoToday() { try { return new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" }); } catch (e) { return ""; } }

  // ---------- Données ----------
  function parseCSV(text) {
    var rows = [], row = [], f = "", q = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
        else f += ch;
      } else if (ch === '"') q = true;
      else if (ch === ",") { row.push(f); f = ""; }
      else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(f); rows.push(row); row = []; f = ""; }
      else f += ch;
    }
    if (f !== "" || row.length) { row.push(f); rows.push(row); }
    return rows;
  }
  function catKey(s) {
    var n = norm(s);
    if (n.indexOf("logement") === 0 || n.indexOf("hotel") === 0) return "logement";
    if (n.indexOf("activ") === 0) return "activite";
    if (n.indexOf("resto") === 0 || n.indexOf("restaurant") === 0) return "restaurant";
    if (n.indexOf("transport") === 0) return "transport";
    return "interet";
  }
  function statusKey(s) {
    var n = norm(s);
    if (n.indexOf("idee") === 0) return "idea";
    if (n.indexOf("a trouver") === 0 || n.indexOf("trouver") >= 0) return "todo";
    return "ok";
  }
  function toPlaces(text) {
    var rows = (Array.isArray(text) ? text : parseCSV(text)).filter(function (r) { return r.some(function (c) { return String(c == null ? "" : c).trim() !== ""; }); });
    if (!rows.length) return [];
    var head = rows[0].map(function (h) { return norm(h).replace(/\s+/g, "_"); });
    return rows.slice(1).map(function (r, i) {
      var o = {}; head.forEach(function (h, j) { o[h] = String(r[j] == null ? "" : r[j]).trim(); });
      var m = (o.coordonnees || "").match(/(-?\d+(?:[.,]\d+)?)\s*[,;\s]\s*(-?\d+(?:[.,]\d+)?)/);
      var lat = null, lng = null;
      if (m) {
        // "35.71, 139.79" ou "35,71; 139,79"
        lat = num(m[1]); lng = num(m[2]);
      }
      return {
        id: "p" + i,
        name: o.nom || "Sans nom",
        cat: catKey(o.categorie),
        status: statusKey(o.statut),
        city: o.ville, from: isoDay(o.debut), to: isoDay(o.fin), hours: o.horaires,
        yen: num(o.prix_yen), eur: num(o.prix_eur), paid: (o.paye_en || "").toUpperCase(),
        lat: lat, lng: lng, jp: o.adresse_jp, access: o.acces, q: o.recherche_maps, note: o.note
      };
    }).filter(function (p) { return p.name !== "Sans nom" || p.lat != null; });
  }
  function money(p) {
    var y = p.yen, e = p.eur;
    if (y == null && e == null) return null;
    var eurFirst = p.paid === "EUR" || (p.paid !== "JPY" && y == null);
    if (y == null) y = e * RATE;
    if (e == null) e = y / RATE;
    return { yen: y, eur: e, text: eurFirst ? fmtEur(e) + " ≈ " + fmtYen(y) : fmtYen(y) + " ≈ " + fmtEur(e) };
  }
  function mapsQuery(p) { return encodeURIComponent(p.q || (p.lat != null ? p.lat + "," + p.lng : p.name)); }
  function goUrl(p) { return "https://www.google.com/maps/dir/?api=1&destination=" + (p.lat != null ? p.lat + "," + p.lng : mapsQuery(p)) + "&travelmode=transit"; }
  function viewUrl(p) { return "https://www.google.com/maps/search/?api=1&query=" + mapsQuery(p); }

  var places = [], active = new Set(ORDER), showIdeas = false, selected = null;

  // ---------- Données chiffrées ----------
  function b64d(t) { return Uint8Array.from(atob(t), function (c) { return c.charCodeAt(0); }); }
  function b64e(buf) { var u = new Uint8Array(buf), s = ""; for (var i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s); }
  function fetchBlob() {
    return fetch("data.enc.json?t=" + Date.now(), { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("http"); return r.text();
    }).then(function (t) { var b = JSON.parse(t); lsSet(LS_BLOB, t); return { blob: b, online: true }; })
      .catch(function () { var t = lsGet(LS_BLOB); if (!t) throw new Error("offline"); return { blob: JSON.parse(t), online: false }; });
  }
  function deriveKey(pw, blob) {
    return crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveKey"]).then(function (base) {
      return crypto.subtle.deriveKey({ name: "PBKDF2", salt: b64d(blob.salt), iterations: blob.iter, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, true, ["decrypt"]);
    });
  }
  function decrypt(key, blob) {
    return crypto.subtle.decrypt({ name: "AES-GCM", iv: b64d(blob.iv) }, key, b64d(blob.ct)).then(function (buf) { return JSON.parse(new TextDecoder().decode(buf)); });
  }
  function applyData(p, online) {
    places = toPlaces(p.rows); TRIP = p.trip;
    var when = new Date(p.updated).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    setSync(online ? "Données mises à jour le " + when + "." : "Hors ligne : données du " + when + ".");
  }
  function loadData() {
    return fetchBlob().then(function (r) { return decrypt(cryptoKey, r.blob).then(function (p) { applyData(p, r.online); }); });
  }
  function unlock(pw) {
    return fetchBlob().then(function (r) {
      return deriveKey(pw, r.blob).then(function (k) {
        return decrypt(k, r.blob).then(function (p) {
          cryptoKey = k; applyData(p, r.online);
          return crypto.subtle.exportKey("raw", k).then(function (raw) { lsSet(LS_KEY, b64e(raw)); });
        });
      });
    });
  }
  function setSync(t) { $("sync").textContent = t; }
  function visible(p) {
    if (!active.has(p.cat)) return false;
    if (p.status === "idea" && !showIdeas) return false;
    return true;
  }

  // ---------- Moteurs de carte ----------
  function loadScript(src) { return new Promise(function (res, rej) { var s = document.createElement("script"); s.src = src; s.async = true; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }
  function loadCss(href) { var l = document.createElement("link"); l.rel = "stylesheet"; l.href = href; document.head.appendChild(l); }
  function pinNode(p) {
    var w = el("div", "pinwrap"); w.style.padding = "0 0 6px";
    var d = el("div", "pin" + (p.status === "idea" ? " idea" : p.status === "todo" ? " todo" : ""));
    d.style.setProperty("--c", (CATS[p.cat] || CATS.interet).c);
    w.appendChild(d); return w;
  }

  function googleEngine(node) {
    return new Promise(function (res, rej) {
      window.__gmReady = function () { res(); };
      window.gm_authFailure = function () { rej(new Error("auth")); };
      loadScript("https://maps.googleapis.com/maps/api/js?key=" + encodeURIComponent(C.GOOGLE_MAPS_KEY) +
        "&v=weekly&libraries=marker&language=en&region=JP&loading=async&callback=__gmReady").catch(rej);
    }).then(function () {
      var g = google.maps;
      var map = new g.Map(node, { center: { lat: 35.3, lng: 138.2 }, zoom: 7, mapId: "DEMO_MAP_ID",
        gestureHandling: "greedy", mapTypeControl: false, streetViewControl: false, fullscreenControl: false, clickableIcons: true });
      var markers = [], me = null;
      map.addListener("click", function () { closeSheet(); });
      return {
        name: "google",
        clear: function () { markers.forEach(function (m) { m.map = null; }); markers = []; },
        add: function (p, onClick) {
          var n = pinNode(p);
          var m = new g.marker.AdvancedMarkerElement({ map: map, position: { lat: p.lat, lng: p.lng }, content: n, title: p.name });
          m.addListener("click", onClick); markers.push(m); return n;
        },
        fit: function (b) { map.fitBounds(new g.LatLngBounds({ lat: b[0][0], lng: b[0][1] }, { lat: b[1][0], lng: b[1][1] }), 50); },
        focus: function (lat, lng, z) { map.panTo({ lat: lat, lng: lng }); if (z && map.getZoom() < z) map.setZoom(z); },
        me: function (lat, lng) {
          if (!me) { me = new g.marker.AdvancedMarkerElement({ map: map, position: { lat: lat, lng: lng }, content: el("div", "me-dot"), title: "Ma position", zIndex: 999 }); }
          else me.position = { lat: lat, lng: lng };
        },
        resize: function () {}
      };
    });
  }

  function leafletEngine(node) {
    loadCss("https://unpkg.com/leaflet@1.9.4/dist/leaflet.css");
    return loadScript("https://unpkg.com/leaflet@1.9.4/dist/leaflet.js").then(function () {
      var map = L.map(node, { zoomControl: false, center: [35.3, 138.2], zoom: 7 });
      if (window.innerWidth >= 900) L.control.zoom({ position: "bottomleft" }).addTo(map);
      // Fond Esri : noms de lieux en anglais au Japon (OpenStreetMap les affiche en japonais).
      L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, attribution: "Tiles © Esri" }).addTo(map);
      var layer = L.layerGroup().addTo(map), me = null;
      map.on("click", function () { closeSheet(); });
      return {
        name: "leaflet",
        clear: function () { layer.clearLayers(); },
        add: function (p, onClick) {
          var n = pinNode(p);
          var m = L.marker([p.lat, p.lng], { title: p.name, icon: L.divIcon({ className: "", html: n, iconSize: [28, 34], iconAnchor: [14, 34] }) });
          m.on("click", function (e) { L.DomEvent.stopPropagation(e); onClick(); });
          m.addTo(layer); return n;
        },
        fit: function (b) { map.fitBounds(b, { padding: [40, 40] }); },
        focus: function (lat, lng, z) { map.setView([lat, lng], Math.max(map.getZoom(), z || 0)); },
        me: function (lat, lng) {
          var ic = L.divIcon({ className: "", html: '<div class="me-dot"></div>', iconSize: [16, 16], iconAnchor: [8, 8] });
          if (!me) me = L.marker([lat, lng], { icon: ic, interactive: false, zIndexOffset: 1000 }).addTo(map); else me.setLatLng([lat, lng]);
        },
        resize: function () { map.invalidateSize(); }
      };
    });
  }

  var engine = null, pinEls = {};
  function startMap() {
    var node = $("map");
    var switched = false;
    function toLeaflet() {
      if (switched) return; switched = true;
      var fresh = node.cloneNode(false); node.parentNode.replaceChild(fresh, node); node = fresh;
      leafletEngine(node).then(function (e) { engine = e; drawPins(true); });
    }
    if (!C.GOOGLE_MAPS_KEY) { toLeaflet(); return; }
    googleEngine(node).then(function (e) {
      engine = e; drawPins(true);
      // Si Google refuse la clé après coup, on bascule sur OpenStreetMap.
      window.gm_authFailure = toLeaflet;
      [4000, 10000].forEach(function (ms) { setTimeout(function () { if (node.querySelector(".gm-err-container")) toLeaflet(); }, ms); });
    }).catch(toLeaflet);
  }

  function drawPins(fit) {
    if (!engine) return;
    engine.clear(); pinEls = {};
    var vis = places.filter(function (p) { return visible(p) && p.lat != null; });
    vis.forEach(function (p) { pinEls[p.id] = engine.add(p, function () { select(p.id, false); }); });
    if (selected && pinEls[selected]) pinEls[selected].firstChild.classList.add("sel");
    if (fit) fitAll();
  }
  function fitAll() {
    var vis = places.filter(function (p) { return visible(p) && p.lat != null && p.cat !== "transport"; });
    if (!vis.length) vis = places.filter(function (p) { return p.lat != null; });
    if (!vis.length) return;
    var a = [90, 180], b = [-90, -180];
    vis.forEach(function (p) { a[0] = Math.min(a[0], p.lat); a[1] = Math.min(a[1], p.lng); b[0] = Math.max(b[0], p.lat); b[1] = Math.max(b[1], p.lng); });
    if (b[0] - a[0] < 0.02) { a[0] -= 0.02; b[0] += 0.02; a[1] -= 0.02; b[1] += 0.02; }
    engine.fit([a, b]);
  }

  // ---------- Interface carte ----------
  function chipsInto(host, withIdeas) {
    host.textContent = "";
    ORDER.forEach(function (k) {
      var n = places.filter(function (p) { return p.cat === k && (p.status !== "idea" || showIdeas); }).length;
      if (!n && k === "restaurant") return;
      var b = el("button", "chip"); b.type = "button"; b.style.setProperty("--c", CATS[k].c);
      b.setAttribute("aria-pressed", active.has(k) ? "true" : "false");
      b.appendChild(el("i")); b.appendChild(document.createTextNode(CATS[k].label + " ")); b.appendChild(el("span", null, String(n)));
      b.addEventListener("click", function () { if (active.has(k)) active.delete(k); else active.add(k); refresh(); });
      host.appendChild(b);
    });
    if (withIdeas) {
      var nIdea = places.filter(function (p) { return p.status === "idea"; }).length;
      var t = el("button", "chip"); t.type = "button"; t.style.setProperty("--c", "var(--muted)");
      t.setAttribute("aria-pressed", showIdeas ? "true" : "false");
      t.appendChild(el("i")); t.appendChild(document.createTextNode("Idées ")); t.appendChild(el("span", null, String(nIdea)));
      t.addEventListener("click", function () { showIdeas = !showIdeas; $("show-ideas").checked = showIdeas; refresh(); });
      host.appendChild(t);
    }
  }
  function sortPlaces(list) {
    return list.slice().sort(function (a, b) {
      var c = ORDER.indexOf(a.cat) - ORDER.indexOf(b.cat); if (c) return c;
      return (a.from || "9999").localeCompare(b.from || "9999");
    });
  }
  function renderList() {
    var ul = $("places"); ul.textContent = "";
    var vis = sortPlaces(places.filter(visible));
    if (!vis.length) { var li = el("li"); li.appendChild(el("p", "sync", places.length ? "Aucun lieu dans ces catégories." : "Aucun lieu pour l'instant.")); ul.appendChild(li); return; }
    vis.forEach(function (p) {
      var li = el("li"), b = el("button"); b.type = "button";
      var d = el("span", "dot" + (p.status === "idea" ? " idea" : p.status === "todo" ? " todo" : "")); d.style.setProperty("--c", CATS[p.cat].c);
      var box = el("span"); box.appendChild(el("b", null, p.name));
      var meta = [p.city, p.from ? (p.to && p.to !== p.from ? shortDate(p.from) + " → " + shortDate(p.to) : shortDate(p.from)) : ""].filter(Boolean).join(" · ");
      if (meta) box.appendChild(el("small", null, meta));
      if (p.lat == null) box.appendChild(el("small", null, "Pas de coordonnées dans le Sheet"));
      b.appendChild(d); b.appendChild(box);
      b.addEventListener("click", function () { select(p.id, true); });
      li.appendChild(b); ul.appendChild(li);
    });
  }
  function refresh() {
    chipsInto($("chips"), false); chipsInto($("mobile-bar"), true);
    renderList(); drawPins(false);
    if (selected) { var s = places.find(function (p) { return p.id === selected; }); if (!s || !visible(s)) closeSheet(); }
  }

  function select(id, pan) {
    var p = places.find(function (x) { return x.id === id; }); if (!p) return;
    if (location.hash !== "#carte" && location.hash !== "") location.hash = "#carte";
    Object.keys(pinEls).forEach(function (k) { pinEls[k].firstChild.classList.toggle("sel", k === id); });
    selected = id;
    var body = $("sheet-body"); body.textContent = "";
    var cat = CATS[p.cat];
    body.appendChild(el("h3", null, p.name));
    var meta = el("p", "meta");
    var tag = el("span", "tag", cat.label); tag.style.setProperty("--c", cat.c); meta.appendChild(tag);
    if (p.status !== "ok") { var st = el("span", "tag", STATUS_LABEL[p.status]); st.style.setProperty("--c", "var(--muted)"); meta.appendChild(st); }
    meta.appendChild(document.createTextNode([p.city].filter(Boolean).join("")));
    body.appendChild(meta);
    var m = money(p); if (m) body.appendChild(el("p", "price", m.text));
    var dl = el("dl", "kv");
    function row(k, v, cls) { if (!v) return; var d = el("div"); d.appendChild(el("dt", null, k)); var dd = el("dd", cls, v); d.appendChild(dd); dl.appendChild(d); }
    if (p.from) {
      var when = p.to && p.to !== p.from ? shortDate(p.from) + " → " + shortDate(p.to) + (p.cat === "logement" ? " · " + nights(p.from, p.to) + " nuit" + (nights(p.from, p.to) > 1 ? "s" : "") : "") : shortDate(p.from);
      row("Quand", when);
    }
    row("Horaires", p.hours); row("Adresse", p.jp, "jp"); row("Accès", p.access); row("Note", p.note);
    if (dl.children.length) body.appendChild(dl);
    var act = el("div", "actions");
    var go = el("a", "btn btn-go", "Y aller"); go.href = goUrl(p); go.target = "_blank"; go.rel = "noopener"; act.appendChild(go);
    var see = el("a", "btn", "Voir dans Google Maps"); see.href = viewUrl(p); see.target = "_blank"; see.rel = "noopener"; act.appendChild(see);
    if (p.jp) { var tx = el("button", "btn", "Montrer au taxi"); tx.type = "button"; tx.addEventListener("click", function () { showTaxi(p); }); act.appendChild(tx); }
    body.appendChild(act);
    $("sheet").hidden = false;
    if (pan && engine && p.lat != null) {
      if (!visible(p)) { active.add(p.cat); if (p.status === "idea") showIdeas = true; refresh(); }
      engine.focus(p.lat, p.lng, 14);
    }
  }
  function closeSheet() { $("sheet").hidden = true; selected = null; Object.keys(pinEls).forEach(function (k) { pinEls[k].firstChild.classList.remove("sel"); }); }

  function showTaxi(p) { $("taxi-big-addr").textContent = p.jp; $("taxi-big-name").textContent = p.name; $("taxi-big").hidden = false; }

  // ---------- Planning ----------
  function renderPlanning() {
    var host = $("days"); host.textContent = "";
    var today = tokyoToday(), todayEl = null;
    var stays = places.filter(function (p) { return p.cat === "logement" && p.status !== "idea" && p.from && p.to; });
    for (var d = TRIP.start; d <= TRIP.end; d = addDays(d, 1)) {
      var li = el("li", "day" + (d === today ? " today" : ""));
      var dd = el("div", "day-date"), dObj = dateObj(d);
      dd.appendChild(el("b", null, String(dObj.getDate())));
      dd.appendChild(el("span", null, dObj.toLocaleDateString("fr-FR", { weekday: "long" })));
      var body = el("div", "day-body");
      var stay = stays.find(function (s) { return s.from <= d && d < s.to; });
      var night = el("div", "night");
      if (stay) {
        night.appendChild(document.createTextNode("Nuit : " + (stay.status === "todo" ? "hôtel à trouver" : stay.name) + " "));
        night.appendChild(el("small", null, stay.city || ""));
      } else night.textContent = d === TRIP.start ? "Nuit : en vol" : d === TRIP.end ? "Retour en Belgique" : "Nuit : logement à trouver";
      body.appendChild(night);
      var evs = [];
      (TRIP.flights || []).forEach(function (f) { if (f.date === d) evs.push({ c: CATS.transport.c, t: f.label, s: f.detail }); });
      places.forEach(function (p) {
        if (p.status === "idea" || !p.from) return;
        if (p.cat === "logement") {
          if (p.status === "todo") return;
          if (p.from === d) evs.push({ c: CATS.logement.c, t: "Arrivée · " + p.name, s: p.hours, p: p });
          if (p.to === d) evs.push({ c: CATS.logement.c, t: "Départ · " + p.name, s: p.hours, p: p });
          return;
        }
        var end = p.to || p.from;
        var on = p.cat === "transport" ? (p.from === d || end === d) : (p.from <= d && d <= end);
        if (on) evs.push({ c: CATS[p.cat].c, t: p.name, s: [p.hours, p.city].filter(Boolean).join(" · "), p: p,
          o: p.cat === "transport" ? (p.from === d ? -1 : 1) : 0 });
      });
      evs.sort(function (a, b) { return (a.o || 0) - (b.o || 0); });
      evs.forEach(function (e) {
        var r = el("div", "ev"); var i = el("i"); i.style.setProperty("--c", e.c); r.appendChild(i);
        var box = el("div");
        if (e.p && e.p.lat != null) { var b = el("button", null, e.t); b.type = "button"; (function (pp) { b.addEventListener("click", function () { location.hash = "#carte"; setTimeout(function () { select(pp.id, true); }, 60); }); })(e.p); box.appendChild(b); }
        else box.appendChild(el("span", null, e.t));
        if (e.s) box.appendChild(el("small", null, e.s));
        r.appendChild(box); body.appendChild(r);
      });
      li.appendChild(dd); li.appendChild(body); host.appendChild(li);
      if (d === today) todayEl = li;
    }
    return todayEl;
  }

  // ---------- Réservations ----------
  function renderResa() {
    var host = $("resa"); host.textContent = "";
    var list = sortPlaces(places.filter(function (p) { return p.status !== "idea" && (p.cat === "logement" || p.cat === "transport" || money(p)); }));
    var sum = { all: [0, 0], log: [0, 0], tr: [0, 0], act: [0, 0] }, booked = 0;
    list.forEach(function (p) {
      var m = money(p), cat = CATS[p.cat];
      if (m && p.status === "ok") {
        var k = p.cat === "logement" ? "log" : p.cat === "transport" ? "tr" : "act";
        sum[k][0] += m.yen; sum[k][1] += m.eur; sum.all[0] += m.yen; sum.all[1] += m.eur;
      }
      if (p.cat === "logement" && p.status === "ok" && p.from && p.to) booked += nights(p.from, p.to);
      var c = el("article", "card" + (p.status === "todo" ? " todo" : "")); c.style.setProperty("--c", cat.c);
      var tg = el("p"); var t = el("span", "tag", cat.label); t.style.setProperty("--c", cat.c); tg.appendChild(t);
      if (p.status === "todo") { var t2 = el("span", "tag", "À trouver"); t2.style.setProperty("--c", "var(--muted)"); tg.appendChild(t2); }
      c.appendChild(tg); c.appendChild(el("h3", null, p.name));
      var when = p.from ? (p.to && p.to !== p.from ? shortDate(p.from) + " → " + shortDate(p.to) + (p.cat === "logement" ? " · " + nights(p.from, p.to) + " nuits" : "") : shortDate(p.from)) : "";
      var meta = [p.city, when].filter(Boolean).join(" · "); if (meta) c.appendChild(el("p", "muted", meta));
      if (m) c.appendChild(el("p", "price", m.text));
      if (p.hours) c.appendChild(el("p", null, p.hours));
      if (p.note) c.appendChild(el("p", "muted", p.note));
      if (p.lat != null) { var b = el("button", "btn", "Voir sur la carte"); b.type = "button"; b.style.justifySelf = "start"; b.addEventListener("click", function () { location.hash = "#carte"; setTimeout(function () { select(p.id, true); }, 60); }); c.appendChild(b); }
      host.appendChild(c);
    });
    var tot = $("totals"); tot.textContent = "";
    function box(label, v, dark, extra) {
      var d = el("div", "total" + (dark ? " dark" : "")); d.appendChild(el("p", null, label));
      d.appendChild(el("b", null, fmtEur(v[1]))); d.appendChild(el("small", null, "≈ " + fmtYen(v[0]) + (extra || ""))); tot.appendChild(d);
    }
    var total = nights(addDays(TRIP.start, 1), TRIP.end);
    box("Total réservé · 2 personnes", sum.all, true, " · " + fmtEur(sum.all[1] / 2) + " par personne");
    box("Logements · " + booked + " nuits sur " + total, sum.log);
    box("Vols et transports", sum.tr);
    if (sum.act[1] > 0) box("Activités", sum.act);
  }

  // ---------- Infos ----------
  function renderInfos() {
    $("rate").textContent = "1 € ≈ " + fmtYen(RATE) + " · ¥1 000 ≈ " + fmtEur(1000 / RATE) + " (taux du 14 décembre 2026).";
    var ul = $("taxi"); ul.textContent = "";
    sortPlaces(places.filter(function (p) { return p.jp && p.status !== "idea"; })).forEach(function (p) {
      var li = el("li"), b = el("button"); b.type = "button";
      b.appendChild(el("b", null, p.name)); b.appendChild(el("span", "jp", p.jp));
      b.addEventListener("click", function () { showTaxi(p); }); li.appendChild(b); ul.appendChild(li);
    });
    if (TRIP.sheetUrl) $("sheet-link").href = TRIP.sheetUrl;
    var it = $("infos-trip"); Array.from(it.querySelectorAll(".dyn")).forEach(function (n) { n.remove(); });
    (TRIP.infos || []).forEach(function (t) { it.appendChild(el("li", "dyn", t)); });
  }
  function renderCountdown() {
    var top = $("count"), big = $("countdown"); if (!TRIP.arrival) return;
    var now = new Date(), arr = new Date(TRIP.arrival), back = new Date(TRIP.returnFlight || TRIP.end);
    big.textContent = "";
    if (now < arr) {
      var ms = arr - now, d = Math.floor(ms / 864e5), h = Math.floor((ms % 864e5) / 36e5);
      top.textContent = "J-" + Math.ceil(ms / 864e5);
      big.appendChild(el("p", "cd-kicker", "Arrivée à Tokyo dans"));
      var n = el("p", "cd-num"); n.appendChild(el("b", null, String(d))); n.appendChild(document.createTextNode(d > 1 ? " jours" : " jour"));
      n.appendChild(el("span", null, " et " + h + " h")); big.appendChild(n);
      big.appendChild(el("p", "cd-sub", "Atterrissage à Narita le " + arr.toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: "Asia/Tokyo" }) + " à " + arr.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tokyo" }) + ", heure de Tokyo."));
    } else if (now < back) {
      var total = nights(TRIP.start, TRIP.end) + 1, idx = nights(TRIP.start, tokyoToday() || TRIP.start) + 1;
      idx = Math.min(Math.max(idx, 1), total);
      top.textContent = "Jour " + idx + "/" + total;
      big.appendChild(el("p", "cd-kicker", "Vous y êtes"));
      var n2 = el("p", "cd-num"); n2.appendChild(el("b", null, "Jour " + idx)); n2.appendChild(el("span", null, " sur " + total)); big.appendChild(n2);
    } else {
      top.textContent = "おかえり";
      big.appendChild(el("p", "cd-kicker", "Voyage terminé"));
      big.appendChild(el("p", "cd-num", "Bon retour ! おかえり"));
    }
    top.hidden = false;
  }
  function tickClock() {
    renderCountdown();
    var o = { hour: "2-digit", minute: "2-digit" };
    try {
      $("clock").textContent = "Maintenant : " + new Date().toLocaleTimeString("fr-FR", Object.assign({ timeZone: "Asia/Tokyo" }, o)) + " à Tokyo · " +
        new Date().toLocaleTimeString("fr-FR", Object.assign({ timeZone: "Europe/Brussels" }, o)) + " en Belgique";
    } catch (e) {}
  }

  // ---------- Navigation ----------
  var TABS = ["carte", "planning", "reservations", "infos"];
  function route() {
    var h = (location.hash || "#carte").slice(1); if (TABS.indexOf(h) < 0) h = "carte";
    TABS.forEach(function (t) { $("view-" + t).hidden = t !== h; });
    document.querySelectorAll(".tabs a").forEach(function (a) { if (a.dataset.tab === h) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
    if (h === "carte" && engine) setTimeout(engine.resize, 30);
  }

  // ---------- Démarrage ----------
  function boot() {
    $("gate").hidden = true; $("app").hidden = false;
    window.addEventListener("hashchange", route); route();
    var hv = $("cities");
    CITY_VIEWS.forEach(function (v) {
      var b = el("button", null, v[0]); b.type = "button";
      b.addEventListener("click", function () { if (!engine) return; if (v[1]) engine.fit(v[1]); else fitAll(); });
      hv.appendChild(b);
    });
    $("show-ideas").addEventListener("change", function (e) { showIdeas = e.target.checked; refresh(); });
    $("sheet-close").addEventListener("click", closeSheet);
    $("taxi-close").addEventListener("click", function () { $("taxi-big").hidden = true; });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") { $("taxi-big").hidden = true; closeSheet(); } });
    var cy = $("conv-yen"), co = $("conv-out");
    cy.addEventListener("input", function () { var v = num(cy.value); co.textContent = fmtEur(v ? v / RATE : 0); });
    var watching = false;
    $("locate").addEventListener("click", function () {
      var btn = this;
      if (!navigator.geolocation) { btn.textContent = "Position indisponible"; return; }
      if (watching) return; watching = true; btn.textContent = "◎ Recherche…";
      var first = true;
      navigator.geolocation.watchPosition(function (pos) {
        btn.textContent = "◎ Ma position";
        if (!engine) return;
        engine.me(pos.coords.latitude, pos.coords.longitude);
        if (first) { engine.focus(pos.coords.latitude, pos.coords.longitude, 15); first = false; }
      }, function () { watching = false; btn.textContent = "Position refusée"; }, { enableHighAccuracy: true, maximumAge: 15000 });
    });
    tickClock(); setInterval(tickClock, 30000);

    refresh(); var t = renderPlanning(); renderResa(); renderInfos(); renderCountdown();
    if (t && location.hash === "#planning") t.scrollIntoView({ block: "center" });
    startMap();
    // Recharge les lieux quand on revient sur l'onglet du navigateur.
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState !== "visible") return;
      loadData().then(function () { refresh(); renderPlanning(); renderResa(); renderInfos(); renderCountdown(); }).catch(function () {});
    });
  }

  function showGate(msg) {
    $("gate").hidden = false; $("app").hidden = true;
    if (msg) { $("gate-err").textContent = msg; $("gate-err").hidden = false; }
    $("gate-pw").focus();
  }
  var booted = false;
  function start() { if (booted) return; booted = true; boot(); }
  $("gate-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var btn = $("gate-btn"); btn.disabled = true; btn.textContent = "Ouverture…"; $("gate-err").hidden = true;
    unlock($("gate-pw").value.trim()).then(start, function (err) {
      btn.disabled = false; btn.textContent = "Entrer";
      showGate(err && err.message === "offline" ? "Pas de connexion. Ouvre le site une première fois avec internet." : "Mot de passe incorrect. Réessaie.");
      $("gate-pw").select();
    });
  });
  var saved = lsGet(LS_KEY);
  if (saved && window.crypto && crypto.subtle) {
    $("gate").hidden = true;
    crypto.subtle.importKey("raw", b64d(saved), "AES-GCM", true, ["decrypt"])
      .then(function (k) { cryptoKey = k; return loadData(); })
      .then(start, function () { showGate(); });
  } else showGate();
})();
