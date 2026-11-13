(function (global) {
  "use strict";

  var PREFERRED_FORMATS = [
    "code_128", "code_39", "code_93", "codabar", "ean_13", "ean_8", "itf", "upc_a", "upc_e",
    "qr_code", "data_matrix", "pdf417", "aztec"
  ];

  function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
  function delay(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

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
    this.reader = null;
    this.readerBusy = false;
    this.nativeBusy = false;
    this.lastNativeAt = 0;
    this.lastFallbackAt = 0;
    this.lastAccepted = "";
    this.lastAcceptedAt = 0;
    this.frameNumber = 0;
    this.deviceId = localStorage.getItem("cc_camera_id") || "";
    this.wakeLock = null;
    this.canTorch = false;
    this.torchOn = false;
    this.canFocus = false;
    this.rawCanvas = document.createElement("canvas");
    this.enhancedCanvas = document.createElement("canvas");
    this.fullCanvas = document.createElement("canvas");
    this.boundLoop = this.loop.bind(this);
  }

  Scanner.prototype.status = function (text, kind) {
    if (this.onStatus) this.onStatus(text, kind || "warning");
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

  Scanner.prototype.cameraConstraints = function (deviceId) {
    var video = {
      facingMode: { ideal: "environment" },
      width: { ideal: 2560, min: 1280 },
      height: { ideal: 1440, min: 720 },
      frameRate: { ideal: 30, max: 60 },
      aspectRatio: { ideal: 1.7777778 }
    };
    if (deviceId) {
      delete video.facingMode;
      video.deviceId = { exact: deviceId };
    }
    return { audio: false, video: video };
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
      try {
        this.stream = await navigator.mediaDevices.getUserMedia(this.cameraConstraints(selected));
      } catch (firstError) {
        if (!selected) throw firstError;
        this.deviceId = "";
        localStorage.removeItem("cc_camera_id");
        this.stream = await navigator.mediaDevices.getUserMedia(this.cameraConstraints(""));
      }
      this.track = this.stream.getVideoTracks()[0];
      this.video.srcObject = this.stream;
      await this.video.play();
      await this.configureTrack();
      await this.listCameras();
      this.detector = await this.createDetector();
      this.running = true;
      this.frameNumber = 0;
      this.lastAccepted = "";
      this.lastAcceptedAt = 0;
      await this.acquireWakeLock();
      var settings = this.track.getSettings ? this.track.getSettings() : {};
      var size = settings.width && settings.height ? settings.width + "×" + settings.height : "alta resolución";
      this.badge.textContent = "1D alta densidad · " + size;
      this.status("Cámara lista. Alineá el código completo dentro de la franja.", "warning");
      requestAnimationFrame(this.boundLoop);
    } catch (error) {
      await this.stop();
      this.shell.hidden = false;
      var name = error && error.name;
      if (name === "NotAllowedError" || name === "SecurityError") this.status("Chrome bloqueó la cámara. Abrí Configuración del sitio → Cámara → Permitir y reiniciá.", "error");
      else if (name === "NotReadableError" || name === "AbortError") this.status("La cámara está ocupada por otra app. Cerrala y tocá Reiniciar cámara.", "error");
      else if (name === "OverconstrainedError") this.status("La cámara no aceptó la configuración. Tocá Reiniciar cámara para usar un modo compatible.", "error");
      else if (!error || error.message !== "insecure-context") this.status("No se pudo iniciar la cámara trasera. Revisá el permiso y tocá Reiniciar cámara.", "error");
      throw error;
    }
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
    var cropHeight = Math.floor(videoHeight * 0.42);
    var sx = Math.floor((videoWidth - cropWidth) / 2);
    var sy = Math.floor((videoHeight - cropHeight) / 2);
    var targetWidth = clamp(cropWidth < 1700 ? 1900 : cropWidth, 1280, 2560);
    var targetHeight = Math.max(360, Math.round(cropHeight * targetWidth / cropWidth));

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
    enhanced.filter = "grayscale(1) contrast(1.75) brightness(1.08)";
    enhanced.drawImage(this.video, sx, sy, cropWidth, cropHeight, 0, 0, targetWidth, targetHeight);
    enhanced.filter = "none";

    var frames = [this.rawCanvas, this.enhancedCanvas];
    if (this.frameNumber % 5 === 0) {
      var fullWidth = clamp(videoWidth, 1280, 2200);
      var fullHeight = Math.round(videoHeight * fullWidth / videoWidth);
      this.fullCanvas.width = fullWidth;
      this.fullCanvas.height = fullHeight;
      var full = this.fullCanvas.getContext("2d", { willReadFrequently: true });
      full.filter = "grayscale(.75) contrast(1.3)";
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
        if (results && results.length && this.accept(results[0].rawValue, "cámara")) return true;
      }
    } catch (ignored) {}
    finally { this.nativeBusy = false; }
    return false;
  };

  Scanner.prototype.createFallbackReader = function () {
    if (this.reader || !("Html5Qrcode" in global)) return this.reader;
    try { this.reader = new Html5Qrcode("fallbackReader"); } catch (error) { this.reader = null; }
    return this.reader;
  };

  Scanner.prototype.detectFallback = async function (canvas) {
    if (this.readerBusy || !("Html5Qrcode" in global)) return false;
    var reader = this.createFallbackReader();
    if (!reader || !canvas.toBlob) return false;
    this.readerBusy = true;
    var self = this;
    try {
      var blob = await new Promise(function (resolve) { canvas.toBlob(resolve, "image/jpeg", 0.94); });
      if (!blob) return false;
      var file = new File([blob], "frame.jpg", { type: "image/jpeg", lastModified: Date.now() });
      var result = typeof reader.scanFileV2 === "function" ? await reader.scanFileV2(file, false) : await reader.scanFile(file, false);
      var value = result && (result.decodedText || result);
      return this.accept(value, "motor 1D");
    } catch (ignored) { return false; }
    finally {
      try { if (reader && typeof reader.clear === "function") await reader.clear(); } catch (ignoredClear) {}
      self.reader = null;
      self.readerBusy = false;
    }
  };

  Scanner.prototype.loop = async function (time) {
    if (!this.running) return;
    if (this.video.readyState >= 2 && !this.video.paused) {
      this.frameNumber += 1;
      var frames = this.prepareFrames();
      if (frames.length && time - this.lastNativeAt >= 130) {
        this.lastNativeAt = time;
        var found = await this.detectNative(frames);
        if (!found && time - this.lastFallbackAt >= 720) {
          this.lastFallbackAt = time;
          await this.detectFallback(this.enhancedCanvas);
        }
      }
    }
    if (this.running) requestAnimationFrame(this.boundLoop);
  };

  Scanner.prototype.acquireWakeLock = async function () {
    if (!("wakeLock" in navigator)) return;
    try { this.wakeLock = await navigator.wakeLock.request("screen"); } catch (ignored) {}
  };

  Scanner.prototype.stop = async function () {
    this.running = false;
    this.nativeBusy = false;
    this.readerBusy = false;
    if (this.reader) {
      try { await this.reader.clear(); } catch (ignored) {}
      this.reader = null;
    }
    if (this.stream) this.stream.getTracks().forEach(function (track) { track.stop(); });
    this.stream = null;
    this.track = null;
    this.video.pause();
    this.video.srcObject = null;
    if (this.wakeLock) {
      try { await this.wakeLock.release(); } catch (ignoredWake) {}
      this.wakeLock = null;
    }
    this.torchOn = false;
  };

  global.CC = global.CC || {};
  global.CC.Scanner = Scanner;
})(window);
