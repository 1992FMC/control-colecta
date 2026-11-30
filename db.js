const DB_NAME = "control-colecta-v9";
const DB_VERSION = 1;
const COLLECTIONS = "collections";
const SETTINGS = "settings";

function requestAsPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export class LocalStore {
  constructor() { this.db = null; }

  async open() {
    if (this.db) return this.db;
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = event => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(COLLECTIONS)) {
        const store = db.createObjectStore(COLLECTIONS, { keyPath: "id" });
        store.createIndex("updatedAt", "updatedAt");
        store.createIndex("status", "status");
      }
      if (!db.objectStoreNames.contains(SETTINGS)) db.createObjectStore(SETTINGS, { keyPath: "key" });
    };
    this.db = await requestAsPromise(request);
    return this.db;
  }

  tx(storeName, mode = "readonly") {
    return this.db.transaction(storeName, mode).objectStore(storeName);
  }

  async listCollections() {
    await this.open();
    return requestAsPromise(this.tx(COLLECTIONS).getAll());
  }

  async putCollection(collection) {
    await this.open();
    await requestAsPromise(this.tx(COLLECTIONS, "readwrite").put(collection));
    return collection;
  }

  async putCollections(collections) {
    await this.open();
    const tx = this.db.transaction(COLLECTIONS, "readwrite");
    const store = tx.objectStore(COLLECTIONS);
    collections.forEach(item => store.put(item));
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
  }

  async getSetting(key, fallback = null) {
    await this.open();
    const row = await requestAsPromise(this.tx(SETTINGS).get(key));
    return row ? row.value : fallback;
  }

  async setSetting(key, value) {
    await this.open();
    return requestAsPromise(this.tx(SETTINGS, "readwrite").put({ key, value }));
  }

  async migrateV8() {
    const done = await this.getSetting("migrationV8", false);
    if (done) return 0;
    let rows = [];
    try { rows = JSON.parse(localStorage.getItem("cc_all") || "[]"); } catch { rows = []; }
    const migrated = rows.map((old, index) => ({
      id: old.id || `v8-${Date.now()}-${index}`,
      localNumber: old.num || `V8-${index + 1}`,
      centralNumber: "", remoteItemId: "", status: old.estado || "Cerrada",
      route: old.cliente || "", carrier: old.transp || "", driver: old.chofer || "", plate: old.patente || "",
      operator: old.operario || "", collaborator: old.operario || "", collaboratorEmail: "",
      pickupAddress: old.domicilio || "", deviceId: "migrated-v8",
      startedAt: old.ini || Date.now(), endedAt: old.fin || 0,
      packages: (old.bultos || []).map((b, i) => ({ id: `v8-pkg-${index}-${i}`, code: b.code, capturedAt: b.ts || old.ini })),
      signature: old.firma || "", clarification: old.aclara || "", receiptUrl: "",
      updatedAt: old.upd || old.fin || old.ini || Date.now(), syncState: "pending", syncError: "", deleted: false
    }));
    if (migrated.length) await this.putCollections(migrated);
    await this.setSetting("migrationV8", true);
    return migrated.length;
  }
}
