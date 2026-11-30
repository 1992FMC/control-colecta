const GRAPH = "https://graph.microsoft.com/v1.0";
const SCOPES = ["User.Read", "Sites.ReadWrite.All"];

const REQUIRED_COLUMNS = [
  "CollectionUid", "LocalNumber", "Status", "StartTime", "EndTime", "Route", "Carrier", "Driver", "Plate",
  "Operator", "Collaborator", "CollaboratorEmail", "DeviceId", "PackageCount", "TrackingsJson", "UpdatedAt", "ReceiptUrl"
];

export class SharePointSync {
  constructor() {
    this.config = null;
    this.pca = null;
    this.account = null;
    this.siteId = "";
    this.listId = "";
    this.columnMap = {};
    this.profile = null;
  }

  isConfigured(config) {
    return Boolean(config?.tenantId && config?.clientId && config?.siteHostname && config?.sitePath && config?.listName);
  }

  async configure(config) {
    this.config = config;
    if (!this.isConfigured(config)) throw new Error("Completá la configuración de Microsoft Lists.");
    if (!globalThis.msal?.PublicClientApplication) throw new Error("No se pudo cargar Microsoft Authentication Library.");
    this.pca = new msal.PublicClientApplication({
      auth: {
        clientId: config.clientId.trim(),
        authority: `https://login.microsoftonline.com/${config.tenantId.trim()}`,
        redirectUri: location.origin + location.pathname
      },
      cache: { cacheLocation: "localStorage", storeAuthStateInCookie: true }
    });
    await this.pca.initialize?.();
    const redirect = await this.pca.handleRedirectPromise();
    this.account = redirect?.account || this.pca.getAllAccounts()[0] || null;
    if (this.account) await this.resolveTarget();
    return Boolean(this.account);
  }

  async signIn() {
    if (!this.pca) await this.configure(this.config);
    try {
      const response = await this.pca.loginPopup({ scopes: SCOPES, prompt: "select_account" });
      this.account = response.account;
      await this.resolveTarget();
      return this.profile;
    } catch (error) {
      if (/popup|block|window/i.test(String(error?.message || error))) {
        await this.pca.loginRedirect({ scopes: SCOPES });
        return null;
      }
      throw error;
    }
  }

  async signOut() {
    if (this.pca && this.account) await this.pca.logoutPopup({ account: this.account, postLogoutRedirectUri: location.origin + location.pathname });
    this.account = null; this.profile = null; this.siteId = ""; this.listId = "";
  }

  async token() {
    if (!this.account) throw new Error("Iniciá sesión corporativa para sincronizar.");
    try {
      const result = await this.pca.acquireTokenSilent({ scopes: SCOPES, account: this.account });
      return result.accessToken;
    } catch {
      const result = await this.pca.acquireTokenPopup({ scopes: SCOPES, account: this.account });
      return result.accessToken;
    }
  }

  async request(path, options = {}) {
    const token = await this.token();
    const response = await fetch(path.startsWith("http") ? path : GRAPH + path, {
      ...options,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(options.headers || {}) }
    });
    if (!response.ok) {
      let detail = "";
      try { detail = (await response.json())?.error?.message || ""; } catch { detail = await response.text(); }
      throw new Error(`Microsoft Graph ${response.status}: ${detail || response.statusText}`);
    }
    if (response.status === 204) return null;
    return response.json();
  }

  async resolveTarget() {
    const sitePath = this.config.sitePath.trim().replace(/^\/+|\/+$/g, "");
    const site = await this.request(`/sites/${encodeURIComponent(this.config.siteHostname.trim())}:/${sitePath}`);
    this.siteId = site.id;
    const lists = await this.request(`/sites/${encodeURIComponent(this.siteId)}/lists?$select=id,displayName`);
    const list = lists.value.find(item => item.displayName.toLocaleLowerCase() === this.config.listName.trim().toLocaleLowerCase());
    if (!list) throw new Error(`No existe la lista “${this.config.listName}” en el sitio indicado.`);
    this.listId = list.id;
    const columns = await this.request(`/sites/${encodeURIComponent(this.siteId)}/lists/${encodeURIComponent(this.listId)}/columns?$select=name,displayName`);
    this.columnMap = Object.fromEntries(columns.value.flatMap(col => [[col.displayName, col.name], [col.name, col.name]]));
    const missing = REQUIRED_COLUMNS.filter(name => !this.columnMap[name]);
    if (missing.length) throw new Error(`Faltan columnas en Microsoft Lists: ${missing.join(", ")}.`);
    this.profile = await this.request("/me?$select=displayName,mail,userPrincipalName");
    return { site, list, profile: this.profile };
  }

  field(name) { return this.columnMap[name] || name; }

  toFields(collection) {
    const fields = {
      Title: collection.centralNumber || collection.localNumber,
      CollectionUid: collection.id,
      LocalNumber: collection.localNumber,
      Status: collection.status,
      StartTime: collection.startedAt ? new Date(collection.startedAt).toISOString() : null,
      EndTime: collection.endedAt ? new Date(collection.endedAt).toISOString() : null,
      Route: collection.route,
      Carrier: collection.carrier,
      Driver: collection.driver,
      Plate: collection.plate,
      Operator: collection.operator,
      Collaborator: collection.collaborator,
      CollaboratorEmail: collection.collaboratorEmail,
      DeviceId: collection.deviceId,
      PackageCount: collection.packages?.length || 0,
      TrackingsJson: JSON.stringify(collection.packages || []),
      UpdatedAt: new Date(collection.updatedAt || Date.now()).toISOString(),
      ReceiptUrl: collection.receiptUrl || ""
    };
    return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key === "Title" ? key : this.field(key), value]));
  }

  fromItem(item) {
    const f = item.fields || {};
    const read = name => f[this.field(name)];
    let packages = [];
    try { packages = JSON.parse(read("TrackingsJson") || "[]"); } catch { packages = []; }
    return {
      id: read("CollectionUid") || `sp-${item.id}`,
      localNumber: read("LocalNumber") || "",
      centralNumber: f.Title || "",
      remoteItemId: item.id,
      status: read("Status") || "Cerrada",
      route: read("Route") || "", carrier: read("Carrier") || "", driver: read("Driver") || "", plate: read("Plate") || "",
      operator: read("Operator") || "", collaborator: read("Collaborator") || "", collaboratorEmail: read("CollaboratorEmail") || "",
      pickupAddress: "", deviceId: read("DeviceId") || "",
      startedAt: Date.parse(read("StartTime")) || 0, endedAt: Date.parse(read("EndTime")) || 0,
      packages, signature: "", clarification: "", receiptUrl: read("ReceiptUrl") || "",
      updatedAt: Date.parse(read("UpdatedAt")) || Date.now(), syncState: "synced", syncError: "", deleted: false
    };
  }

  async listCollections() {
    let url = `${GRAPH}/sites/${encodeURIComponent(this.siteId)}/lists/${encodeURIComponent(this.listId)}/items?expand=fields&$top=200`;
    const items = [];
    while (url) {
      const page = await this.request(url);
      items.push(...page.value.map(item => this.fromItem(item)));
      url = page["@odata.nextLink"] || "";
    }
    return items;
  }

  async upsert(collection) {
    if (collection.remoteItemId) {
      await this.request(`/sites/${encodeURIComponent(this.siteId)}/lists/${encodeURIComponent(this.listId)}/items/${encodeURIComponent(collection.remoteItemId)}/fields`, {
        method: "PATCH", body: JSON.stringify(this.toFields(collection))
      });
      return { ...collection, syncState: "synced", syncError: "" };
    }
    const created = await this.request(`/sites/${encodeURIComponent(this.siteId)}/lists/${encodeURIComponent(this.listId)}/items`, {
      method: "POST", body: JSON.stringify({ fields: this.toFields(collection) })
    });
    const centralNumber = `0001-${String(created.id).padStart(8, "0")}`;
    const next = { ...collection, remoteItemId: created.id, centralNumber, syncState: "synced", syncError: "" };
    await this.request(`/sites/${encodeURIComponent(this.siteId)}/lists/${encodeURIComponent(this.listId)}/items/${encodeURIComponent(created.id)}/fields`, {
      method: "PATCH", body: JSON.stringify(this.toFields(next))
    });
    return next;
  }
}

export { REQUIRED_COLUMNS };
