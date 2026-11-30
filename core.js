export const APP_VERSION = "9.0.0";

export function normalizeCode(value) {
  return String(value ?? "").replace(/[\r\n\t]+/g, " ").trim();
}

export function codeKey(value) {
  return normalizeCode(value).toLocaleUpperCase("es-AR");
}

export function newId(prefix = "col") {
  if (globalThis.crypto?.randomUUID) return `${prefix}-${crypto.randomUUID()}`;
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function localNumber(sequence = 1, date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `0001-${y}${m}${d}-${String(sequence).padStart(4, "0")}`;
}

export function displayNumber(collection) {
  return collection.centralNumber || collection.localNumber || collection.id;
}

export function createCollection(input, sequence, now = Date.now()) {
  return {
    id: newId(),
    localNumber: localNumber(sequence, new Date(now)),
    centralNumber: "",
    remoteItemId: "",
    status: "Abierta",
    route: String(input.route || "").trim(),
    carrier: String(input.carrier || "").trim(),
    driver: String(input.driver || "").trim(),
    plate: String(input.plate || "").trim().toUpperCase(),
    operator: String(input.operator || "").trim(),
    collaborator: String(input.collaborator || input.operator || "").trim(),
    collaboratorEmail: String(input.collaboratorEmail || "").trim(),
    pickupAddress: String(input.pickupAddress || "").trim(),
    deviceId: String(input.deviceId || "").trim(),
    startedAt: now,
    endedAt: 0,
    packages: [],
    signature: "",
    clarification: "",
    receiptUrl: "",
    updatedAt: now,
    syncState: "pending",
    syncError: "",
    deleted: false
  };
}

export function findDuplicate(collections, rawCode, currentId = "") {
  const key = codeKey(rawCode);
  if (!key) return null;
  for (const collection of collections) {
    if (collection.deleted) continue;
    const packageFound = (collection.packages || []).find(item => codeKey(item.code) === key);
    if (packageFound) {
      return {
        scope: collection.id === currentId ? "current" : "history",
        collection,
        package: packageFound
      };
    }
  }
  return null;
}

export function addPackage(collection, rawCode, now = Date.now()) {
  const code = normalizeCode(rawCode);
  if (!code) return { ok: false, reason: "empty", collection };
  if ((collection.packages || []).some(item => codeKey(item.code) === codeKey(code))) {
    return { ok: false, reason: "duplicate", collection };
  }
  const next = structuredClone(collection);
  next.packages.push({ id: newId("pkg"), code, capturedAt: now });
  next.updatedAt = now;
  next.syncState = "pending";
  next.syncError = "";
  return { ok: true, collection: next };
}

export function removePackage(collection, packageId, now = Date.now()) {
  const next = structuredClone(collection);
  next.packages = (next.packages || []).filter(item => item.id !== packageId);
  next.updatedAt = now;
  next.syncState = "pending";
  return next;
}

export function closeCollection(collection, { clarification = "", signature = "" } = {}, now = Date.now()) {
  const next = structuredClone(collection);
  next.status = "Cerrada";
  next.endedAt = now;
  next.clarification = String(clarification || "").trim();
  next.signature = String(signature || "");
  next.updatedAt = now;
  next.syncState = "pending";
  return next;
}

export function mergeCollections(local, remote) {
  const map = new Map();
  for (const item of [...remote, ...local]) {
    const existing = map.get(item.id);
    if (!existing || Number(item.updatedAt || 0) >= Number(existing.updatedAt || 0)) {
      map.set(item.id, item);
    }
  }
  return [...map.values()].filter(item => !item.deleted);
}

export function collectionMatches(collection, filters = {}) {
  const q = String(filters.query || "").trim().toLocaleLowerCase("es-AR");
  const text = [
    displayNumber(collection), collection.localNumber, collection.route, collection.carrier,
    collection.operator, collection.collaborator, collection.collaboratorEmail, collection.status,
    ...(collection.packages || []).map(item => item.code)
  ].join(" ").toLocaleLowerCase("es-AR");
  if (q && !text.includes(q)) return false;
  if (filters.status && collection.status !== filters.status) return false;
  if (filters.carrier && collection.carrier !== filters.carrier) return false;
  if (filters.operator && collection.collaborator !== filters.operator && collection.operator !== filters.operator) return false;
  const stamp = collection.endedAt || collection.startedAt || 0;
  if (filters.from) {
    const from = new Date(`${filters.from}T00:00:00`).getTime();
    if (stamp < from) return false;
  }
  if (filters.to) {
    const to = new Date(`${filters.to}T23:59:59.999`).getTime();
    if (stamp > to) return false;
  }
  return true;
}

export function filterCollections(collections, filters = {}) {
  return collections.filter(item => collectionMatches(item, filters))
    .sort((a, b) => (b.endedAt || b.startedAt || 0) - (a.endedAt || a.startedAt || 0));
}

export function summary(collections) {
  return collections.reduce((acc, item) => {
    acc.collections += 1;
    acc.packages += (item.packages || []).length;
    if (item.status === "Abierta") acc.open += 1;
    if (item.syncState === "pending" || item.syncState === "error") acc.pending += 1;
    return acc;
  }, { collections: 0, packages: 0, open: 0, pending: 0 });
}

export function toCsv(collections) {
  const rows = [[
    "Remito central", "Remito local", "Estado", "Fecha inicio", "Fecha cierre", "Jornada / Ruta",
    "Transportista", "Colaborador", "Correo", "Operario", "Chofer", "Patente", "Cantidad", "Tracking", "Hora captura"
  ]];
  for (const c of collections) {
    const packages = c.packages?.length ? c.packages : [{ code: "", capturedAt: 0 }];
    packages.forEach((p, index) => rows.push([
      c.centralNumber, c.localNumber, c.status, iso(c.startedAt), iso(c.endedAt), c.route, c.carrier,
      c.collaborator, c.collaboratorEmail, c.operator, c.driver, c.plate,
      index === 0 ? String(c.packages?.length || 0) : "", p.code, iso(p.capturedAt)
    ]));
  }
  return rows.map(row => row.map(csvCell).join(",")).join("\r\n");
}

function iso(value) {
  return value ? new Date(value).toISOString() : "";
}

function csvCell(value) {
  const text = String(value ?? "");
  return `"${text.replaceAll('"', '""')}"`;
}
