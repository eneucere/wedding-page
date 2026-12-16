(() => {
  "use strict";

  const API = "/admin/api";
  const gallery = document.getElementById("gallery");
  const summaryEl = document.getElementById("summary");
  const messageEl = document.getElementById("admin-message");
  const emptyState = document.getElementById("empty-state");
  const refreshBtn = document.getElementById("refresh");
  const filterButtons = Array.from(document.querySelectorAll(".filter[data-filter]"));
  const dialog = document.getElementById("lightbox");
  const stage = document.getElementById("lightbox-stage");
  const titleEl = document.getElementById("lightbox-title");
  const subEl = document.getElementById("lightbox-sub");
  const downloadLink = document.getElementById("lightbox-download");
  const closeBtn = document.getElementById("lightbox-close");

  let items = [];
  let activeFilter = "all";
  let loading = false;

  const PLAY_ICON = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>';
  const IMAGE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="m4.5 17 4.7-4.6 3.4 3.2 2.3-2.1 4.6 4"/></svg>';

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
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
  }

  function formatDate(iso) {
    if (!iso) return "";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(date);
  }

  function setMessage(text, kind) {
    messageEl.textContent = text || "";
    messageEl.classList.toggle("is-error", kind === "error");
    messageEl.classList.toggle("is-success", kind === "success");
  }

  function fileUrl(id, variant) {
    return `${API}/file/${encodeURIComponent(id)}?variant=${encodeURIComponent(variant)}`;
  }

  function downloadUrl(id) {
    return `${fileUrl(id, "original")}&download=1`;
  }

  function guestLabel(item) {
    return item.guestName && item.guestName.trim() ? item.guestName.trim() : "Anonymous guest";
  }

  function metaLine(item) {
    const parts = [item.kind === "video" ? "Video" : "Photo", formatBytes(item.size)];
    const date = formatDate(item.uploadedAt);
    if (date) parts.push(date);
    return parts.join(" · ");
  }

  function noPreviewBlock(item) {
    const wrap = document.createElement("span");
    wrap.className = "upload-card__no-preview";
    const icon = document.createElement("span");
    icon.innerHTML = IMAGE_ICON;
    const title = document.createElement("strong");
    title.textContent = "Preview unavailable";
    const detail = document.createElement("span");
    detail.textContent =
      item.kind === "video"
        ? "Use Download to save the original video."
        : "This photo format can't be previewed here. Download the original to view it.";
    wrap.append(icon, title, detail);
    return wrap;
  }

  function buildCard(item) {
    const guest = guestLabel(item);

    const card = document.createElement("article");
    card.className = "upload-card";
    card.dataset.id = item.id;

    const preview = document.createElement("button");
    preview.type = "button";
    preview.className = "upload-card__preview";
    preview.dataset.action = "view";
    preview.setAttribute("aria-label", `${item.kind === "video" ? "Play" : "View"} ${item.name} uploaded by ${guest}`);

    if (item.kind === "video") {
      const video = document.createElement("span");
      video.className = "upload-card__video";
      const play = document.createElement("span");
      play.className = "upload-card__play";
      play.innerHTML = PLAY_ICON;
      const label = document.createElement("span");
      label.className = "upload-card__video-label";
      label.textContent = "Play video";
      video.append(play, label);
      preview.appendChild(video);

      if (item.durationSeconds) {
        const badge = document.createElement("span");
        badge.className = "upload-card__duration";
        badge.textContent = formatDuration(item.durationSeconds);
        preview.appendChild(badge);
      }
    } else if (item.hasPreview) {
      const img = document.createElement("img");
      img.src = fileUrl(item.id, "preview");
      img.alt = `Photo uploaded by ${guest}`;
      img.loading = "lazy";
      img.decoding = "async";
      img.addEventListener("error", () => {
        preview.replaceChildren(noPreviewBlock(item));
      });
      preview.appendChild(img);
    } else {
      preview.appendChild(noPreviewBlock(item));
    }

    const body = document.createElement("div");
    body.className = "upload-card__body";

    const guestEl = document.createElement("p");
    guestEl.className = "upload-card__guest";
    guestEl.textContent = guest;
    guestEl.title = guest;

    const fileEl = document.createElement("p");
    fileEl.className = "upload-card__file";
    fileEl.textContent = item.name;
    fileEl.title = item.name;

    const metaEl = document.createElement("p");
    metaEl.className = "upload-card__meta";
    metaEl.textContent = metaLine(item);

    const actions = document.createElement("div");
    actions.className = "upload-card__actions";

    const viewBtn = document.createElement("button");
    viewBtn.type = "button";
    viewBtn.className = "mini-button";
    viewBtn.dataset.action = "view";
    viewBtn.textContent = item.kind === "video" ? "Play" : "View";

    const download = document.createElement("a");
    download.className = "mini-button mini-button--primary";
    download.href = downloadUrl(item.id);
    download.download = item.name;
    download.textContent = "Download";

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "mini-button mini-button--danger";
    deleteBtn.dataset.action = "delete";
    deleteBtn.textContent = "Delete";
    deleteBtn.setAttribute("aria-label", `Delete ${item.name} uploaded by ${guest}`);

    actions.append(viewBtn, download, deleteBtn);
    body.append(guestEl, fileEl, metaEl, actions);
    card.append(preview, body);
    return card;
  }

  function filteredItems() {
    if (activeFilter === "all") return items;
    return items.filter((item) => item.kind === activeFilter);
  }

  function renderSummary() {
    if (items.length === 0) {
      summaryEl.textContent = "No uploads yet";
      return;
    }
    const photos = items.filter((item) => item.kind === "image").length;
    const videos = items.filter((item) => item.kind === "video").length;
    const totalBytes = items.reduce((sum, item) => sum + (Number(item.size) || 0), 0);
    const parts = [];
    if (photos > 0) parts.push(`${photos} ${photos === 1 ? "photo" : "photos"}`);
    if (videos > 0) parts.push(`${videos} ${videos === 1 ? "video" : "videos"}`);
    parts.push(formatBytes(totalBytes));
    summaryEl.textContent = parts.join(" · ");
  }

  function updateEmptyState(count) {
    emptyState.hidden = count > 0;
    if (count > 0) return;
    const heading = emptyState.querySelector("h2");
    const copy = emptyState.querySelector("p");
    if (items.length === 0) {
      heading.textContent = "No uploads yet";
      copy.textContent = "When guests share photos or videos, they'll show up here.";
    } else if (activeFilter === "image") {
      heading.textContent = "No photos yet";
      copy.textContent = "Photo uploads will appear here.";
    } else {
      heading.textContent = "No videos yet";
      copy.textContent = "Video uploads will appear here.";
    }
  }

  function render() {
    renderSummary();
    const visible = filteredItems();
    gallery.replaceChildren();
    const fragment = document.createDocumentFragment();
    for (const item of visible) fragment.appendChild(buildCard(item));
    gallery.appendChild(fragment);
    updateEmptyState(visible.length);
  }

  async function load(options = {}) {
    if (loading) return;
    loading = true;
    refreshBtn.disabled = true;
    if (!options.silent) setMessage("Loading uploads…", "");
    try {
      const response = await fetch(`${API}/photos`, {
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      if (!response.ok) throw new Error(`Request failed (${response.status})`);
      const data = await response.json();
      items = Array.isArray(data.items) ? data.items : [];
      render();
      if (!options.silent) setMessage("", "");
    } catch {
      summaryEl.textContent = "Couldn't load uploads";
      setMessage("Could not load uploads. Check your connection and select Refresh to try again.", "error");
    } finally {
      loading = false;
      refreshBtn.disabled = false;
    }
  }

  async function deleteItem(item, button) {
    const confirmed = window.confirm(`Delete “${item.name}” permanently? This cannot be undone.`);
    if (!confirmed) return;

    button.disabled = true;
    setMessage("Deleting…", "");
    try {
      const response = await fetch(`${API}/photos/${encodeURIComponent(item.id)}`, {
        method: "DELETE",
        headers: { Accept: "application/json" },
      });
      if (!response.ok) throw new Error(`Request failed (${response.status})`);
      items = items.filter((entry) => entry.id !== item.id);
      render();
      setMessage(`Deleted “${item.name}”.`, "success");
    } catch {
      button.disabled = false;
      setMessage("Could not delete that upload. Please try again.", "error");
    }
  }

  function openLightbox(item) {
    const guest = guestLabel(item);
    stage.replaceChildren();
    titleEl.textContent = item.name;
    subEl.textContent = `${guest} · ${metaLine(item)}`;
    downloadLink.href = downloadUrl(item.id);
    downloadLink.setAttribute("download", item.name);

    if (item.kind === "video") {
      const video = document.createElement("video");
      video.controls = true;
      video.playsInline = true;
      video.preload = "metadata";
      video.src = fileUrl(item.id, "original");
      const note = document.createElement("p");
      note.className = "lightbox__note";
      note.textContent = "If the video doesn't play in your browser, download the original file.";
      video.addEventListener("error", () => {
        note.textContent = "This video format can't play in your browser. Download the original file to watch it.";
      });
      stage.append(video, note);
    } else if (item.hasPreview) {
      const img = document.createElement("img");
      img.src = fileUrl(item.id, "preview");
      img.alt = `Photo uploaded by ${guest}`;
      stage.appendChild(img);
    } else {
      const message = document.createElement("div");
      message.className = "lightbox__message";
      message.textContent =
        "No preview is available for this photo in your browser. Use “Download original” to view the full-quality file.";
      stage.appendChild(message);
    }

    if (typeof dialog.showModal === "function") {
      dialog.showModal();
    } else {
      dialog.setAttribute("open", "");
    }
  }

  function closeLightbox() {
    if (dialog.open) dialog.close();
    else dialog.removeAttribute("open");
  }

  gallery.addEventListener("click", (event) => {
    const trigger = event.target.closest("[data-action]");
    const card = event.target.closest(".upload-card");
    if (!trigger || !card) return;
    const item = items.find((entry) => entry.id === card.dataset.id);
    if (!item) return;

    if (trigger.dataset.action === "view") {
      openLightbox(item);
    } else if (trigger.dataset.action === "delete") {
      deleteItem(item, trigger);
    }
  });

  filterButtons.forEach((button) => {
    button.addEventListener("click", () => {
      activeFilter = button.dataset.filter || "all";
      for (const other of filterButtons) {
        const active = other === button;
        other.classList.toggle("is-active", active);
        other.setAttribute("aria-pressed", active ? "true" : "false");
      }
      render();
    });
  });

  refreshBtn.addEventListener("click", () => load());

  closeBtn.addEventListener("click", closeLightbox);

  dialog.addEventListener("close", () => {
    stage.replaceChildren();
  });

  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) closeLightbox();
  });

  load();
})();
