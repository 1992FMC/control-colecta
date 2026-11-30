import {
  APP_VERSION, createCollection, displayNumber, findDuplicate, addPackage, removePackage,
  closeCollection, mergeCollections, filterCollections, summary, toCsv
} from "./core.js";
import { LocalStore } from "./db.js";
import { SharePointSync } from "./sharepoint.js";
import { downloadReceipt } from "./pdf.js";

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
const formatDate = value => value ? new Date(value).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" }) : "-";
const formatTime = value => value ? new Date(value).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" }) : "-";
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

const store = new LocalStore();
const cloud = new SharePointSync();
const state = {
  collections: [], settings: null, cloudConfig: null, currentId: "", viewId: "", dashboard: [],
  stream: null, track: null, torch: false, decoder: null, syncing: false, signatureDirty: false
};

const defaults = {
  carriers: "Andreani\nOCA\nEnvío Pack",
  pickupAddress: "",
  operator: "",
  deviceId: ""
};

function toast(message) {
  const node = $("#toast"); node.textContent = message; node.classList.add("show");
  clearTimeout(toast.timer); toast.timer = setTimeout(() => node.classList.remove("show"), 3000);
}

function setMessage(node, message, type = "neutral") {
  node.className = `message ${type}`; node.textContent = message;
}

function beep(ok = true) {
  try {
    const context = new (window.AudioContext || window.webkitAudioContext)();
    const oscillator = context.createOscillator(); const gain = context.createGain();
    oscillator.connect(gain); gain.connect(context.destination); oscillator.frequency.value = ok ? 880 : 180;
    gain.gain.value = .13; oscillator.start(); oscillator.stop(context.currentTime + (ok ? .11 : .35));
  } catch {}
  try { navigator.vibrate?.(ok ? 35 : [100, 60, 100]); } catch {}
}

function currentCollection() {
  return state.collections.find(item => item.id === state.currentId && item.status === "Abierta") || null;
}

function byId(id) { return state.collections.find(item => item.id === id) || null; }

async function saveCollection(collection) {
  const index = state.collections.findIndex(item => item.id === collection.id);
  if (index === -1) state.collections.push(collection); else state.collections[index] = collection;
  await store.putCollection(collection);
  renderSyncState();
  return collection;
}

function carriers() {
  return state.settings.carriers.split("\n").map(value => value.trim()).filter(Boolean);
}

async function bootstrap() {
  await store.open();
  const migrated = await store.migrateV8();
  state.settings = { ...defaults, ...(await store.getSetting("operational", {})) };
  if (!state.settings.deviceId) {
    state.settings.deviceId = crypto.randomUUID?.() || `dev-${Date.now().toString(36)}`;
    await store.setSetting("operational", state.settings);
  }
  state.cloudConfig = await store.getSetting("cloud", { tenantId: "", clientId: "", siteHostname: "", sitePath: "", listName: "Colectas Andreani" });
  state.currentId = await store.getSetting("currentId", "");
  state.collections = await store.listCollections();
  bindEvents(); initSignature(); populateSettings(); updateNetwork();
  if (migrated) toast(`Se migraron ${migrated} colectas del historial anterior.`);
  await initializeCloud();
  handleRoute(); renderSyncState();
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("./sw.js").catch(() => {});
}

async function initializeCloud() {
  if (!cloud.isConfigured(state.cloudConfig)) { renderAccount(); return; }
  try {
    const signedIn = await cloud.configure(state.cloudConfig);
    renderAccount();
    if (signedIn && navigator.onLine) await synchronize({ quiet: true });
  } catch (error) {
    renderAccount(String(error.message || error));
  }
}

function updateNetwork() {
  const badge = $("#networkBadge");
  if (navigator.onLine) { badge.textContent = cloud.account ? "Central conectada" : "En línea · local"; badge.className = `pill ${cloud.account ? "online" : "neutral"}`; }
  else { badge.textContent = "Sin conexión"; badge.className = "pill offline"; }
  renderSyncState();
}

function renderSyncState() {
  if (!state.settings) return;
  const s = summary(state.collections);
  $("#syncSummary").innerHTML = `<span>${s.collections} colectas locales</span><span>${s.packages} bultos</span><span>${s.pending} pendiente(s)</span>`;
  const status = cloud.account ? `Microsoft Lists conectado · ${s.pending} pendiente(s)` : `Historial protegido en este dispositivo · ${s.pending} pendiente(s) de sincronización`;
  const node = $("#storageStatus");
  if (node) node.innerHTML = `<div class="storage-grid"><div><small>Colectas locales</small><strong>${s.collections}</strong></div><div><small>Bultos locales</small><strong>${s.packages}</strong></div><div><small>Pendientes</small><strong>${s.pending}</strong></div></div><p class="muted">${esc(status)}</p>`;
}

function routeName() {
  const value = location.hash.replace("#", "").split("/")[0];
  return ["home", "capture", "closing", "dashboard", "detail", "settings"].includes(value) ? value : "home";
}

function handleRoute() {
  const route = routeName();
  $$(".view").forEach(node => node.hidden = node.id !== `view-${route}`);
  $$("[data-nav]").forEach(node => node.classList.toggle("active", node.dataset.nav === route || (route === "capture" && node.dataset.nav === "home")));
  if (!["capture", "closing"].includes(route)) stopCamera();
  if (route === "home") renderHome();
  if (route === "capture") renderCapture();
  if (route === "closing") renderClosing();
  if (route === "dashboard") renderDashboard();
  if (route === "detail") renderDetail();
  if (route === "settings") { populateSettings(); renderAccount(); renderSyncState(); }
  scrollTo({ top: 0, behavior: "auto" });
}

function navigate(name) { location.hash = name; }

function renderHome() {
  const current = currentCollection();
  $("#currentCard").hidden = !current; $("#newCollectionCard").hidden = Boolean(current);
  if (current) {
    $("#currentTitle").textContent = current.route;
    $("#currentMeta").textContent = `${displayNumber(current)} · ${current.carrier} · ${current.packages.length} bultos`;
  }
  const carrier = $("#carrier"); carrier.innerHTML = carriers().map(value => `<option>${esc(value)}</option>`).join("");
  $("#operator").value ||= state.settings.operator;
  const query = $("#localSearch").value;
  const rows = filterCollections(state.collections, { query }).slice(0, 20);
  $("#localHistory").innerHTML = rows.length ? rows.map(collectionRow).join("") : `<div class="empty">Todavía no hay colectas registradas.</div>`;
}

function collectionRow(item) {
  return `<div class="collection-row" data-open="${esc(item.id)}"><div><strong>${esc(displayNumber(item))}</strong><small>${esc(item.route)} · ${esc(item.carrier)}<br>${formatDate(item.endedAt || item.startedAt)}</small></div><span class="pill neutral">${item.packages.length} bultos</span><span class="sync-state ${esc(item.syncState)}">${syncLabel(item)}</span></div>`;
}

function syncLabel(item) {
  return item.syncState === "synced" ? "Sincronizada" : item.syncState === "error" ? "Error" : "Pendiente";
}

async function openNewCollection(event) {
  event.preventDefault();
  const sequence = state.collections.reduce((max, item) => Math.max(max, Number(item.localNumber?.split("-").at(-1)) || 0), 0) + 1;
  const collection = createCollection({
    route: $("#route").value, carrier: $("#carrier").value, operator: $("#operator").value,
    driver: $("#driver").value, plate: $("#plate").value, pickupAddress: state.settings.pickupAddress,
    collaborator: cloud.profile?.displayName || $("#operator").value,
    collaboratorEmail: cloud.profile?.mail || cloud.profile?.userPrincipalName || "",
    deviceId: state.settings.deviceId
  }, sequence);
  await saveCollection(collection); state.currentId = collection.id; await store.setSetting("currentId", collection.id);
  $("#newCollectionForm").reset(); $("#operator").value = state.settings.operator;
  navigate("capture");
}

function renderCapture() {
  const collection = currentCollection();
  if (!collection) { navigate("home"); return; }
  $("#captureNumber").textContent = `${displayNumber(collection)} · ${collection.status}`;
  $("#captureRoute").textContent = collection.route;
  $("#captureCarrier").textContent = `${collection.carrier} · ${collection.operator}`;
  $("#packageCount").textContent = collection.packages.length; $("#packageBadge").textContent = collection.packages.length;
  $("#packageList").innerHTML = collection.packages.length ? collection.packages.slice().reverse().map((item, reverseIndex) => {
    const number = collection.packages.length - reverseIndex;
    return `<div class="package-row"><span>${number}</span><div><code>${esc(item.code)}</code><small>${formatTime(item.capturedAt)}</small></div><button class="remove" data-remove="${esc(item.id)}" type="button">Quitar</button></div>`;
  }).join("") : `<div class="empty">Todavía no hay códigos registrados.</div>`;
}

async function acceptCode(rawCode) {
  const collection = currentCollection(); if (!collection) return;
  const duplicate = findDuplicate(state.collections, rawCode, collection.id);
  if (duplicate) {
    const where = duplicate.scope === "current" ? "esta colecta" : `la colecta ${displayNumber(duplicate.collection)}`;
    setMessage($("#captureMessage"), `Código duplicado: ya fue registrado en ${where}.`, "error"); beep(false); return;
  }
  const result = addPackage(collection, rawCode);
  if (!result.ok) { setMessage($("#captureMessage"), "No se detectó un código. Ajustá el encuadre e intentá nuevamente.", "warning"); beep(false); return; }
  await saveCollection(result.collection); setMessage($("#captureMessage"), `Código registrado: ${result.collection.packages.at(-1).code}`, "success"); beep(true); renderCapture();
}

async function removeCode(packageId) {
  const collection = currentCollection(); if (!collection) return;
  await saveCollection(removePackage(collection, packageId));
  setMessage($("#captureMessage"), "Código quitado de la colecta.", "warning"); renderCapture();
}

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    setMessage($("#captureMessage"), "La cámara requiere abrir la app desde una dirección HTTPS en Safari o Chrome.", "error"); return;
  }
  stopCamera();
  const selected = $("#cameraSelect").value;
  const attempts = selected
    ? [{ video: { deviceId: { exact: selected }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false }]
    : [
      { video: { facingMode: { exact: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false },
      { video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false },
      { video: true, audio: false }
    ];
  let lastError;
  for (const constraints of attempts) {
    try { state.stream = await navigator.mediaDevices.getUserMedia(constraints); break; } catch (error) { lastError = error; }
  }
  if (!state.stream) {
    const blocked = ["NotAllowedError", "SecurityError"].includes(lastError?.name);
    setMessage($("#captureMessage"), blocked ? "La cámara está bloqueada para este sitio. Habilitala en la configuración del navegador y tocá Iniciar / reiniciar cámara." : `No se pudo abrir la cámara: ${lastError?.message || "revisá que otra aplicación no la esté usando"}.`, "error");
    return;
  }
  const video = $("#cameraVideo"); video.srcObject = state.stream; await video.play();
  state.track = state.stream.getVideoTracks()[0]; $("#cameraEmpty").hidden = true; $("#captureCode").disabled = false;
  await populateCameras(state.track.getSettings().deviceId); configureCapabilities();
  setMessage($("#captureMessage"), "Cámara lista. Encuadrá el código y tocá “Leer código ahora”.", "neutral");
}

async function populateCameras(activeId = "") {
  const devices = (await navigator.mediaDevices.enumerateDevices()).filter(device => device.kind === "videoinput");
  const select = $("#cameraSelect"); const prior = activeId || select.value;
  select.innerHTML = devices.map((device, index) => `<option value="${esc(device.deviceId)}">${esc(device.label || `Cámara ${index + 1}`)}</option>`).join("");
  if (devices.some(device => device.deviceId === prior)) select.value = prior;
}

function configureCapabilities() {
  const caps = state.track?.getCapabilities?.() || {}; const zoom = $("#zoom");
  if (caps.zoom) { $("#zoomWrap").hidden = false; zoom.min = caps.zoom.min; zoom.max = caps.zoom.max; zoom.step = caps.zoom.step || .1; zoom.value = state.track.getSettings().zoom || caps.zoom.min; }
  else $("#zoomWrap").hidden = true;
  $("#torch").hidden = !caps.torch; state.torch = false; $("#torch").textContent = "Linterna";
}

function stopCamera() {
  state.stream?.getTracks().forEach(track => track.stop()); state.stream = null; state.track = null;
  const video = $("#cameraVideo"); if (video) video.srcObject = null;
  if ($("#cameraEmpty")) $("#cameraEmpty").hidden = false;
  if ($("#captureCode")) $("#captureCode").disabled = true;
  if ($("#torch")) $("#torch").hidden = true;
}

async function captureFrame() {
  const video = $("#cameraVideo"); if (!state.stream || video.readyState < 2) return;
  const canvas = $("#captureCanvas");
  const sourceWidth = video.videoWidth; const sourceHeight = video.videoHeight;
  const cropWidth = Math.floor(sourceWidth * .84); const cropHeight = Math.floor(sourceHeight * .56);
  const sx = Math.floor((sourceWidth - cropWidth) / 2); const sy = Math.floor((sourceHeight - cropHeight) / 2);
  canvas.width = cropWidth; canvas.height = cropHeight; canvas.getContext("2d", { willReadFrequently: true }).drawImage(video, sx, sy, cropWidth, cropHeight, 0, 0, cropWidth, cropHeight);
  $("#captureCode").disabled = true; setMessage($("#captureMessage"), "Analizando el encuadre…", "neutral");
  try {
    const code = await decodeCanvas(canvas);
    if (code) await acceptCode(code); else { setMessage($("#captureMessage"), "No se detectó ningún código. Ajustá enfoque o distancia e intentá nuevamente.", "warning"); beep(false); }
  } catch (error) {
    setMessage($("#captureMessage"), `No se pudo leer el código: ${error.message || error}.`, "warning"); beep(false);
  } finally { $("#captureCode").disabled = false; }
}

async function decodeCanvas(canvas) {
  if ("BarcodeDetector" in window) {
    if (!state.decoder || state.decoder.constructor.name !== "BarcodeDetector") state.decoder = new BarcodeDetector();
    const results = await state.decoder.detect(canvas); if (results.length) return results[0].rawValue;
  }
  if (globalThis.ZXingBrowser?.BrowserMultiFormatReader) {
    if (!state.decoder || state.decoder.constructor.name === "BarcodeDetector") state.decoder = new ZXingBrowser.BrowserMultiFormatReader();
    try { const result = await state.decoder.decodeFromCanvas(canvas); return result?.getText?.() || result?.text || ""; } catch (error) { if (!/NotFound/i.test(String(error?.name || error))) throw error; }
  }
  return "";
}

function renderClosing() {
  const collection = currentCollection(); if (!collection) { navigate("home"); return; }
  $("#closingSummary").innerHTML = `<div><small>Remito local</small><strong>${esc(collection.localNumber)}</strong></div><div><small>Bultos</small><strong>${collection.packages.length}</strong></div><div><small>Jornada / Ruta</small><strong>${esc(collection.route)}</strong></div><div><small>Transportista</small><strong>${esc(collection.carrier)}</strong></div>`;
}

async function confirmClosing() {
  const collection = currentCollection(); if (!collection) return;
  if (!collection.packages.length) { toast("No se puede cerrar una colecta sin códigos registrados."); navigate("capture"); return; }
  const signature = state.signatureDirty ? $("#signature").toDataURL("image/png") : "";
  const closed = closeCollection(collection, { clarification: $("#clarification").value, signature });
  await saveCollection(closed); state.currentId = ""; await store.setSetting("currentId", "");
  state.viewId = closed.id; clearSignature(); $("#clarification").value = "";
  toast("Colecta cerrada y guardada localmente.");
  if (cloud.account && navigator.onLine) await synchronize({ quiet: true, onlyId: closed.id });
  state.viewId = closed.id; navigate("detail");
}

async function synchronize({ quiet = false, onlyId = "" } = {}) {
  if (state.syncing) return;
  if (!cloud.account) { if (!quiet) toast("Configurá y conectá Microsoft Lists para sincronizar."); return; }
  if (!navigator.onLine) { if (!quiet) toast("Sin conexión: los cambios quedan pendientes en el dispositivo."); return; }
  state.syncing = true; $("#syncNow").disabled = true;
  try {
    const remote = await cloud.listCollections();
    const pending = state.collections.filter(item => ["pending", "error"].includes(item.syncState) && (!onlyId || item.id === onlyId));
    for (const item of pending) {
      const otherRemote = remote.filter(r => r.id !== item.id);
      const remoteDuplicate = item.packages?.map(pkg => findDuplicate(otherRemote, pkg.code)).find(Boolean);
      if (remoteDuplicate) {
        const failed = { ...item, syncState: "error", syncError: `Existe un tracking en otra colecta central (${displayNumber(remoteDuplicate.collection)}).` };
        await saveCollection(failed); continue;
      }
      try { await saveCollection(await cloud.upsert(item)); }
      catch (error) { await saveCollection({ ...item, syncState: "error", syncError: String(error.message || error) }); }
    }
    const refreshed = await cloud.listCollections();
    state.collections = mergeCollections(state.collections, refreshed); await store.putCollections(state.collections);
    if (!quiet) toast("Sincronización central completada.");
  } catch (error) { if (!quiet) toast(`No se pudo sincronizar: ${error.message || error}`); }
  finally { state.syncing = false; $("#syncNow").disabled = false; updateNetwork(); if (routeName() === "dashboard") renderDashboard(); if (routeName() === "home") renderHome(); }
}

function renderDashboard() {
  const filters = { query: $("#dashQuery").value, from: $("#dashFrom").value, to: $("#dashTo").value, status: $("#dashStatus").value, carrier: $("#dashCarrier").value, operator: $("#dashOperator").value };
  state.dashboard = filterCollections(state.collections, filters); const s = summary(state.dashboard);
  $("#kpiCollections").textContent = s.collections; $("#kpiPackages").textContent = s.packages; $("#kpiOpen").textContent = s.open; $("#kpiPending").textContent = s.pending;
  setMessage($("#dashboardNotice"), cloud.account ? `Vista central conectada como ${cloud.profile?.displayName || cloud.account.username}.` : "Mostrando el historial local. Conectá Microsoft Lists en Configuración para consultar a todos los colaboradores.", cloud.account ? "success" : "warning");
  refreshFilterOptions();
  $("#dashboardRows").innerHTML = state.dashboard.length ? state.dashboard.map(item => `<tr><td><b>${esc(displayNumber(item))}</b><br><small>${esc(item.localNumber)}</small></td><td>${formatDate(item.endedAt || item.startedAt)}</td><td>${esc(item.route)}</td><td>${esc(item.carrier)}</td><td>${esc(item.collaborator || item.operator)}</td><td><b>${item.packages.length}</b></td><td><span class="pill neutral">${esc(item.status)}</span></td><td><span class="sync-state ${esc(item.syncState)}">${esc(syncLabel(item))}</span></td><td><button class="table-link" data-open="${esc(item.id)}">Ver</button></td></tr>`).join("") : `<tr><td colspan="9" class="empty">No hay colectas para los filtros seleccionados.</td></tr>`;
  $("#dashboardCards").innerHTML = state.dashboard.length ? state.dashboard.map(item => `<div class="dashboard-card"><div class="top"><div><b>${esc(displayNumber(item))}</b><small>${formatDate(item.endedAt || item.startedAt)}</small></div><span class="pill neutral">${item.packages.length} bultos</span></div><p>${esc(item.route)} · ${esc(item.carrier)}<br><small>${esc(item.collaborator || item.operator)} · ${esc(syncLabel(item))}</small></p><button class="secondary" data-open="${esc(item.id)}">Ver detalle</button></div>`).join("") : `<div class="empty">No hay colectas para los filtros seleccionados.</div>`;
}

function refreshFilterOptions() {
  const selectedCarrier = $("#dashCarrier").value; const selectedOperator = $("#dashOperator").value;
  const unique = key => [...new Set(state.collections.map(item => item[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  $("#dashCarrier").innerHTML = `<option value="">Todos</option>${unique("carrier").map(value => `<option>${esc(value)}</option>`).join("")}`;
  const people = [...new Set(state.collections.map(item => item.collaborator || item.operator).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  $("#dashOperator").innerHTML = `<option value="">Todos</option>${people.map(value => `<option>${esc(value)}</option>`).join("")}`;
  $("#dashCarrier").value = selectedCarrier; $("#dashOperator").value = selectedOperator;
}

function renderDetail() {
  const item = byId(state.viewId); if (!item) { navigate("dashboard"); return; }
  $("#detailHeader").innerHTML = `<span class="eyebrow">${esc(item.status)} · ${esc(syncLabel(item))}</span><h1>${esc(displayNumber(item))}</h1>${item.syncError ? `<div class="message error">${esc(item.syncError)}</div>` : ""}<div class="detail-grid"><div><small>Jornada / Ruta</small><b>${esc(item.route)}</b></div><div><small>Transportista</small><b>${esc(item.carrier)}</b></div><div><small>Colaborador</small><b>${esc(item.collaborator || item.operator)}</b></div><div><small>Fecha</small><b>${formatDate(item.endedAt || item.startedAt)}</b></div><div><small>Remito local</small><b>${esc(item.localNumber)}</b></div><div><small>Chofer / Patente</small><b>${esc(item.driver || "-")} / ${esc(item.plate || "-")}</b></div><div><small>Bultos</small><b>${item.packages.length}</b></div><div><small>Dispositivo</small><b>${esc(item.deviceId || "-")}</b></div></div>`;
  $("#detailPackages").innerHTML = item.packages.length ? item.packages.map((pkg, index) => `<div class="package-row"><span>${index + 1}</span><div><code>${esc(pkg.code)}</code><small>${formatDate(pkg.capturedAt)}</small></div></div>`).join("") : `<div class="empty">Sin códigos.</div>`;
}

function populateSettings() {
  if (!state.settings) return;
  $("#settingCarriers").value = state.settings.carriers; $("#settingAddress").value = state.settings.pickupAddress; $("#settingOperator").value = state.settings.operator;
  for (const key of ["tenantId", "clientId", "siteHostname", "sitePath", "listName"]) $("#" + key).value = state.cloudConfig?.[key] || (key === "listName" ? "Colectas Andreani" : "");
}

function renderAccount(error = "") {
  const connected = Boolean(cloud.account);
  $("#connectionDot").classList.toggle("ok", connected); $("#disconnectCloud").hidden = !connected;
  $("#accountStatus").textContent = connected ? `${cloud.profile?.displayName || cloud.account.username} · ${state.cloudConfig.listName}` : "Sin sesión corporativa";
  if (error) setMessage($("#cloudMessage"), error, "error");
  else setMessage($("#cloudMessage"), connected ? "Conexión validada. La sincronización local-first está activa." : "Guardá la configuración y conectá tu cuenta corporativa.", connected ? "success" : "neutral");
}

async function saveCloudConfig(connect = false) {
  state.cloudConfig = Object.fromEntries(["tenantId", "clientId", "siteHostname", "sitePath", "listName"].map(key => [key, $("#" + key).value.trim()]));
  await store.setSetting("cloud", state.cloudConfig); toast("Configuración de Microsoft Lists guardada.");
  if (!connect) return;
  try { await cloud.configure(state.cloudConfig); if (!cloud.account) await cloud.signIn(); renderAccount(); await synchronize({ quiet: false }); }
  catch (error) { renderAccount(String(error.message || error)); }
}

function clearSignature() {
  const canvas = $("#signature"); const context = canvas.getContext("2d"); context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height); state.signatureDirty = false;
}

function initSignature() {
  const canvas = $("#signature"); const context = canvas.getContext("2d"); clearSignature();
  context.lineWidth = 4; context.lineCap = "round"; context.strokeStyle = "#102231";
  let drawing = false;
  const point = event => { const rect = canvas.getBoundingClientRect(); return { x: (event.clientX - rect.left) * canvas.width / rect.width, y: (event.clientY - rect.top) * canvas.height / rect.height }; };
  canvas.addEventListener("pointerdown", event => { drawing = true; state.signatureDirty = true; const p = point(event); context.beginPath(); context.moveTo(p.x, p.y); canvas.setPointerCapture(event.pointerId); });
  canvas.addEventListener("pointermove", event => { if (!drawing) return; const p = point(event); context.lineTo(p.x, p.y); context.stroke(); });
  canvas.addEventListener("pointerup", () => drawing = false); canvas.addEventListener("pointercancel", () => drawing = false);
}

function downloadCsv() {
  const blob = new Blob(["\ufeff", toCsv(state.dashboard)], { type: "text/csv;charset=utf-8" });
  const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `colectas_${new Date().toISOString().slice(0, 10)}.csv` });
  link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function bindEvents() {
  addEventListener("hashchange", handleRoute); addEventListener("online", async () => { updateNetwork(); await synchronize({ quiet: true }); }); addEventListener("offline", updateNetwork);
  $("#newCollectionForm").addEventListener("submit", openNewCollection);
  $("#continueCollection").onclick = () => navigate("capture"); $("#goDashboard").onclick = () => navigate("dashboard");
  $("#localSearch").addEventListener("input", renderHome); $("#localHistory").onclick = openFromEvent;
  $("#backHome").onclick = () => navigate("home"); $("#startCamera").onclick = startCamera; $("#captureCode").onclick = captureFrame;
  $("#cameraSelect").onchange = startCamera; $("#zoom").oninput = event => state.track?.applyConstraints({ advanced: [{ zoom: Number(event.target.value) }] }).catch(() => {});
  $("#torch").onclick = async () => { state.torch = !state.torch; await state.track?.applyConstraints({ advanced: [{ torch: state.torch }] }); $("#torch").textContent = state.torch ? "Apagar linterna" : "Linterna"; };
  $("#addManual").onclick = async () => { const input = $("#manualCode"); await acceptCode(input.value); input.value = ""; input.focus(); };
  $("#manualCode").onkeydown = event => { if (event.key === "Enter") { event.preventDefault(); $("#addManual").click(); } };
  $("#packageList").onclick = event => { const button = event.target.closest("[data-remove]"); if (button) removeCode(button.dataset.remove); };
  $("#closeCollection").onclick = () => { const c = currentCollection(); if (!c?.packages.length) { toast("Registrá al menos un código antes de cerrar."); return; } navigate("closing"); };
  $("#cancelClosing").onclick = () => navigate("capture"); $("#clearSignature").onclick = clearSignature; $("#confirmClosing").onclick = confirmClosing;
  $("#syncNow").onclick = () => synchronize({ quiet: false }); $("#refreshDashboard").onclick = async () => { await synchronize({ quiet: false }); renderDashboard(); };
  $("#exportCsv").onclick = downloadCsv; ["dashQuery", "dashFrom", "dashTo", "dashStatus", "dashCarrier", "dashOperator"].forEach(id => $("#" + id).addEventListener(id === "dashQuery" ? "input" : "change", renderDashboard));
  $("#clearFilters").onclick = () => { ["dashQuery", "dashFrom", "dashTo", "dashStatus", "dashCarrier", "dashOperator"].forEach(id => $("#" + id).value = ""); renderDashboard(); };
  $("#dashboardRows").onclick = openFromEvent; $("#dashboardCards").onclick = openFromEvent;
  $("#detailBack").onclick = () => navigate("dashboard"); $("#detailPdf").onclick = () => { const item = byId(state.viewId); if (item) try { downloadReceipt(item); } catch (error) { toast(error.message || error); } };
  $("#detailSync").onclick = () => synchronize({ quiet: false, onlyId: state.viewId });
  $("#saveOperational").onclick = async () => { state.settings = { ...state.settings, carriers: $("#settingCarriers").value, pickupAddress: $("#settingAddress").value.trim(), operator: $("#settingOperator").value.trim() }; await store.setSetting("operational", state.settings); toast("Datos operativos guardados."); };
  $("#saveCloud").onclick = () => saveCloudConfig(false); $("#connectCloud").onclick = () => saveCloudConfig(true);
  $("#disconnectCloud").onclick = async () => { await cloud.signOut(); renderAccount(); updateNetwork(); };
  document.addEventListener("visibilitychange", () => { if (document.hidden) stopCamera(); });
}

function openFromEvent(event) {
  const node = event.target.closest("[data-open]"); if (!node) return;
  const item = byId(node.dataset.open); if (!item) return;
  if (item.status === "Abierta" && item.id === state.currentId) navigate("capture");
  else { state.viewId = item.id; navigate("detail"); }
}

bootstrap().catch(error => { console.error(error); document.body.innerHTML = `<main><div class="message error">No se pudo iniciar Control de Colecta v${APP_VERSION}: ${esc(error.message || error)}</div></main>`; });
