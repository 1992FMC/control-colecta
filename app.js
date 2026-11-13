"use strict";

const $ = (selector) => document.querySelector(selector);
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmt = (value) => value ? new Date(value).toLocaleString("es-AR", {day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit",hour12:false}).replace(", ", " | ") : "–";
const STORE = "cco_online_v1";
const defaults = {all:[], currentId:null, settings:{client:"CARRIERFUEGUINASA / MIDEA ARGENTINA",operator:"",address:"",carriers:"Andreani\nOCA\nEnvío Pack"}};

function loadState() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORE) || "null");
    if (!parsed || !Array.isArray(parsed.all)) return structuredClone(defaults);
    return {all:parsed.all,currentId:parsed.currentId || null,settings:{...defaults.settings,...(parsed.settings || {})}};
  } catch (_) { return structuredClone(defaults); }
}
let state = loadState();
let detailId = null;
let signatureDrawn = false;
let toastTimer = 0;
let scanLockUntil = 0;
let lastDetected = {value:"",at:0};
let camera = {running:false,mode:"",engine:null,stream:null,loop:0,torch:false,track:null};

function saveState() {
  localStorage.setItem(STORE, JSON.stringify(state));
}
function current() {
  return state.all.find((c) => c.id === state.currentId && c.status === "Abierta") || null;
}
function carrierNames() {
  return state.settings.carriers.split("\n").map((x) => x.trim()).filter(Boolean).map((x) => x.split("|")[0].trim()).filter(Boolean);
}
function toast(message) {
  const node = $("#toast");
  node.textContent = message;
  node.style.display = "block";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { node.style.display = "none"; }, 2800);
}
function scanMessage(message, kind="info") {
  const node = $("#scanMessage");
  node.className = `scan-message ${kind}`;
  node.textContent = message;
}
function feedback(ok) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = ok ? "sine" : "square";
    osc.frequency.value = ok ? 920 : 180;
    gain.gain.value = 0.13;
    osc.connect(gain); gain.connect(ctx.destination); osc.start(); osc.stop(ctx.currentTime + (ok ? 0.11 : 0.38));
    osc.onended = () => ctx.close();
  } catch (_) {}
  try { if (navigator.vibrate) navigator.vibrate(ok ? 35 : [120,60,120]); } catch (_) {}
}
function setNotice(message="", danger=false) {
  const node = $("#notice");
  node.hidden = !message;
  node.className = `notice${danger ? " danger" : ""}`;
  node.textContent = message;
}
function updateNetwork() {
  const node = $("#netBadge");
  const online = navigator.onLine;
  node.textContent = online ? "En línea" : "Sin conexión · datos locales";
  node.className = `badge ${online ? "online" : "offline"}`;
}

async function showScreen(name) {
  if (name !== "active") await stopCamera();
  ["home","active","closing","detail"].forEach((id) => { $("#" + id).hidden = id !== name; });
  window.scrollTo({top:0,behavior:"auto"});
  if (name === "home") renderHome();
  if (name === "active") renderActive();
}

function renderHome() {
  const c = current();
  $("#currentCard").hidden = !c;
  $("#newCard").hidden = Boolean(c);
  if (c) {
    $("#currentInfo").innerHTML = `<p><strong>${esc(c.number)}</strong> · ${esc(c.carrier)}</p><p class="hint">${c.items.length} bultos · iniciada ${esc(fmt(c.started))}</p>`;
  }
  $("#client").value = $("#client").value || state.settings.client;
  $("#operator").value = $("#operator").value || state.settings.operator;
  $("#address").value = state.settings.address;
  $("#carriers").value = state.settings.carriers;
  const names = carrierNames();
  $("#carrier").innerHTML = names.map((name) => `<option>${esc(name)}</option>`).join("");
  const q = $("#search").value.trim().toLocaleLowerCase("es");
  const rows = state.all.filter((c) => {
    const haystack = [c.number,c.carrier,c.client,c.operator,c.driver,c.plate,fmt(c.started),fmt(c.ended),...(c.items || []).map((x) => x.code)].join(" ").toLocaleLowerCase("es");
    return !q || haystack.includes(q);
  }).sort((a,b) => (b.started || 0) - (a.started || 0)).slice(0,100);
  $("#history").innerHTML = rows.length ? rows.map((c) => `<div class="item clickable" data-id="${esc(c.id)}"><div class="item-main"><strong>${esc(c.number)} · ${esc(c.carrier)}</strong><span>${esc(fmt(c.ended || c.started))} · ${c.items.length} bultos</span></div><span class="status ${c.status === "Abierta" ? "open" : ""}">${esc(c.status)}</span></div>`).join("") : `<p class="hint">Sin colectas registradas.</p>`;
}

function renderActive() {
  const c = current();
  if (!c) { showScreen("home"); return; }
  $("#activeHeader").innerHTML = `<strong>${esc(c.number)}</strong> · ${esc(c.carrier)}<br><span class="hint">${esc(c.client)}</span>`;
  $("#count").textContent = c.items.length;
  $("#activeList").innerHTML = c.items.length ? c.items.slice().reverse().map((item,index) => `<div class="item"><div class="item-main"><strong>${esc(item.code)}</strong><span>#${c.items.length-index} · ${esc(fmt(item.at).split(" | ")[1] || "")}</span></div><button class="secondary" data-remove="${esc(item.code)}">Quitar</button></div>`).join("") : `<p class="hint">Todavía no hay bultos.</p>`;
}

function addCode(raw) {
  const c = current();
  if (!c) return false;
  const code = String(raw ?? "").trim().replace(/\s+/g, "");
  if (!code) { scanMessage("El código está vacío.", "warn"); return false; }
  if (c.items.some((item) => item.code === code)) {
    scanMessage(`DUPLICADO en esta colecta · ${code}`, "error"); feedback(false); return false;
  }
  const previous = state.all.find((other) => other.id !== c.id && (other.items || []).some((item) => item.code === code));
  if (previous) {
    scanMessage(`DUPLICADO: ya figura en ${previous.number} · ${code}`, "error"); feedback(false); return false;
  }
  c.items.push({code,at:Date.now()});
  c.updated = Date.now();
  saveState(); renderActive();
  scanMessage(`OK · ${code}`, "ok"); feedback(true);
  return true;
}

function onDetected(text) {
  const now = Date.now();
  const value = String(text || "");
  if (!value || now < scanLockUntil) return;
  if (value === lastDetected.value && now - lastDetected.at < 2500) return;
  lastDetected = {value,at:now};
  scanLockUntil = now + 650;
  addCode(value);
}

function cameraErrorText(error) {
  const name = error?.name || "";
  if (!window.isSecureContext) return "La cámara requiere una URL HTTPS. Abrí la aplicación desde el enlace publicado, no desde un archivo descargado.";
  if (name === "NotAllowedError") return "El navegador bloqueó la cámara. Permitila desde el candado de la barra de direcciones y volvé a intentar.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No se encontró una cámara compatible. Probá seleccionando otra cámara.";
  if (name === "NotReadableError") return "La cámara está siendo usada por otra aplicación. Cerrala y volvé a intentar.";
  return "No se pudo iniciar la cámara. Revisá el permiso, cerrá otras apps que la usen y reintentá.";
}

async function stopCamera() {
  cancelAnimationFrame(camera.loop);
  camera.loop = 0;
  if (camera.mode === "html5" && camera.engine) {
    try { if (camera.engine.isScanning) await camera.engine.stop(); } catch (_) {}
    try { camera.engine.clear(); } catch (_) {}
  }
  if (camera.stream) {
    try { camera.stream.getTracks().forEach((track) => track.stop()); } catch (_) {}
  }
  camera = {running:false,mode:"",engine:null,stream:null,loop:0,torch:false,track:null};
  $(".camera-card").classList.remove("running");
  $("#cameraPlaceholder").hidden = false;
  $("#cameraBtn").textContent = "Iniciar cámara";
  $("#torchBtn").disabled = true;
  $("#torchBtn").textContent = "Linterna";
  $("#zoomLabel").hidden = true;
  $("#zoomRange").hidden = true;
  const reader = $("#reader");
  if (reader) reader.innerHTML = "";
}

async function startHtml5Qr(source) {
  const engine = new Html5Qrcode("reader", {verbose:false});
  const config = {
    fps:12,
    qrbox:(width,height) => ({width:Math.floor(width * 0.86),height:Math.max(100,Math.floor(Math.min(height * 0.42, 190)))}),
    aspectRatio:1.333,
    disableFlip:true
  };
  await engine.start(source, config, onDetected, () => {});
  camera.mode = "html5";
  camera.engine = engine;
  const video = $("#reader video");
  camera.stream = video?.srcObject || null;
  camera.track = camera.stream?.getVideoTracks?.()[0] || null;
}

async function startNative(cameraId) {
  if (!("BarcodeDetector" in window)) throw new Error("No scanner engine");
  const constraints = cameraId ? {deviceId:{exact:cameraId}} : {facingMode:{ideal:"environment"},width:{ideal:1280},height:{ideal:720}};
  const stream = await navigator.mediaDevices.getUserMedia({video:constraints,audio:false});
  const video = document.createElement("video");
  video.setAttribute("playsinline", ""); video.muted = true; video.srcObject = stream;
  $("#reader").replaceChildren(video);
  await video.play();
  const formats = BarcodeDetector.getSupportedFormats ? await BarcodeDetector.getSupportedFormats() : undefined;
  const detector = formats?.length ? new BarcodeDetector({formats}) : new BarcodeDetector();
  camera.mode = "native"; camera.engine = detector; camera.stream = stream; camera.track = stream.getVideoTracks()[0];
  let lastRun = 0;
  const loop = async (time) => {
    if (camera.mode !== "native" || camera.stream !== stream) return;
    if (time - lastRun > 140) {
      lastRun = time;
      try { const found = await detector.detect(video); if (found[0]) onDetected(found[0].rawValue); } catch (_) {}
    }
    if (camera.mode === "native" && camera.stream === stream) camera.loop = requestAnimationFrame(loop);
  };
  camera.loop = requestAnimationFrame(loop);
}

async function listCameras(selected="") {
  try {
    const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
    const select = $("#cameraSelect");
    const options = [`<option value="">Trasera automática</option>`];
    devices.forEach((d,index) => options.push(`<option value="${esc(d.deviceId)}">${esc(d.label || `Cámara ${index+1}`)}</option>`));
    select.innerHTML = options.join("");
    if (selected && devices.some((d) => d.deviceId === selected)) select.value = selected;
  } catch (_) {}
}

function setupTrackControls() {
  const track = camera.track;
  if (!track?.getCapabilities) return;
  const caps = track.getCapabilities();
  $("#torchBtn").disabled = !caps.torch;
  if (caps.zoom) {
    const range = $("#zoomRange");
    range.min = caps.zoom.min; range.max = caps.zoom.max; range.step = caps.zoom.step || 0.1;
    range.value = track.getSettings?.().zoom || caps.zoom.min;
    range.hidden = false; $("#zoomLabel").hidden = false;
  }
}

async function startCamera(cameraId="") {
  const c = current();
  if (!c) return;
  if (camera.running) { await stopCamera(); scanMessage("Cámara detenida", "info"); return; }
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    const text = cameraErrorText({});
    $("#secureWarning").textContent = text; $("#secureWarning").hidden = false;
    scanMessage(text, "error"); return;
  }
  $("#secureWarning").hidden = true;
  scanMessage("Iniciando cámara trasera…", "info");
  await stopCamera();
  let firstError = null;
  try {
    if (window.Html5Qrcode) {
      try { await startHtml5Qr(cameraId || {facingMode:"environment"}); }
      catch (error) {
        firstError = error;
        try { await stopCamera(); await startHtml5Qr(cameraId || {facingMode:{ideal:"environment"}}); }
        catch (second) { firstError = second; await stopCamera(); }
      }
    }
    if (!camera.mode) await startNative(cameraId);
    camera.running = true;
    $(".camera-card").classList.add("running");
    $("#cameraPlaceholder").hidden = true;
    $("#cameraBtn").textContent = "Detener cámara";
    scanMessage("Cámara activa · apuntá el código dentro del recuadro", "info");
    await listCameras(cameraId);
    setupTrackControls();
  } catch (error) {
    await stopCamera();
    const text = cameraErrorText(error || firstError);
    scanMessage(text, "error");
  }
}

async function toggleTorch() {
  if (!camera.track) return;
  try {
    camera.torch = !camera.torch;
    await camera.track.applyConstraints({advanced:[{torch:camera.torch}]});
    $("#torchBtn").textContent = camera.torch ? "Apagar linterna" : "Linterna";
  } catch (_) { toast("Este dispositivo no permite controlar la linterna desde el navegador."); }
}

function openCollection() {
  const client = $("#client").value.trim();
  const carrier = $("#carrier").value.trim();
  const operator = $("#operator").value.trim();
  if (!client || !carrier || !operator) { toast("Completá cliente, transportista y operario."); return false; }
  const seq = state.all.reduce((max,c) => Math.max(max,Number(c.seq) || 0),0) + 1;
  const collection = {
    id:`c${Date.now().toString(36)}${Math.random().toString(36).slice(2,7)}`,seq,number:`0001-${String(seq).padStart(8,"0")}`,
    status:"Abierta",client,carrier,driver:$("#driver").value.trim(),plate:$("#plate").value.trim().toUpperCase(),operator,
    address:state.settings.address,started:Date.now(),ended:0,items:[],signature:"",clarification:"",updated:Date.now()
  };
  state.settings.client = client; state.settings.operator = operator;
  state.all.push(collection); state.currentId = collection.id; saveState(); return true;
}

function initSignature() {
  const canvas = $("#signature");
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0,0,canvas.width,canvas.height); signatureDrawn = false;
  let down = false;
  const point = (event) => { const r = canvas.getBoundingClientRect(); return [(event.clientX-r.left)*canvas.width/r.width,(event.clientY-r.top)*canvas.height/r.height]; };
  canvas.onpointerdown = (event) => { down = true; canvas.setPointerCapture(event.pointerId); ctx.beginPath(); ctx.moveTo(...point(event)); };
  canvas.onpointermove = (event) => { if (!down) return; ctx.lineWidth=5;ctx.lineCap="round";ctx.strokeStyle="#111";ctx.lineTo(...point(event));ctx.stroke();signatureDrawn=true; };
  canvas.onpointerup = () => { down=false; };
}

function renderDetail(collection) {
  detailId = collection.id;
  $("#detailHeader").innerHTML = `<h2>${esc(collection.number)} <span class="status">${esc(collection.status)}</span></h2><p>${esc(collection.carrier)} · ${esc(collection.client)}</p><p class="hint">Inicio ${esc(fmt(collection.started))}<br>Cierre ${esc(fmt(collection.ended))}<br>Operario: ${esc(collection.operator)}${collection.driver ? ` · Chofer: ${esc(collection.driver)}` : ""}${collection.plate ? ` · ${esc(collection.plate)}` : ""}</p><p><strong>${collection.items.length} paquetes</strong></p>`;
  $("#detailList").innerHTML = collection.items.length ? collection.items.map((item,index) => `<div class="item"><span>${index+1}</span><div class="item-main"><strong>${esc(item.code)}</strong><span>${esc(fmt(item.at))}</span></div></div>`).join("") : `<p class="hint">Sin bultos.</p>`;
  $("#pdfBtn").disabled = collection.status !== "Cerrada";
  showScreen("detail");
}

function buildPdf(collection) {
  if (!window.jspdf?.jsPDF) return null;
  const doc = new window.jspdf.jsPDF({unit:"mm",format:"a4"}); let y=18;
  doc.setFont("helvetica","bold");doc.setFontSize(15);doc.text("Remito de Colecta / Comprobante de Despacho",14,y);y+=9;doc.setFontSize(10);
  [["N° de Remito",collection.number],["Fecha y hora de cierre",fmt(collection.ended)],["Transportista",collection.carrier],["Parada / Cliente",collection.client],["Domicilio de retiro",collection.address || "–"],["Chofer / Patente",`${collection.driver || "–"} / ${collection.plate || "–"}`]].forEach(([label,value]) => {doc.setFont("helvetica","bold");doc.text(`${label}:`,14,y);doc.setFont("helvetica","normal");doc.text(String(value),61,y,{maxWidth:132});y+=7;});
  y+=2;
  const header = () => {doc.setFont("helvetica","bold");doc.text("N°",14,y);doc.text("ID de Envío / Tracking",28,y);doc.text("Hora",166,y);y+=2;doc.line(14,y,196,y);y+=5;doc.setFont("helvetica","normal");};
  header();
  collection.items.forEach((item,index) => {if(y>272){doc.addPage();y=18;header();}doc.text(String(index+1),14,y);doc.text(String(item.code).slice(0,70),28,y);doc.text((fmt(item.at).split(" | ")[1] || ""),166,y);y+=6;});
  if(y>238){doc.addPage();y=18;}y+=3;doc.line(14,y,196,y);y+=8;doc.setFont("helvetica","bold");doc.text(`Total de paquetes colectados: ${collection.items.length}`,14,y);y+=7;doc.setFont("helvetica","normal");doc.text(`Usuario responsable: ${collection.operator}`,14,y);y+=8;doc.text(`Conformidad del chofer${collection.clarification ? `: ${collection.clarification}` : ""}`,14,y);y+=4;
  if(collection.signature){try{doc.addImage(collection.signature,"PNG",14,y,64,26);}catch(_){}}else{doc.line(14,y+20,82,y+20);}
  return doc;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href=url;link.download=filename;link.click();setTimeout(() => URL.revokeObjectURL(url),1000);
}

$("#openBtn").addEventListener("click", async () => { if (!openCollection()) return; await showScreen("active"); await startCamera(); });
$("#continueBtn").addEventListener("click", async () => { await showScreen("active"); await startCamera(); });
$("#backBtn").addEventListener("click", () => showScreen("home"));
$("#cameraBtn").addEventListener("click", () => startCamera($("#cameraSelect").value));
$("#cameraSelect").addEventListener("change", async (event) => { if (camera.running) { await stopCamera(); await startCamera(event.target.value); } });
$("#torchBtn").addEventListener("click", toggleTorch);
$("#zoomRange").addEventListener("input", async (event) => { try { await camera.track?.applyConstraints({advanced:[{zoom:Number(event.target.value)}]}); } catch (_) {} });
$("#manualForm").addEventListener("submit", (event) => { event.preventDefault(); const input=$("#manualCode"); addCode(input.value); input.value=""; input.focus(); });
$("#activeList").addEventListener("click", (event) => { const button=event.target.closest("[data-remove]");if(!button)return;const c=current();c.items=c.items.filter((item)=>item.code!==button.dataset.remove);c.updated=Date.now();saveState();renderActive();scanMessage(`Quitado · ${button.dataset.remove}`,"warn"); });
$("#closeBtn").addEventListener("click", async () => { const c=current();if(!c)return;if(!c.items.length){toast("No hay bultos escaneados.");return;}await stopCamera();$("#closeSummary").innerHTML=`<p><strong>${esc(c.number)}</strong> · ${esc(c.carrier)}<br>Total de paquetes leídos: <strong>${c.items.length}</strong></p>`;$("#clarification").value=c.driver || "";initSignature();showScreen("closing"); });
$("#cancelCloseBtn").addEventListener("click", () => showScreen("active"));
$("#clearSignatureBtn").addEventListener("click", initSignature);
$("#confirmCloseBtn").addEventListener("click", () => { const c=current();if(!c)return;c.status="Cerrada";c.ended=Date.now();c.clarification=$("#clarification").value.trim();if(c.clarification)c.driver=c.clarification;c.signature=signatureDrawn?$("#signature").toDataURL("image/png"):"";c.updated=Date.now();state.currentId=null;saveState();toast("Colecta cerrada");renderDetail(c); });
$("#history").addEventListener("click", (event) => { const row=event.target.closest("[data-id]");if(!row)return;const c=state.all.find((x)=>x.id===row.dataset.id);if(c)renderDetail(c); });
$("#search").addEventListener("input", renderHome);
$("#detailBackBtn").addEventListener("click", () => showScreen("home"));
$("#pdfBtn").addEventListener("click", () => { const c=state.all.find((x)=>x.id===detailId);if(!c)return;const doc=buildPdf(c);if(doc)doc.save(`Remito_${c.number}.pdf`);else{toast("No se cargó el generador de PDF. Se abrirá la impresión.");window.print();} });
$("#printBtn").addEventListener("click", () => window.print());
$("#saveSettingsBtn").addEventListener("click", () => { state.settings.address=$("#address").value.trim();state.settings.carriers=$("#carriers").value.split("\n").map((x)=>x.trim()).filter(Boolean).join("\n") || "Andreani";saveState();renderHome();toast("Ajustes guardados"); });
$("#exportBtn").addEventListener("click", () => { const payload={version:1,exportedAt:new Date().toISOString(),...state};downloadBlob(new Blob([JSON.stringify(payload,null,2)],{type:"application/json"}),`Control_Colecta_respaldo_${new Date().toISOString().slice(0,10)}.json`); });
$("#importBtn").addEventListener("click", () => $("#importFile").click());
$("#importFile").addEventListener("change", async (event) => { const file=event.target.files[0];event.target.value="";if(!file)return;try{const data=JSON.parse(await file.text());if(!Array.isArray(data.all))throw new Error();const merged=new Map(state.all.map((c)=>[c.id,c]));data.all.forEach((c)=>{if(c?.id && Array.isArray(c.items)){const existing=merged.get(c.id);if(!existing || (c.updated||0)>(existing.updated||0))merged.set(c.id,c);}});state.all=[...merged.values()];state.settings={...state.settings,...(data.settings||{})};saveState();renderHome();toast("Respaldo importado");}catch(_){toast("El archivo de respaldo no es válido.");} });

window.addEventListener("online",updateNetwork);window.addEventListener("offline",updateNetwork);
let resumeCameraOnVisible = false;
document.addEventListener("visibilitychange", async () => {
  if (document.hidden && camera.running) { resumeCameraOnVisible = true; await stopCamera(); }
  else if (!document.hidden && resumeCameraOnVisible && !$("#active").hidden && current()) { resumeCameraOnVisible = false; await startCamera($("#cameraSelect").value); }
});
window.addEventListener("beforeunload", () => { if(camera.stream)camera.stream.getTracks().forEach((t)=>t.stop()); });

if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
updateNetwork();renderHome();listCameras();
if (!window.isSecureContext) setNotice("Para usar la cámara, esta aplicación debe publicarse y abrirse mediante HTTPS. No la abras como archivo local.", true);
