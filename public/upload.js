(() => {
  "use strict";

  const section = document.getElementById("share");
  const form = document.getElementById("upload-form");
  const dropzone = document.getElementById("dropzone");
  const photoInput = document.getElementById("photo-input");
  const videoInput = document.getElementById("video-input");
  const pickPhotosBtn = document.getElementById("pick-photos");
  const pickVideosBtn = document.getElementById("pick-videos");
  const fileListEl = document.getElementById("file-list");
  const guestNameInput = document.getElementById("guest-name");
  const messageEl = document.getElementById("upload-message");
  const submitBtn = document.getElementById("upload-submit");
  const turnstileContainer = document.getElementById("turnstile-container");
  const successPanel = document.getElementById("upload-success");
  const uploadMoreBtn = document.getElementById("upload-more");
  const firefoxTip = document.getElementById("firefox-tip");
  const openInChrome = document.getElementById("open-in-chrome");

  if (!section || !form || !dropzone || !photoInput || !videoInput || !fileListEl || !submitBtn) return;

  const IMAGE_TYPES = {
    "image/jpeg": true,
    "image/png": true,
    "image/webp": true,
    "image/heic": true,
    "image/heif": true,
    "image/gif": true,
    "image/avif": true,
  };
  const VIDEO_TYPES = {
    "video/mp4": true,
    "video/quicktime": true,
    "video/webm": true,
  };
  const TYPE_ALIASES = {
    "image/jpg": "image/jpeg",
    "image/pjpeg": "image/jpeg",
    "video/x-m4v": "video/mp4",
    "video/m4v": "video/mp4",
  };
  const EXTENSION_TO_TYPE = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    heic: "image/heic",
    heif: "image/heif",
    gif: "image/gif",
    avif: "image/avif",
    mp4: "video/mp4",
    m4v: "video/mp4",
    mov: "video/quicktime",
    webm: "video/webm",
  };
  const PREVIEW_EDGE = 1600;
  const PREVIEW_QUALITY = 0.84;
  const VIDEO_METADATA_TIMEOUT_MS = 8000;
  const USER_AGENT = navigator.userAgent || "";
  const IS_ANDROID = /Android/i.test(USER_AGENT);
  const IS_ANDROID_FIREFOX = IS_ANDROID && /Firefox\//i.test(USER_AGENT);

  const IMAGE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="m4.5 17 4.7-4.6 3.4 3.2 2.3-2.1 4.6 4"/></svg>';
  const VIDEO_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5.5" width="13" height="13" rx="2.5"/><path d="m16 10.2 4.5-2.7v9l-4.5-2.7z"/></svg>';

  let config = null;
  let queue = [];
  let uploading = false;
  let uploadButtonText = "";
  let lastRenderAt = 0;
  let renderTimer = null;

  let turnstileReady = false;
  let turnstileWidgetId = null;
  let turnstileToken = null;
  let turnstileWaiters = [];
  let turnstileLoading = null;

  function canonicalType(file) {
    let type = String(file.type || "").trim().toLowerCase();
    if (TYPE_ALIASES[type]) type = TYPE_ALIASES[type];
    if (IMAGE_TYPES[type]) return { kind: "image", type };
    if (VIDEO_TYPES[type]) return { kind: "video", type };

    const name = String(file.name || "");
    const dot = name.lastIndexOf(".");
    const ext = dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
    const fromExt = EXTENSION_TO_TYPE[ext];
    if (fromExt && IMAGE_TYPES[fromExt]) return { kind: "image", type: fromExt };
    if (fromExt && VIDEO_TYPES[fromExt]) return { kind: "video", type: fromExt };
    return null;
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
    if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    if (bytes >= 1024 * 1024) {
      const mb = bytes / (1024 * 1024);
      return `${mb >= 10 ? mb.toFixed(0) : mb.toFixed(1)} MB`;
    }
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  function formatDuration(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return "";
    const total = Math.round(seconds);
    const minutes = Math.floor(total / 60);
    const secs = total % 60;
    return `${minutes}:${String(secs).padStart(2, "0")}`;
  }

  function setMessage(text, kind) {
    if (!messageEl) return;
    messageEl.textContent = text || "";
    messageEl.classList.toggle("is-error", kind === "error");
    messageEl.classList.toggle("is-success", kind === "success");
  }

  function clearMessage() {
    setMessage("", "");
  }

  // ---------------------------------------------------------------------------
  // Turnstile
  // ---------------------------------------------------------------------------
  function loadTurnstileScript() {
    if (window.turnstile) return Promise.resolve();
    if (turnstileLoading) return turnstileLoading;

    turnstileLoading = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.defer = true;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error("Could not load verification."));
      document.head.appendChild(script);
    });
    return turnstileLoading;
  }

  function settleTurnstileWaiters(error, token) {
    const waiters = turnstileWaiters.splice(0);
    for (const waiter of waiters) {
      clearTimeout(waiter.timer);
      if (error) waiter.reject(error);
      else waiter.resolve(token);
    }
  }

  function renderTurnstile() {
    if (!window.turnstile || !turnstileContainer) return;

    turnstileWidgetId = window.turnstile.render(turnstileContainer, {
      sitekey: config.turnstileSiteKey,
      action: "guest_upload",
      size: "flexible",
      theme: "light",
      callback: (token) => {
        turnstileToken = token;
        settleTurnstileWaiters(null, token);
      },
      "expired-callback": () => {
        turnstileToken = null;
        if (turnstileWaiters.length > 0 && turnstileWidgetId != null) {
          try {
            window.turnstile.reset(turnstileWidgetId);
          } catch {
            // Ignore reset failures; the timeout below will reject waiters.
          }
        }
      },
      "timeout-callback": () => {
        turnstileToken = null;
      },
      "error-callback": () => {
        turnstileToken = null;
        settleTurnstileWaiters(
          new Error("Verification failed. Please refresh the page and try again."),
        );
      },
    });
    fitTurnstile();
  }

  function fitTurnstile() {
    if (!turnstileContainer) return;
    const widget = turnstileContainer.firstElementChild;
    if (!widget) return;

    const available = turnstileContainer.clientWidth;
    if (available > 0 && available < 300) {
      const scale = available / 300;
      const naturalHeight = widget.offsetHeight || 65;
      widget.style.transformOrigin = "top left";
      widget.style.transform = `scale(${scale})`;
      turnstileContainer.style.height = `${Math.ceil(naturalHeight * scale)}px`;
      turnstileContainer.style.justifyContent = "flex-start";
    } else {
      widget.style.transform = "";
      widget.style.transformOrigin = "";
      turnstileContainer.style.height = "";
      turnstileContainer.style.justifyContent = "";
    }
  }

  function resetTurnstile() {
    turnstileToken = null;
    if (turnstileReady && turnstileWidgetId != null && window.turnstile) {
      try {
        window.turnstile.reset(turnstileWidgetId);
      } catch {
        // The widget will be retried on the next click or re-render.
      }
    }
  }

  function getTurnstileToken() {
    if (turnstileToken) {
      const token = turnstileToken;
      turnstileToken = null;
      return Promise.resolve(token);
    }
    if (!turnstileReady || !window.turnstile) {
      return Promise.reject(
        new Error("Verification is still loading. Please try again in a moment."),
      );
    }

    return new Promise((resolve, reject) => {
      const waiter = { resolve, reject, timer: null };
      waiter.timer = setTimeout(() => {
        const index = turnstileWaiters.indexOf(waiter);
        if (index >= 0) turnstileWaiters.splice(index, 1);
        if (turnstileWidgetId != null) {
          try {
            window.turnstile.reset(turnstileWidgetId);
          } catch {
            // Ignore; the user can retry.
          }
        }
        reject(new Error("Verification is taking too long. Please try again."));
      }, 30000);
      turnstileWaiters.push(waiter);
    });
  }

  // ---------------------------------------------------------------------------
  // File preparation (previews and duration checks run in the browser)
  // ---------------------------------------------------------------------------
  function makeImagePreview(file) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const image = new Image();
      let settled = false;

      const finish = (value) => {
        if (settled) return;
        settled = true;
        URL.revokeObjectURL(url);
        resolve(value);
      };

      image.onload = () => {
        try {
          const width = image.naturalWidth || image.width;
          const height = image.naturalHeight || image.height;
          if (!width || !height) {
            finish(null);
            return;
          }
          const scale = Math.min(1, PREVIEW_EDGE / Math.max(width, height));
          const targetWidth = Math.max(1, Math.round(width * scale));
          const targetHeight = Math.max(1, Math.round(height * scale));
          const canvas = document.createElement("canvas");
          canvas.width = targetWidth;
          canvas.height = targetHeight;
          const context = canvas.getContext("2d");
          if (!context) {
            finish(null);
            return;
          }
          context.fillStyle = "#ffffff";
          context.fillRect(0, 0, targetWidth, targetHeight);
          context.imageSmoothingEnabled = true;
          context.imageSmoothingQuality = "high";
          context.drawImage(image, 0, 0, targetWidth, targetHeight);
          canvas.toBlob(
            (blob) => finish(blob && blob.type === "image/jpeg" ? blob : null),
            "image/jpeg",
            PREVIEW_QUALITY,
          );
        } catch {
          finish(null);
        }
      };
      image.onerror = () => finish(null);
      image.decoding = "async";
      image.src = url;
    });
  }

  function getVideoDuration(file) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const video = document.createElement("video");
      let settled = false;

      const finish = (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        video.onloadedmetadata = null;
        video.onerror = null;
        video.removeAttribute("src");
        try {
          video.load();
        } catch {
          // Ignore cleanup errors.
        }
        URL.revokeObjectURL(url);
        resolve(value);
      };

      const timer = setTimeout(() => finish(null), VIDEO_METADATA_TIMEOUT_MS);
      video.preload = "metadata";
      video.muted = true;
      video.playsInline = true;
      video.onloadedmetadata = () => {
        const duration = Number(video.duration);
        finish(Number.isFinite(duration) && duration > 0 ? duration : null);
      };
      video.onerror = () => finish(null);
      video.src = url;
    });
  }

  function prepareItem(item) {
    const limits = config.limits;
    const resolved = canonicalType(item.file);
    if (!resolved) {
      item.status = "invalid";
      item.error = "This file type isn't supported.";
      updateUi();
      return;
    }

    item.kind = resolved.kind;
    item.type = resolved.type;

    if (!Number.isFinite(item.size) || item.size <= 0) {
      item.status = "invalid";
      item.error = "This file is empty.";
      updateUi();
      return;
    }

    const maxBytes = item.kind === "video" ? limits.maxVideoBytes : limits.maxImageBytes;
    if (item.size > maxBytes) {
      item.status = "invalid";
      item.error =
        item.kind === "video"
          ? "Videos must be 500 MB or smaller."
          : "Photos must be 50 MB or smaller.";
      updateUi();
      return;
    }

    if (item.kind === "video") {
      const existingVideos = queue.filter(
        (other) => other !== item && other.kind === "video" && other.status !== "invalid",
      ).length;
      if (existingVideos >= limits.maxVideos) {
        item.kind = "video";
        item.status = "invalid";
        item.error = `You can upload up to ${limits.maxVideos} videos at once.`;
        updateUi();
        return;
      }

      getVideoDuration(item.file).then((duration) => {
        if (!queue.includes(item)) return;
        if (duration && duration > limits.maxVideoDurationSeconds) {
          item.status = "invalid";
          item.error = "Videos must be 2 minutes or shorter.";
        } else {
          item.durationSeconds = duration;
          item.status = "ready";
        }
        updateUi();
      });
      updateUi();
      return;
    }

    // Images: generate a small gallery preview, but upload the original untouched.
    makeImagePreview(item.file).then((blob) => {
      if (!queue.includes(item)) return;
      if (blob && blob.size > 0 && blob.size <= limits.maxPreviewBytes) {
        item.previewBlob = blob;
        item.thumbUrl = URL.createObjectURL(blob);
      }
      item.status = "ready";
      updateUi();
    });
    updateUi();
  }

  function addFiles(fileList) {
    if (uploading || !config) return;
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    const existingKeys = new Set(queue.map((item) => item.key));
    let skippedForLimit = 0;

    for (const file of files) {
      if (queue.length >= config.limits.maxFiles) {
        skippedForLimit += 1;
        continue;
      }
      const key = `${file.name}:${file.size}:${file.lastModified}`;
      if (existingKeys.has(key)) continue;
      existingKeys.add(key);

      const item = {
        key,
        file,
        name: file.name || "upload",
        size: file.size,
        kind: null,
        type: null,
        status: "preparing",
        error: null,
        progress: 0,
        previewBlob: null,
        thumbUrl: null,
        durationSeconds: null,
      };
      queue.push(item);
      prepareItem(item);
    }

    if (skippedForLimit > 0) {
      setMessage(`You can add up to ${config.limits.maxFiles} files at once.`, "error");
    } else if (queue.some((item) => item.status !== "invalid")) {
      clearMessage();
    }
    updateUi();
  }

  function removeItem(item) {
    if (uploading) return;
    const index = queue.indexOf(item);
    if (index < 0) return;
    if (item.thumbUrl) URL.revokeObjectURL(item.thumbUrl);
    queue.splice(index, 1);
    if (queue.length === 0) clearMessage();
    updateUi();
  }

  // ---------------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------------
  function statusText(item) {
    switch (item.status) {
      case "preparing":
        return "Preparing…";
      case "ready":
        return "Ready";
      case "invalid":
        return item.error || "Can't upload this file.";
      case "uploading":
        return `Uploading… ${Math.round(item.progress * 100)}%`;
      case "uploaded":
        return "Uploaded";
      case "failed":
        return item.error || "Upload failed. Please try again.";
      default:
        return "";
    }
  }

  function renderQueue() {
    fileListEl.replaceChildren();
    if (queue.length === 0) {
      fileListEl.hidden = true;
      return;
    }
    fileListEl.hidden = false;

    for (const item of queue) {
      const li = document.createElement("li");
      li.className = `file-item is-${item.status}`;
      li.dataset.key = item.key;

      const thumb = document.createElement("div");
      thumb.className = "file-item__thumb";
      if (item.thumbUrl) {
        const img = document.createElement("img");
        img.src = item.thumbUrl;
        img.alt = "";
        thumb.appendChild(img);
      } else {
        thumb.innerHTML = item.kind === "video" ? VIDEO_ICON : IMAGE_ICON;
      }

      const body = document.createElement("div");
      body.className = "file-item__body";

      const nameEl = document.createElement("div");
      nameEl.className = "file-item__name";
      nameEl.textContent = item.name;
      nameEl.title = item.name;

      const metaEl = document.createElement("div");
      metaEl.className = "file-item__meta";
      const kindLabel = item.kind === "video" ? "Video" : item.kind === "image" ? "Photo" : "File";
      metaEl.textContent = [
        kindLabel,
        formatBytes(item.size),
        item.kind === "video" && item.durationSeconds ? formatDuration(item.durationSeconds) : "",
      ]
        .filter(Boolean)
        .join(" · ");

      const statusEl = document.createElement("div");
      statusEl.className = "file-item__status";
      statusEl.textContent = statusText(item);

      body.append(nameEl, metaEl, statusEl);

      if (item.status === "uploading" || item.status === "uploaded") {
        const progress = document.createElement("div");
        progress.className = "file-item__progress";
        progress.setAttribute("role", "progressbar");
        progress.setAttribute("aria-label", `Upload progress for ${item.name}`);
        progress.setAttribute("aria-valuemin", "0");
        progress.setAttribute("aria-valuemax", "100");
        progress.setAttribute("aria-valuenow", String(Math.round(item.progress * 100)));
        const bar = document.createElement("span");
        bar.style.width = `${Math.round(item.progress * 100)}%`;
        progress.appendChild(bar);
        body.appendChild(progress);
      }

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "file-item__remove";
      remove.dataset.action = "remove";
      remove.setAttribute("aria-label", `Remove ${item.name}`);
      remove.textContent = "×";
      remove.disabled = uploading || item.status === "uploading" || item.status === "uploaded";

      li.append(thumb, body, remove);
      fileListEl.appendChild(li);
    }
  }

  function updateUi() {
    renderQueue();

    const hasPreparing = queue.some((item) => item.status === "preparing");
    const actionable = queue.filter((item) => item.status === "ready" || item.status === "failed");
    const hasFailed = queue.some((item) => item.status === "failed");

    dropzone.classList.toggle("is-disabled", uploading);
    photoInput.disabled = uploading;
    videoInput.disabled = uploading;
    if (pickPhotosBtn) pickPhotosBtn.disabled = uploading;
    if (pickVideosBtn) pickVideosBtn.disabled = uploading;
    if (guestNameInput) guestNameInput.disabled = uploading;
    form.setAttribute("aria-busy", uploading ? "true" : "false");

    submitBtn.disabled = uploading || hasPreparing || actionable.length === 0 || !turnstileReady;
    if (uploading) {
      submitBtn.textContent = uploadButtonText || "Uploading…";
    } else if (hasFailed) {
      submitBtn.textContent = "Retry upload";
    } else if (actionable.length > 0) {
      submitBtn.textContent =
        actionable.length === 1 ? "Upload 1 file" : `Upload ${actionable.length} files`;
    } else {
      submitBtn.textContent = "Upload photos & videos";
    }
  }

  function scheduleRender() {
    if (!uploading) {
      updateUi();
      return;
    }
    const now = Date.now();
    if (now - lastRenderAt >= 120) {
      lastRenderAt = now;
      renderQueue();
      return;
    }
    if (!renderTimer) {
      renderTimer = setTimeout(() => {
        renderTimer = null;
        lastRenderAt = Date.now();
        renderQueue();
      }, 120);
    }
  }

  // ---------------------------------------------------------------------------
  // Uploading
  // ---------------------------------------------------------------------------
  function xhrPut(url, body, headers, onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", url, true);
      for (const [name, value] of Object.entries(headers || {})) {
        xhr.setRequestHeader(name, value);
      }
      xhr.timeout = 30 * 60 * 1000;

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          onProgress(Math.min(1, event.loaded / event.total));
        }
      };
      xhr.onload = () => {
        let data = {};
        try {
          data = xhr.responseText ? JSON.parse(xhr.responseText) : {};
        } catch {
          data = {};
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          onProgress(1);
          resolve(data);
          return;
        }
        const message =
          xhr.status === 429
            ? data.error || "This upload is moving too quickly. Please wait a moment and try again."
            : data.error || `Upload failed (${xhr.status}). Please try again.`;
        const error = new Error(message);
        error.status = xhr.status;
        reject(error);
      };
      xhr.onerror = () => {
        reject(new Error("The upload was interrupted. Check your connection and try again."));
      };
      xhr.ontimeout = () => {
        reject(new Error("The upload timed out. Please try again."));
      };
      xhr.onabort = () => {
        reject(new Error("The upload was canceled."));
      };
      xhr.send(body);
    });
  }

  function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function uploadPartWithRetry(ticket, partNumber, blob, onProgress) {
    const url = `/api/uploads/part?id=${encodeURIComponent(ticket.id)}&part=${partNumber}`;
    const headers = {
      "Content-Type": "application/octet-stream",
      "X-Upload-Token": ticket.uploadToken,
    };
    let lastError;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const data = await xhrPut(url, blob, headers, onProgress);
        if (!data || !Number.isInteger(data.partNumber) || typeof data.etag !== "string") {
          throw new Error("The server returned an unexpected upload response. Please try again.");
        }
        return data;
      } catch (err) {
        lastError = err;
        const retryable =
          err.status === undefined || err.status === 429 || (err.status >= 500 && err.status < 600);
        if (!retryable || attempt === 2) break;
        await wait(err.status === 429 ? 2000 : 800 * (attempt + 1));
        onProgress(0);
      }
    }
    throw lastError || new Error("Upload failed. Please try again.");
  }

  function uploadPreviewImage(ticket, blob, onProgress) {
    const url = `/api/uploads/preview?id=${encodeURIComponent(ticket.id)}`;
    return xhrPut(
      url,
      blob,
      { "Content-Type": "image/jpeg", "X-Upload-Token": ticket.uploadToken },
      onProgress,
    );
  }

  function showSuccess() {
    for (const item of queue) {
      if (item.thumbUrl) URL.revokeObjectURL(item.thumbUrl);
    }
    queue = [];
    clearMessage();
    form.reset();
    form.hidden = true;
    successPanel.hidden = false;
    updateUi();
    successPanel.focus({ preventScroll: true });
    successPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (uploading || !config) return;

    const pending = queue.filter((item) => item.status === "ready" || item.status === "failed");
    if (pending.length === 0) {
      if (queue.some((item) => item.status === "invalid")) {
        setMessage("Remove the highlighted files, then add a photo or video to upload.", "error");
      }
      return;
    }

    uploading = true;
    clearMessage();

    let token;
    try {
      uploadButtonText = "Verifying?";
      updateUi();
      token = await getTurnstileToken();
    } catch (err) {
      uploading = false;
      uploadButtonText = "";
      setMessage(err.message || "Verification failed. Please try again.", "error");
      updateUi();
      return;
    }

    uploadButtonText = "Starting upload?";
    updateUi();

    let tickets;
    try {
      const response = await fetch("/api/uploads/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          turnstileToken: token,
          guestName: guestNameInput ? guestNameInput.value : "",
          items: pending.map((item) => ({
            kind: item.kind,
            name: item.file.name,
            type: item.type,
            size: item.size,
            durationSeconds: item.kind === "video" ? item.durationSeconds : null,
            preview: item.previewBlob
              ? { type: "image/jpeg", size: item.previewBlob.size }
              : null,
          })),
        }),
      });
      const data = await response.json().catch(() => ({}));
      resetTurnstile();
      if (!response.ok) {
        throw new Error(data.error || "Could not start the upload. Please try again.");
      }
      if (!Array.isArray(data.items) || data.items.length !== pending.length) {
        throw new Error("Could not start the upload. Please try again.");
      }
      tickets = data.items;
    } catch (err) {
      resetTurnstile();
      uploading = false;
      uploadButtonText = "";
      setMessage(err.message || "Could not start the upload. Please try again.", "error");
      updateUi();
      return;
    }

    const completed = [];
    const total = pending.length;

    for (let index = 0; index < total; index += 1) {
      const item = pending[index];
      const ticket = tickets[index];
      uploadButtonText = `Uploading ${index + 1} of ${total}?`;
      item.status = "uploading";
      item.progress = 0;
      item.error = null;
      updateUi();

      const hasPreview = Boolean(ticket.hasPreview && item.previewBlob);
      const originalShare = hasPreview ? 0.92 : 1;
      const chunkSize = Number(ticket.chunkSize) || config.limits.chunkSize;
      const partCount = Number(ticket.partCount) || Math.ceil(item.size / chunkSize);
      const parts = [];

      try {
        for (let partNumber = 1; partNumber <= partCount; partNumber += 1) {
          const start = (partNumber - 1) * chunkSize;
          const end = Math.min(item.size, start + chunkSize);
          const blob = item.file.slice(start, end);
          const uploaded = await uploadPartWithRetry(ticket, partNumber, blob, (fraction) => {
            const sent = start + fraction * (end - start);
            item.progress = (sent / item.size) * originalShare;
            scheduleRender();
          });
          parts.push({ partNumber: uploaded.partNumber, etag: uploaded.etag });
        }

        if (hasPreview) {
          try {
            await uploadPreviewImage(ticket, item.previewBlob, (fraction) => {
              item.progress = 0.92 + fraction * 0.08;
              scheduleRender();
            });
          } catch {
            // The preview only powers the admin gallery; the original still uploads fine.
          }
        }

        item.progress = 1;
        completed.push({ item, ticket, parts });
        item.status = "uploaded";
      } catch (err) {
        item.status = "failed";
        item.error = err.message || "Upload failed. Please try again.";
      }
      updateUi();
    }

    if (completed.length > 0) {
      uploadButtonText = "Finishing up?";
      updateUi();
      try {
        const response = await fetch("/api/uploads/complete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            items: completed.map(({ ticket, parts }) => ({
              id: ticket.id,
              uploadToken: ticket.uploadToken,
              parts,
            })),
          }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(data.error || "Could not finish the upload.");
        }
        const results = new Map((data.results || []).map((result) => [result.id, result]));
        for (const { item, ticket } of completed) {
          const result = results.get(ticket.id);
          if (result && result.ok) {
            item.status = "uploaded";
            item.progress = 1;
          } else {
            item.status = "failed";
            item.error = (result && result.error) || "Could not confirm this upload. Please try again.";
          }
        }
      } catch {
        for (const { item } of completed) {
          item.status = "failed";
          item.error = "The upload could not be confirmed. Please try again.";
        }
      }
    }

    uploading = false;
    uploadButtonText = "";

    const uploadedCount = queue.filter((item) => item.status === "uploaded").length;
    const failedCount = queue.filter((item) => item.status === "failed").length;
    const stillActionable = queue.some(
      (item) => item.status === "ready" || item.status === "failed" || item.status === "preparing",
    );

    if (uploadedCount > 0 && !stillActionable) {
      showSuccess();
      return;
    }

    if (failedCount > 0) {
      setMessage(
        `${uploadedCount > 0 ? `${uploadedCount} ${uploadedCount === 1 ? "file" : "files"} uploaded, but ` : ""}${failedCount} failed. Please try again.`,
        "error",
      );
    } else {
      setMessage("Upload failed. Please try again.", "error");
    }
    updateUi();
  }

  // ---------------------------------------------------------------------------
  // Events
  // ---------------------------------------------------------------------------
  function chromeIntentUrl() {
    const scheme = (location.protocol || "https:").replace(":", "") || "https";
    const fallback = encodeURIComponent(location.href);
    return `intent://${location.host}${location.pathname}${location.search}#Intent;scheme=${scheme};package=com.android.chrome;S.browser_fallback_url=${fallback};end`;
  }

  function openPicker(kind) {
    if (uploading) return;
    const input = kind === "video" ? videoInput : photoInput;

    // Keep photo and video pickers separate. Mixing image/* and video/* in one
    // input makes Android Chrome fall back to a single-select file browser; a
    // pure image/* input invokes Android's multi-select Photo Picker instead.
    input.click();
  }

  function bindEvents() {
    if (pickPhotosBtn) pickPhotosBtn.addEventListener("click", () => openPicker("photo"));
    if (pickVideosBtn) pickVideosBtn.addEventListener("click", () => openPicker("video"));
    photoInput.addEventListener("change", () => {
      addFiles(photoInput.files);
      photoInput.value = "";
    });
    videoInput.addEventListener("change", () => {
      addFiles(videoInput.files);
      videoInput.value = "";
    });

    ["dragenter", "dragover"].forEach((type) => {
      dropzone.addEventListener(type, (event) => {
        event.preventDefault();
        if (!uploading) dropzone.classList.add("is-dragover");
      });
    });
    ["dragleave", "dragend"].forEach((type) => {
      dropzone.addEventListener(type, () => dropzone.classList.remove("is-dragover"));
    });
    dropzone.addEventListener("drop", (event) => {
      event.preventDefault();
      dropzone.classList.remove("is-dragover");
      if (!uploading && event.dataTransfer) addFiles(event.dataTransfer.files);
    });
    window.addEventListener("dragover", (event) => event.preventDefault());
    window.addEventListener("drop", (event) => event.preventDefault());

    fileListEl.addEventListener("click", (event) => {
      const button = event.target.closest('button[data-action="remove"]');
      if (!button) return;
      const row = button.closest(".file-item");
      if (!row) return;
      const item = queue.find((entry) => entry.key === row.dataset.key);
      if (item) removeItem(item);
    });

    form.addEventListener("submit", handleSubmit);

    if (uploadMoreBtn) {
      uploadMoreBtn.addEventListener("click", () => {
        successPanel.hidden = true;
        form.hidden = false;
        resetTurnstile();
        updateUi();
        fitTurnstile();
        dropzone.focus({ preventScroll: true });
      });
    }

    window.addEventListener("resize", fitTurnstile);
  }

  async function init() {
    try {
      const response = await fetch("/api/config", {
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      if (!response.ok) return;
      config = await response.json();
    } catch {
      return;
    }

    if (!config || !config.uploadsEnabled || !config.turnstileSiteKey) return;

    if (guestNameInput && config.limits?.maxGuestNameLength) {
      guestNameInput.maxLength = config.limits.maxGuestNameLength;
    }

    bindEvents();
    section.hidden = false;

    if (IS_ANDROID_FIREFOX && firefoxTip) {
      if (openInChrome) openInChrome.href = chromeIntentUrl();
      firefoxTip.hidden = false;
    }

    updateUi();

    try {
      await loadTurnstileScript();
      renderTurnstile();
      turnstileReady = true;
      updateUi();
    } catch {
      setMessage(
        "Photo sharing could not load verification. Please refresh the page and try again.",
        "error",
      );
    }
  }

  init();
})();
