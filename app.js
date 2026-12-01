(function () {
  "use strict";

  var $ = function (selector) { return document.querySelector(selector); };
  var Core = window.CC.Core;
  var storageGet = function (key, fallback) { try { var value = localStorage.getItem(key); return value ? JSON.parse(value) : fallback; } catch (error) { return fallback; } };
  var storageSet = function (key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (ignored) {} };
  var escapeHtml = function (value) { return String(value == null ? "" : value).replace(/[&<>"']/g, function (character) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[character]; }); };
  var formatDate = function (timestamp) { return timestamp ? new Date(timestamp).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).replace(", ", " | ") : "-"; };

  var allCollects = storageGet("cc_all", []);
  var currentId = storageGet("cc_cur", null);
  var viewedId = null;
  var signed = false;
  var audioContext = null;
  var legacySettings = storageGet("cc_set", {});
  var settings = Object.assign({
    address: legacySettings.domicilio || "",
    operator: legacySettings.operario || "",
    client: legacySettings.cliente || "CARRIERFUEGUINASA / MIDEA ARGENTINA",
    carriers: legacySettings.carriers || "Andreani\nOCA\nEnvío Pack"
  }, storageGet("cc_settings_v6", {}));

  function carrierNames() {
    return String(settings.carriers || "Andreani").split("\n").map(function (line) { return line.split("|")[0].trim(); }).filter(Boolean);
  }

  function currentCollect() { return allCollects.find(function (collect) { return collect.id === currentId && collect.estado === "Abierta"; }) || null; }
  function persist() { storageSet("cc_all", allCollects); storageSet("cc_cur", currentId); }
  function saveCollect(collect) {
    collect.upd = Date.now();
    var index = allCollects.findIndex(function (item) { return item.id === collect.id; });
    if (index < 0) allCollects.push(collect); else allCollects[index] = collect;
    persist();
  }

  function toast(message) {
    var element = $("#toast");
    element.textContent = message;
    element.style.display = "block";
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { element.style.display = "none"; }, 2800);
  }

  function beep(ok) {
    try {
      audioContext = audioContext || new (window.AudioContext || window.webkitAudioContext)();
      if (audioContext.state === "suspended") audioContext.resume();
      var oscillator = audioContext.createOscillator();
      var gain = audioContext.createGain();
      oscillator.connect(gain); gain.connect(audioContext.destination);
      oscillator.type = ok ? "sine" : "square";
      oscillator.frequency.value = ok ? 940 : 165;
      gain.gain.setValueAtTime(ok ? 0.18 : 0.12, audioContext.currentTime);
      oscillator.start(); oscillator.stop(audioContext.currentTime + (ok ? 0.13 : 0.46));
    } catch (ignored) {}
    try { if (navigator.vibrate) navigator.vibrate(ok ? [35] : [130, 70, 130]); } catch (ignoredVibration) {}
  }

  function setBanner(message, kind, sound) {
    var banner = $("#banner");
    banner.textContent = message;
    banner.className = "banner " + (kind || "warning");
    if (sound) beep(kind === "success");
  }

  var scanner = new window.CC.Scanner({
    video: $("#cameraVideo"), shell: $("#cameraShell"), badge: $("#cameraBadge"),
    cameraSelect: $("#cameraSelect"), zoomRow: $("#zoomRow"), zoomRange: $("#zoomRange"),
    zoomValue: $("#zoomValue"), torchButton: $("#torchButton"),
    onCode: function (value) { registerCode(value); },
    onStatus: function (message, kind) { setBanner(message, kind, false); }
  });

  async function show(sectionName) {
    if (sectionName !== "active") await scanner.stop();
    ["home", "active", "closing", "detail"].forEach(function (name) { $("#" + name).hidden = name !== sectionName; });
    window.scrollTo(0, 0);
    if (sectionName === "home") renderHome();
    if (sectionName === "active") renderActive();
  }

  async function enterActive() {
    await show("active");
    setBanner("Iniciando cámara trasera… Luego tocá Leer código ahora.", "warning", false);
    try { await scanner.start(); } catch (ignored) {}
  }

  function renderHome() {
    var collect = currentCollect();
    $("#newCard").hidden = !!collect;
    $("#currentCard").hidden = !collect;
    if (collect) $("#currentInfo").innerHTML = "<b>" + escapeHtml(collect.num) + "</b> · " + escapeHtml(collect.transp) + "<br><span class='muted'>" + collect.bultos.length + " bultos · inició " + formatDate(collect.ini) + "</span>";
    $("#newClient").value = $("#newClient").value || settings.client;
    $("#newOperator").value = $("#newOperator").value || settings.operator;
    $("#newCarrier").innerHTML = carrierNames().map(function (name) { return "<option>" + escapeHtml(name) + "</option>"; }).join("");
    $("#settingAddress").value = settings.address;
    $("#settingCarriers").value = carrierNames().join("\n");
    var query = $("#searchHistory").value.trim().toLowerCase();
    var rows = allCollects.filter(function (item) {
      return !query || [item.num, item.transp, item.cliente, formatDate(item.ini), formatDate(item.fin)].join(" ").toLowerCase().includes(query) || item.bultos.some(function (parcel) { return String(parcel.code).toLowerCase().includes(query); });
    }).sort(function (a, b) { return (b.ini || 0) - (a.ini || 0); }).slice(0, 80);
    $("#history").innerHTML = rows.length ? rows.map(function (item) {
      return "<div class='item' data-history-id='" + escapeHtml(item.id) + "' role='button' tabindex='0'><div class='item-main'><b>" + escapeHtml(item.num) + " · " + escapeHtml(item.transp) + "</b><span class='muted'>" + formatDate(item.fin || item.ini) + " · " + item.bultos.length + " bultos</span></div><span class='tag'>" + escapeHtml(item.estado) + "</span></div>";
    }).join("") : "<p class='muted'>Sin colectas registradas.</p>";
  }

  function renderActive() {
    var collect = currentCollect();
    if (!collect) { show("home"); return; }
    $("#activeHeader").innerHTML = "<b>" + escapeHtml(collect.num) + "</b> · " + escapeHtml(collect.transp) + "<br><span class='muted'>" + escapeHtml(collect.cliente) + "</span>";
    $("#activeCount").textContent = collect.bultos.length;
    $("#activeList").innerHTML = collect.bultos.length ? collect.bultos.slice().reverse().map(function (parcel, index) {
      return "<div class='item'><div class='item-main'><b>" + escapeHtml(parcel.code) + "</b><span class='muted'>#" + (collect.bultos.length - index) + " · " + formatDate(parcel.ts).split(" | ")[1] + "</span></div><button class='secondary' data-remove='" + escapeHtml(parcel.code) + "'>Quitar</button></div>";
    }).join("") : "<p class='muted'>Todavía no hay bultos.</p>";
  }

  function registerCode(raw) {
    var collect = currentCollect();
    if (!collect) return false;
    var result = Core.evaluateCode(raw, collect, allCollects);
    if (!result.ok && result.reason === "empty") return false;
    if (!result.ok && result.reason === "duplicate") {
      var message = result.duplicate.scope === "current" ? "DUPLICADA: ya se escaneó en esta colecta (" + result.code + ")" : "DUPLICADA: ya fue registrada en la colecta " + result.duplicate.collect.num + " (" + result.code + ")";
      setBanner(message, "error", true);
      return false;
    }
    collect.bultos.push({ code: result.code, ts: Date.now() });
    saveCollect(collect);
    setBanner("OK · " + result.code, "success", true);
    renderActive();
    return true;
  }

  function renderDetail(collect) {
    viewedId = collect.id;
    $("#detailHeader").innerHTML = "<b>" + escapeHtml(collect.num) + "</b> <span class='tag'>" + escapeHtml(collect.estado) + "</span><br>" + escapeHtml(collect.transp) + " · " + escapeHtml(collect.cliente) + "<br><span class='muted'>Inicio " + formatDate(collect.ini) + " · Cierre " + formatDate(collect.fin) + "<br>Operario: " + escapeHtml(collect.operario) + (collect.chofer ? " · Chofer: " + escapeHtml(collect.chofer) : "") + (collect.patente ? " · " + escapeHtml(collect.patente) : "") + "</span><br><b>" + collect.bultos.length + " paquetes</b>";
    $("#savePdf").hidden = collect.estado !== "Cerrada";
    $("#detailList").innerHTML = collect.bultos.length ? collect.bultos.map(function (parcel, index) { return "<div class='item'><span>" + (index + 1) + "</span><b>" + escapeHtml(parcel.code) + "</b><span class='muted'>" + formatDate(parcel.ts).split(" | ")[1] + "</span></div>"; }).join("") : "<p class='muted'>Sin bultos.</p>";
    show("detail");
  }

  function makePdf(collect) {
    var pdf = new window.jspdf.jsPDF({ unit: "mm", format: "a4" });
    var y = 18;
    pdf.setFont("helvetica", "bold"); pdf.setFontSize(15); pdf.text("Remito de Colecta / Comprobante de Despacho", 14, y); y += 9;
    pdf.setFontSize(10);
    [["N° de Remito", collect.num], ["Fecha y hora de cierre", formatDate(collect.fin)], ["Transportista", collect.transp], ["Parada / Cliente", collect.cliente], ["Domicilio de retiro", collect.domicilio || "-"], ["Chofer / Patente", (collect.chofer || "-") + " / " + (collect.patente || "-")]].forEach(function (row) { pdf.setFont("helvetica", "bold"); pdf.text(row[0] + ":", 14, y); pdf.setFont("helvetica", "normal"); pdf.text(String(row[1]), 62, y); y += 6; });
    y += 4;
    var header = function () { pdf.setFont("helvetica", "bold"); pdf.text("N°", 14, y); pdf.text("ID de Envío (Tracking)", 30, y); pdf.text("Hora de lectura", 130, y); y += 2; pdf.line(14, y, 196, y); y += 5; pdf.setFont("helvetica", "normal"); };
    header();
    collect.bultos.forEach(function (parcel, index) { if (y > 272) { pdf.addPage(); y = 18; header(); } pdf.text(String(index + 1), 14, y); pdf.text(String(parcel.code).slice(0, 55), 30, y); pdf.text(formatDate(parcel.ts).split(" | ")[1], 130, y); y += 6; });
    if (y > 235) { pdf.addPage(); y = 18; }
    y += 4; pdf.line(14, y, 196, y); y += 8;
    pdf.setFont("helvetica", "bold"); pdf.text("Total de paquetes colectados: " + collect.bultos.length, 14, y); y += 7;
    pdf.setFont("helvetica", "normal"); pdf.text("Usuario responsable: " + collect.operario, 14, y); y += 8;
    pdf.text("Conformidad del chofer" + (collect.aclara ? ": " + collect.aclara : ""), 14, y); y += 3;
    if (collect.firma) { try { pdf.addImage(collect.firma, "PNG", 14, y, 60, 28); } catch (ignored) {} } else pdf.line(14, y + 22, 80, y + 22);
    return pdf;
  }

  function initializeSignature() {
    var canvas = $("#signature");
    var context = canvas.getContext("2d");
    var drawing = false;
    var clear = function () { context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height); signed = false; };
    var point = function (event) { var rect = canvas.getBoundingClientRect(); return [(event.clientX - rect.left) * canvas.width / rect.width, (event.clientY - rect.top) * canvas.height / rect.height]; };
    clear();
    canvas.onpointerdown = function (event) { drawing = true; canvas.setPointerCapture(event.pointerId); context.beginPath(); context.moveTo.apply(context, point(event)); };
    canvas.onpointermove = function (event) { if (!drawing) return; context.lineWidth = 5; context.lineCap = "round"; context.strokeStyle = "#000"; context.lineTo.apply(context, point(event)); context.stroke(); signed = true; };
    canvas.onpointerup = function () { drawing = false; };
    $("#clearSignature").onclick = clear;
  }

  $("#openCollect").onclick = async function () {
    var client = $("#newClient").value.trim();
    var carrier = $("#newCarrier").value;
    var operator = $("#newOperator").value.trim();
    if (!client || !carrier || !operator) { toast("Completá jornada/ruta, transportista y operario."); return; }
    var sequence = allCollects.reduce(function (maximum, collect) { return Math.max(maximum, collect.seq || 0); }, 0) + 1;
    var collect = { id: "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), seq: sequence, num: "0001-" + String(sequence).padStart(8, "0"), estado: "Abierta", cliente: client, transp: carrier, chofer: $("#newDriver").value.trim(), patente: $("#newPlate").value.trim(), operario: operator, domicilio: settings.address, ini: Date.now(), fin: 0, bultos: [], firma: "", aclara: "" };
    settings.operator = operator; settings.client = client; storageSet("cc_settings_v6", settings);
    currentId = collect.id; saveCollect(collect); await enterActive();
  };

  $("#continueCollect").onclick = enterActive;
  $("#backHome").onclick = function () { show("home"); };
  $("#saveSettings").onclick = function () {
    settings.address = $("#settingAddress").value.trim();
    settings.carriers = $("#settingCarriers").value.split("\n").map(function (line) { return line.split("|")[0].trim(); }).filter(Boolean).join("\n") || "Andreani";
    storageSet("cc_settings_v6", settings); renderHome(); toast("Ajustes guardados. Sin validaciones de formato.");
  };
  $("#searchHistory").oninput = renderHome;
  $("#history").onclick = function (event) { var row = event.target.closest("[data-history-id]"); if (!row) return; var collect = allCollects.find(function (item) { return item.id === row.dataset.historyId; }); if (collect) renderDetail(collect); };
  $("#history").onkeydown = function (event) { if (event.key === "Enter") event.target.click(); };

  function submitManual() { var input = $("#manualCode"); var value = input.value; if (registerCode(value)) input.value = ""; input.focus(); }
  $("#addManual").onclick = submitManual;
  $("#manualCode").onkeydown = function (event) { if (event.key === "Enter") { event.preventDefault(); submitManual(); } };
  $("#activeList").onclick = function (event) {
    var button = event.target.closest("[data-remove]"); if (!button) return;
    var collect = currentCollect(); collect.bultos = collect.bultos.filter(function (parcel) { return parcel.code !== button.dataset.remove; });
    saveCollect(collect); setBanner("Quitado: " + button.dataset.remove, "warning", false); renderActive();
  };

  $("#captureCode").onclick = async function () {
    var button = $("#captureCode");
    if (button.disabled) return;
    button.disabled = true;
    button.textContent = "Leyendo…";
    $("#cameraShell").classList.add("capturing");
    try { await scanner.captureOnce(); }
    catch (error) { setBanner("No se pudo leer el código. Alinealo y volvé a tocar el botón.", "error", false); }
    finally { button.disabled = false; button.textContent = "Leer código ahora"; $("#cameraShell").classList.remove("capturing"); }
  };
  $("#restartCamera").onclick = async function () { try { await scanner.start($("#cameraSelect").value || undefined); } catch (ignored) {} };
  $("#cameraSelect").onchange = async function (event) { try { await scanner.start(event.target.value); } catch (ignored) {} };
  $("#zoomRange").oninput = function (event) { scanner.applyZoom(event.target.value); };
  $("#torchButton").onclick = function () { scanner.toggleTorch(); };
  $("#tapFocus").onclick = function () { scanner.refocus(); };

  $("#closeCollect").onclick = async function () {
    var collect = currentCollect(); if (!collect) return;
    if (!collect.bultos.length) { toast("No hay bultos escaneados."); return; }
    await scanner.stop();
    $("#closeSummary").innerHTML = "<p><b>" + escapeHtml(collect.num) + "</b> · " + escapeHtml(collect.transp) + "<br>Total de paquetes leídos: <b>" + collect.bultos.length + "</b></p>";
    $("#driverClarification").value = collect.chofer || "";
    initializeSignature(); await show("closing");
  };
  $("#cancelClose").onclick = enterActive;
  $("#confirmClose").onclick = function () {
    var collect = currentCollect(); if (!collect) return;
    collect.estado = "Cerrada"; collect.fin = Date.now(); collect.aclara = $("#driverClarification").value.trim(); if (collect.aclara) collect.chofer = collect.aclara;
    collect.firma = signed ? $("#signature").toDataURL("image/png") : "";
    currentId = null; saveCollect(collect); toast("Colecta cerrada"); renderDetail(collect);
  };
  $("#savePdf").onclick = function () {
    var collect = allCollects.find(function (item) { return item.id === viewedId; }); if (!collect) return;
    if (!window.jspdf) { toast("No se pudo cargar el generador de PDF. Conectate a internet y recargá."); return; }
    try { makePdf(collect).save("Remito_" + collect.num + ".pdf"); } catch (error) { toast("No se pudo guardar el PDF."); }
  };
  $("#detailBack").onclick = function () { show("home"); };

  function updateNetwork() {
    var badge = $("#netStatus");
    badge.textContent = navigator.onLine ? "En línea" : "Sin conexión";
    badge.classList.toggle("offline", !navigator.onLine);
  }
  window.addEventListener("online", updateNetwork); window.addEventListener("offline", updateNetwork); updateNetwork();
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible" && !$("#active").hidden && !scanner.running) scanner.start().catch(function () {});
  });
  if ("serviceWorker" in navigator) window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js?v=8.0.0").catch(function () {}); });

  storageSet("cc_settings_v6", settings);
  renderHome();
})();
