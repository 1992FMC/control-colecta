(function (global) {
  "use strict";

  function normalizeCode(value) {
    return String(value == null ? "" : value).replace(/[\r\n]+$/g, "").trim();
  }

  function findDuplicate(code, currentCollect, allCollects) {
    if (currentCollect && currentCollect.bultos.some(function (item) { return item.code === code; })) {
      return { scope: "current", collect: currentCollect };
    }
    var previous = (allCollects || []).find(function (collect) {
      return (!currentCollect || collect.id !== currentCollect.id) &&
        Array.isArray(collect.bultos) && collect.bultos.some(function (item) { return item.code === code; });
    });
    return previous ? { scope: "previous", collect: previous } : null;
  }

  function evaluateCode(raw, currentCollect, allCollects) {
    var code = normalizeCode(raw);
    if (!code) return { ok: false, reason: "empty", code: "" };
    var duplicate = findDuplicate(code, currentCollect, allCollects);
    if (duplicate) return { ok: false, reason: "duplicate", code: code, duplicate: duplicate };
    return { ok: true, code: code };
  }

  global.CC = global.CC || {};
  global.CC.Core = { normalizeCode: normalizeCode, findDuplicate: findDuplicate, evaluateCode: evaluateCode };
  if (typeof module !== "undefined" && module.exports) module.exports = global.CC.Core;
})(typeof window !== "undefined" ? window : globalThis);
