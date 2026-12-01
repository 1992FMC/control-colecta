"use strict";
var CACHE = "control-colecta-v8.0.0";
var SHELL = ["./", "./index.html", "./styles.css?v=8.0.0", "./core.js?v=8.0.0", "./scanner.js?v=8.0.0", "./app.js?v=8.0.0", "./manifest.webmanifest", "./icons/icon-192.png", "./icons/icon-512.png"];

self.addEventListener("install", function (event) {
  event.waitUntil(caches.open(CACHE).then(function (cache) { return cache.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (event) {
  event.waitUntil(caches.keys().then(function (keys) { return Promise.all(keys.filter(function (key) { return key !== CACHE; }).map(function (key) { return caches.delete(key); })); }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (event) {
  if (event.request.method !== "GET") return;
  var url = new URL(event.request.url);
  if (event.request.mode === "navigate") {
    event.respondWith(fetch(event.request).then(function (response) { var copy = response.clone(); caches.open(CACHE).then(function (cache) { cache.put("./index.html", copy); }); return response; }).catch(function () { return caches.match("./index.html"); }));
    return;
  }
  if (url.origin === self.location.origin) {
    event.respondWith(caches.match(event.request).then(function (cached) {
      var network = fetch(event.request).then(function (response) { if (response && response.ok) caches.open(CACHE).then(function (cache) { cache.put(event.request, response.clone()); }); return response; });
      return cached || network;
    }));
    return;
  }
  event.respondWith(caches.match(event.request).then(function (cached) { return cached || fetch(event.request).then(function (response) { caches.open(CACHE).then(function (cache) { cache.put(event.request, response.clone()); }); return response; }); }));
});
