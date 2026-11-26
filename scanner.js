(function (global) {
  "use strict";

  var PREFERRED_FORMATS = [
    "code_128", "code_39", "code_93", "codabar", "ean_13", "ean_8", "itf", "upc_a", "upc_e",
    "qr_code", "data_matrix", "pdf417", "aztec"
  ];
  var ZXING_URLS = [
    "https://cdnjs.cloudflare.com/ajax/libs/html5-qrcode/2.3.8/html5-qrcode.min.js",
    "https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js"
  ];
  var zxingLoaderPromise = null;

  function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
  function delay(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

  function isAppleWebKit() {
    var ua = navigator.userAgent || "";
    return /iPad|iPhone|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  }

  function loadScript(url) {
    return new Promise(function (resolve, reject) {
      var existing = document.querySelector('script[data-cc-zxing="' + url + '"]');
      if (existing) {
        if ("Html5Qrcode" in global) resolve(true);
        else {
          existing.addEventListener("load", function () { resolve(true); }, { once: true });
          existing.addEventListener("error", reject, { once: true });
        }
        return;
      }
      var script = document.createElement("script");
      var timer = setTimeout(function () {
        script.remove();
        reject(new Error("zxing-timeout"));
      }, 9000);
      script.src = url;
      script.async = true;
      script.crossOrigin = "anonymous";
      script.referrerPolicy = "no-referrer";
      script.setAttribute("data-cc-zxing", url);
      script.onload = function () { clearTimeout(timer); resolve(true); };
      script.onerror = function () { clearTimeout(timer); script.remove(); reject(new Error("zxing-load")); };
      document.head.appendChild(script);
    });
  }

  function ensureZxing() {
    if ("Html5Qrcode" in global) return Promise.resolve(true);
    if (zxingLoaderPromise) return zxingLoaderPromise;
    zxingLoaderPromise = ZXING_URLS.reduce(function (attempt, url) {
      return attempt.catch(function () {
        return loadScript(url).then(function () {
          if (!("Html5Qrcode" in global)) throw new Error("zxing-unavailable");
          return true;
        });
      });
    }, Promise.reject(new Error("zxing-start"))).catch(function (error) {
      zxingLoaderPromise = null;
      throw error;
    });
    return zxingLoaderPromise;
  }

  function Scanner(options) {
    this.video = options.video;
    this.shell = options.shell;
    this.badge = options.badge;
    this.cameraSelect = options.cameraSelect;
    this.zoomRow = options.zoomRow;
    this.zoomRange = options.zoomRange;
    this.zoomValue = options.zoomValue;
    this.torchButton = options.torchButton;
    this.onCode = options.onCode;
    this.onStatus = options.onStatus;
    this.stream = null;
    this.track = null;
    this.running = false;
    this.detector = null;
    this.zxingReader = null;
    this.zxingBusy = false;
    this.nativeBusy = false;
    this.lastNativeAt = 0;
    this.lastZxingAt = 0;
    this.lastAccepted = "";
    this.lastAcceptedAt = 0;
    this.frameNumber = 0;
    this.zxingFrameIndex = 0;
    this.deviceId = localStorage.getItem("cc_camera_id") || "";
    this.wakeLock = null;
    this.canTorch = false;
    this.torchOn = false;
    this.canFocus = false;
    this.appleWebKit = isAppleWebKit();
    this.zxingReady = "Html5Qrcode" in global;
    this.zxingFailed = false;
    this.rawCanvas = document.createElement("canvas");
    this.enhancedCanvas = document.createElement("canvas");
    this.fullCanvas = document.createElement("canvas");
    this.video.setAttribute("playsinline", "");
    this.video.setAttribute("webkit-playsinline", "");
    this.video.muted = true;
    this.preloadZxing();
  }

  Scanner.prototype.status = function (text, kind) {
    if (this.onStatus) this.onStatus(text, kind || "warning");
  };

  Scanner.prototype.preloadZxing = function () {
    var self = this;
    return ensureZxing().then(function () {
      self.zxingReady = true;
      self.zxingFailed = false;
      return true;
    }).catch(function () {
      self.zxingReady = false;
      self.zxingFailed = true;
      return false;
    });
  };

  Scanner.prototype.createDetector = async function () {
    if (!("BarcodeDetector" in global)) return null;
    try {
      var supported = typeof BarcodeDetector.getSupportedFormats === "function" ? await BarcodeDetector.getSupportedFormats() : [];
      var formats = PREFERRED_FORMATS.filter(function (format) { return !supported.length || supported.indexOf(format) >= 0; });
      return formats.length ? new BarcodeDetector({ formats: formats }) : new BarcodeDetector();
    } catch (error) {
      try { return new BarcodeDetector(); } catch (ignored) { return null; }
    }
  };

  Scanner.prototype.cameraConstraints = function (deviceId, simple) {
    var video;
    if (simple) {
      video = { facingMode: { ideal: "environment" } };
    } else {
      video = {
        facingMode: { ideal: "environment" },
        width: { ideal: this.appleWebKit ? 1920 : 2560 },
        height: { ideal: this.appleWebKit ? 1080 : 1440 },
        frameRate: { ideal: 30 },
        aspectRatio: { ideal: 1.7777778 }
      };
    }
    if (deviceId) {
      delete video.facingMode;
      video.deviceId = { exact: deviceId };
    }
    return { audio: false, video: video };
  };

  Scanner.prototype.openCamera = async function (selected) {
    var attempts = [];
    if (selected) attempts.push(this.cameraConstraints(selected, false));
    attempts.push(this.cameraConstraints("", false));
    attempts.push(this.cameraConstraints("", true));
    var lastError = null;
    for (var i = 0; i < attempts.length; i += 1) {
      try { return await navigator.mediaDevices.getUserMedia(attempts[i]); }
      catch (error) { lastError = error; }
    }
    throw lastError || new Error("camera-unavailable");
  };

  Scanner.prototype.start = async function (requestedDeviceId) {
    await this.stop();
    this.shell.hidden = false;
    this.status("Iniciando cámara trasera…", "warning");
    if (!global.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.status("La cámara necesita abrirse desde la URL HTTPS de GitHub Pages.", "error");
      throw new Error("insecure-context");
    }
    try {
      var selected = requestedDeviceId !== undefined ? requestedDeviceId : this.deviceId;
      this.stream = await this.openCamera(selected);
      this.track = this.stream.getVideoTracks()[0];
      var activeId = this.track && this.track.getSettings ? this.track.getSettings().deviceId : "";
      if (selected && activeId && selected !== activeId) {
        this.deviceId = "";
        localStorage.removeItem("cc_camera_id");
      }
      this.video.srcObject = this.stream;
      await this.video.play();
      await this.configureTrack();
      await this.listCameras();
      this.detector = await this.createDetector();
      this.running = true;
      this.frameNumber = 0;
      this.lastNativeAt = 0;
      this.lastZxingAt = 0;
      this.lastAccepted = "";
      this.lastAcceptedAt = 0;
      await this.acquireWakeLock();
      var settings = this.track.getSettings ? this.track.getSettings() : {};
      var size = settings.width && settings.height ? settings.width + "×" + settings.height : "alta resolución";
      this.updateEngineBadge(size);
      if (!this.detector && !this.zxingReady) {
        this.status("Cámara lista. Cargando ZXing para Safari/iPhone…", "warning");
        var loaded = await this.preloadZxing();
        if (!this.running) return;
        this.updateEngineBadge(size);
        if (!loaded) this.status("No se pudo cargar ZXing. Revisá la conexión o ingresá el código manualmente.", "error");
        else this.status("ZXing activo. Alineá el código y tocá Leer código ahora.", "warning");
      } else {
        this.status(this.detector ? "Cámara lista. Alineá el código y tocá Leer código ahora." : "ZXing activo para Safari/iPhone. Alineá el código y tocá Leer código ahora.", "warning");
      }
    } catch (error) {
      await this.stop();
      this.shell.hidden = false;
      var name = error && error.name;
      if (name === "NotAllowedError" || name === "SecurityError") this.status("Safari/Chrome bloqueó la cámara. En ajustes del sitio, elegí Cámara → Permitir y recargá.", "error");
      else if (name === "NotReadableError" || name === "AbortError") this.status("La cámara está ocupada por otra app. Cerrala y tocá Reiniciar cámara.", "error");
      else if (name === "OverconstrainedError") this.status("La cámara no aceptó la configuración. Tocá Reiniciar cámara para usar un modo compatible.", "error");
      else if (!error || error.message !== "insecure-context") this.status("No se pudo iniciar la cámara trasera. Revisá el permiso y tocá Reiniciar cámara.", "error");
      throw error;
    }
  };

  Scanner.prototype.updateEngineBadge = function (size) {
    var engine = this.detector ? "nativo + ZXing" : (this.zxingReady ? "ZXing Safari/iPhone" : "cargando ZXing");
    this.badge.textContent = "En espera · " + size + " · " + engine;
  };

  Scanner.prototype.configureTrack = async function () {
    if (!this.track) return;
    var caps = this.track.getCapabilities ? this.track.getCapabilities() : {};
    var advanced = {};
    if (caps.focusMode && caps.focusMode.indexOf("continuous") >= 0) advanced.focusMode = "continuous";
    if (caps.exposureMode && caps.exposureMode.indexOf("continuous") >= 0) advanced.exposureMode = "continuous";
    if (caps.whiteBalanceMode && caps.whiteBalanceMode.indexOf("continuous") >= 0) advanced.whiteBalanceMode = "continuous";
    this.canFocus = !!(caps.focusMode && (caps.focusMode.indexOf("single-shot") >= 0 || caps.focusMode.indexOf("continuous") >= 0));
    if (Object.keys(advanced).length) {
      try { await this.track.applyConstraints({ advanced: [advanced] }); } catch (ignored) {}
    }
    if (caps.zoom && Number.isFinite(caps.zoom.min) && Number.isFinite(caps.zoom.max) && caps.zoom.max > caps.zoom.min) {
      this.zoomRange.min = String(caps.zoom.min);
      this.zoomRange.max = String(caps.zoom.max);
      this.zoomRange.step = String(caps.zoom.step || 0.1);
      var settings = this.track.getSettings ? this.track.getSettings() : {};
      var current = clamp(settings.zoom || caps.zoom.min, caps.zoom.min, caps.zoom.max);
      this.zoomRange.value = String(current);
      this.zoomValue.textContent = current.toFixed(1) + "×";
      this.zoomRow.hidden = false;
    } else this.zoomRow.hidden = true;
    this.canTorch = !!caps.torch;
    this.torchButton.hidden = !this.canTorch;
    this.torchOn = false;
    this.torchButton.textContent = "Encender linterna";
  };

  Scanner.prototype.listCameras = async function () {
    var devices = await navigator.mediaDevices.enumerateDevices();
    var cameras = devices.filter(function (device) { return device.kind === "videoinput"; });
    var current = this.track && this.track.getSettings ? this.track.getSettings().deviceId : "";
    var self = this;
    this.cameraSelect.innerHTML = "";
    cameras.forEach(function (camera, index) {
      var option = document.createElement("option");
      option.value = camera.deviceId;
      option.textContent = camera.label || "Cámara " + (index + 1);
      option.selected = camera.deviceId === current;
      self.cameraSelect.appendChild(option);
    });
    if (current) {
      this.deviceId = current;
      localStorage.setItem("cc_camera_id", current);
    }
  };

  Scanner.prototype.applyZoom = async function (value) {
    if (!this.track) return;
    var zoom = Number(value);
    try {
      await this.track.applyConstraints({ advanced: [{ zoom: zoom }] });
      this.zoomValue.textContent = zoom.toFixed(1) + "×";
    } catch (ignored) {}
  };

  Scanner.prototype.toggleTorch = async function () {
    if (!this.track || !this.canTorch) return;
    this.torchOn = !this.torchOn;
    try {
      await this.track.applyConstraints({ advanced: [{ torch: this.torchOn }] });
      this.torchButton.textContent = this.torchOn ? "Apagar linterna" : "Encender linterna";
    } catch (error) {
      this.torchOn = false;
      this.torchButton.textContent = "Linterna no disponible";
    }
  };

  Scanner.prototype.refocus = async function () {
    if (!this.track || !this.canFocus) {
      this.status("Mové el celular unos centímetros para ayudar al enfoque automático.", "warning");
      return;
    }
    var caps = this.track.getCapabilities ? this.track.getCapabilities() : {};
    try {
      if (caps.focusMode.indexOf("single-shot") >= 0) {
        await this.track.applyConstraints({ advanced: [{ focusMode: "single-shot" }] });
        await delay(280);
      }
      if (caps.focusMode.indexOf("continuous") >= 0) await this.track.applyConstraints({ advanced: [{ focusMode: "continuous" }] });
      this.status("Reenfoque solicitado. Mantené el código completo y sin reflejos.", "warning");
    } catch (error) {
      this.status("Mantené el celular quieto un instante para que enfoque.", "warning");
    }
  };

  Scanner.prototype.prepareFrames = function () {
    var videoWidth = this.video.videoWidth;
    var videoHeight = this.video.videoHeight;
    if (!videoWidth || !videoHeight) return [];
    var cropWidth = Math.floor(videoWidth * 0.96);
    var cropHeight = Math.floor(videoHeight * (this.appleWebKit ? 0.48 : 0.42));
    var sx = Math.floor((videoWidth - cropWidth) / 2);
    var sy = Math.floor((videoHeight - cropHeight) / 2);
    var maximum = this.appleWebKit ? 1700 : 2560;
    var targetWidth = clamp(cropWidth < 1500 ? 1600 : cropWidth, 1100, maximum);
    var targetHeight = Math.max(340, Math.round(cropHeight * targetWidth / cropWidth));

    this.rawCanvas.width = targetWidth;
    this.rawCanvas.height = targetHeight;
    var raw = this.rawCanvas.getContext("2d", { willReadFrequently: true });
    raw.imageSmoothingEnabled = true;
    raw.imageSmoothingQuality = "high";
    raw.filter = "none";
    raw.drawImage(this.video, sx, sy, cropWidth, cropHeight, 0, 0, targetWidth, targetHeight);

    this.enhancedCanvas.width = targetWidth;
    this.enhancedCanvas.height = targetHeight;
    var enhanced = this.enhancedCanvas.getContext("2d", { willReadFrequently: true });
    enhanced.imageSmoothingEnabled = true;
    enhanced.imageSmoothingQuality = "high";
    enhanced.filter = "grayscale(1) contrast(1.72) brightness(1.06)";
    enhanced.drawImage(this.video, sx, sy, cropWidth, cropHeight, 0, 0, targetWidth, targetHeight);
    enhanced.filter = "none";

    var frames = [this.rawCanvas, this.enhancedCanvas];
    if (this.frameNumber % 7 === 0) {
      var fullWidth = clamp(videoWidth, 1100, this.appleWebKit ? 1500 : 2200);
      var fullHeight = Math.round(videoHeight * fullWidth / videoWidth);
      this.fullCanvas.width = fullWidth;
      this.fullCanvas.height = fullHeight;
      var full = this.fullCanvas.getContext("2d", { willReadFrequently: true });
      full.filter = "grayscale(.72) contrast(1.28)";
      full.drawImage(this.video, 0, 0, videoWidth, videoHeight, 0, 0, fullWidth, fullHeight);
      full.filter = "none";
      frames.push(this.fullCanvas);
    }
    return frames;
  };

  Scanner.prototype.accept = function (value, source) {
    var code = String(value == null ? "" : value).trim();
    if (!code) return false;
    var now = Date.now();
    if (code === this.lastAccepted && now - this.lastAcceptedAt < 2800) return false;
    this.lastAccepted = code;
    this.lastAcceptedAt = now;
    this.badge.textContent = "Leído por " + source;
    this.onCode(code);
    return true;
  };

  Scanner.prototype.detectNative = async function (frames) {
    if (!this.detector || this.nativeBusy) return false;
    this.nativeBusy = true;
    try {
      for (var i = 0; i < frames.length; i += 1) {
        var results = await this.detector.detect(frames[i]);
        if (results && results.length && this.accept(results[0].rawValue, "cámara nativa")) return true;
      }
    } catch (ignored) {}
    finally { this.nativeBusy = false; }
    return false;
  };

  Scanner.prototype.zxingFormats = function () {
    var formats = global.Html5QrcodeSupportedFormats;
    if (!formats) return [];
    return [
      formats.CODE_128, formats.CODE_39, formats.CODE_93, formats.CODABAR,
      formats.EAN_13, formats.EAN_8, formats.ITF, formats.UPC_A, formats.UPC_E,
      formats.QR_CODE, formats.DATA_MATRIX, formats.PDF_417, formats.AZTEC
    ].filter(function (format) { return format !== undefined && format !== null; });
  };

  Scanner.prototype.createZxingReader = function () {
    if (this.zxingReader || !("Html5Qrcode" in global)) return this.zxingReader;
    try {
      var formats = this.zxingFormats();
      var config = { useBarCodeDetectorIfSupported: false };
      if (formats.length) config.formatsToSupport = formats;
      this.zxingReader = new Html5Qrcode("zxingReaderHost", config, false);
    } catch (error) { this.zxingReader = null; }
    return this.zxingReader;
  };

  Scanner.prototype.canvasFile = function (canvas) {
    return new Promise(function (resolve) {
      if (!canvas || !canvas.toBlob) { resolve(null); return; }
      canvas.toBlob(function (blob) {
        if (!blob) { resolve(null); return; }
        resolve(new File([blob], "frame.jpg", { type: "image/jpeg", lastModified: Date.now() }));
      }, "image/jpeg", 0.95);
    });
  };

  Scanner.prototype.detectZxing = async function (frames) {
    if (this.zxingBusy || !this.zxingReady || !("Html5Qrcode" in global) || !frames.length) return false;
    var reader = this.createZxingReader();
    if (!reader) return false;
    this.zxingBusy = true;
    try {
      for (var i = 0; i < frames.length; i += 1) {
        var file = await this.canvasFile(frames[i]);
        if (!file || !this.running) continue;
        try {
          var result = typeof reader.scanFileV2 === "function" ? await reader.scanFileV2(file, false) : await reader.scanFile(file, false);
          var value = result && (result.decodedText || result.text || (typeof result.getText === "function" && result.getText()) || result);
          if (this.accept(value, "ZXing")) return true;
        } catch (ignoredFrame) {}
      }
      return false;
    } finally { this.zxingBusy = false; }
  };

  Scanner.prototype.captureOnce = async function () {
    if (!this.running || !this.track || this.video.readyState < 2) {
      this.status("La cámara todavía no está lista. Esperá un instante y volvé a tocar Leer código ahora.", "warning");
      return false;
    }
    if (this.nativeBusy || this.zxingBusy) return false;
    this.status("Leyendo la imagen actual…", "warning");
    var frames = this.prepareFrames();
    if (!frames.length) {
      this.status("No se pudo capturar la imagen. Volvé a tocar Leer código ahora.", "error");
      return false;
    }
    var found = await this.detectNative(frames);
    if (!found && !this.zxingReady) {
      this.status("Cargando ZXing para leer el código…", "warning");
      await this.preloadZxing();
    }
    if (!found) found = await this.detectZxing(frames);
    if (!found) this.status("No se detectó un código. Ajustá distancia/enfoque y tocá Leer código ahora nuevamente.", "error");
    return found;
  };

  Scanner.prototype.acquireWakeLock = async function () {
    if (!("wakeLock" in navigator)) return;
    try { this.wakeLock = await navigator.wakeLock.request("screen"); } catch (ignored) {}
  };

  Scanner.prototype.stop = async function () {
    this.running = false;
    this.nativeBusy = false;
    this.zxingBusy = false;
    if (this.zxingReader) {
      try { await this.zxingReader.clear(); } catch (ignored) {}
      this.zxingReader = null;
    }
    if (this.stream) this.stream.getTracks().forEach(function (track) { track.stop(); });
    this.stream = null;
    this.track = null;
    this.detector = null;
    this.video.pause();
    this.video.srcObject = null;
    if (this.wakeLock) {
      try { await this.wakeLock.release(); } catch (ignoredWake) {}
      this.wakeLock = null;
    }
    this.torchOn = false;
  };

  Scanner.ensureZxing = ensureZxing;
  Scanner.isAppleWebKit = isAppleWebKit;
  global.CC = global.CC || {};
  global.CC.Scanner = Scanner;
})(window);
