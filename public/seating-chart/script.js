// Renders the chart from data.js (+ guests.csv if present) and powers search.

const DATA = window.SEATING_DATA || { petTables: [], guests: [] };

const input = document.getElementById("searchInput");
const clearBtn = document.getElementById("clearBtn");
const suggestionsEl = document.getElementById("suggestions");
const noResultsEl = document.getElementById("noResults");
const resultCard = document.getElementById("resultCard");
const resultPhoto = document.getElementById("resultPhoto");
const resultGuest = document.getElementById("resultGuest");
const resultTable = document.getElementById("resultTable");
const resultHint = document.getElementById("resultHint");
const resultOthers = document.getElementById("resultOthers");

let guests = [];          // [{ guest, table }] where table = pet name
let tableByKey = new Map(); // normalized table name -> { type, name, file?, index? }

// ---------- Helpers ----------
function normalize(str) {
  return (str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tableKey(str) { return normalize(str).replace(/\s+/g, ""); }

function initialsOf(name) {
  const parts = normalize(name).split(" ").filter(Boolean);
  if (!parts.length) return "";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function slug(str) { return tableKey(str); }

function positionHint(entry) {
  if (!entry) return "";
  const row = Math.floor(entry.index / 3) + 1;
  const col = ["left", "middle", "right"][entry.index % 3];
  const suffix = row === 1 ? "1st" : row === 2 ? "2nd" : row === 3 ? "3rd" : row + "th";
  return `Look for the ${col} table in the ${suffix} row below the dance floor.`;
}

// Minimal CSV parser (handles quoted fields with commas).
function parseCSV(text) {
  const rows = [];
  let row = [], field = "", inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.join("").trim()) rows.push(row);
      row = [];
    } else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

async function loadGuests() {
  // Prefer guests.csv (paste your spreadsheet export there); fall back to data.js.
  try {
    const res = await fetch("guests.csv", { cache: "no-store" });
    if (res.ok) {
      const text = await res.text();
      const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith("#"));
      const rows = parseCSV(lines.join("\n"));
      const parsed = [];
      for (const [guest, table] of rows) {
        const g = (guest || "").trim(), t = (table || "").trim();
        if (!g || !t) continue;
        if (normalize(g) === "guest name" || normalize(g) === "guest" || normalize(g) === "name") continue; // header
        if (tableByKey.has(tableKey(t))) parsed.push({ guest: g, table: t });
        else console.warn(`Skipping guest "${g}": unknown table "${t}" (must match a pet name)`);
      }
      if (parsed.length) return parsed;
    }
  } catch (_) {
    // e.g. opened as file:// — fetch may be blocked; use data.js fallback.
  }
  return (DATA.guests || []).filter((g) => tableByKey.has(tableKey(g.table)));
}

// ---------- Rendering ----------
function render() {
  // Index tables for lookup + guest assignment
  tableByKey.clear();
  DATA.petTables.forEach((t, i) =>
    tableByKey.set(tableKey(t.pet), { type: "pet", name: t.pet, file: t.file, index: i }));

  const byTable = new Map();
  for (const g of guests) {
    const key = tableKey(g.table);
    if (!byTable.has(key)) byTable.set(key, []);
    byTable.get(key).push(g.guest);
  }

  // Pet tables
  const grid = document.getElementById("petTables");
  grid.innerHTML = DATA.petTables.map((t, i) => {
    const key = tableKey(t.pet);
    const names = byTable.get(key) || [];
    const list = names.length
      ? `<ul class="guest-list">${names
          .map((n) => `<li class="guest" data-guest="${escapeHtml(n)}">${escapeHtml(n)}</li>`)
          .join("")}</ul>`
      : "";

    return `<div class="pet-table" id="table-${slug(t.pet)}">
      <div class="pet-circle">
        <img src="${t.file}" alt="${escapeHtml(t.pet)}" loading="lazy"
             onload="this.closest('.pet-table').classList.add('has-photo')"
             onerror="this.remove()" />
        <span class="pet-name">${escapeHtml(t.pet)}</span>
      </div>
      <div class="pet-caption">${escapeHtml(t.pet)}</div>
      ${list}
    </div>`;
  }).join("");
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// ---------- Search ----------
function matchesFor(queryRaw) {
  const q = normalize(queryRaw);
  if (!q) return [];
  const qCompact = q.replace(/\s+/g, "");
  const out = [];
  for (const g of guests) {
    const name = normalize(g.guest);
    const found =
      name.includes(q) ||
      initialsOf(g.guest).toLowerCase() === qCompact ||
      q.split(" ").every((tok) => name.includes(tok));
    if (found) out.push(g);
  }
  // Also allow finding a pet's table by the pet's name.
  if (!out.length) {
    for (const entry of tableByKey.values()) {
      if (entry.type === "pet" && normalize(entry.name).includes(q)) {
        out.push({ guest: "", table: entry.name, petOnly: true });
      }
    }
  }
  return out.slice(0, 8);
}

function showSuggestions() {
  const q = input.value.trim();
  clearBtn.hidden = !q;
  resultCard.hidden = true;
  document.querySelectorAll(".is-highlighted").forEach((el) => el.classList.remove("is-highlighted"));
  document.querySelectorAll(".guest.highlight").forEach((el) => el.classList.remove("highlight"));

  if (q.length < 1) {
    suggestionsEl.hidden = true;
    noResultsEl.hidden = true;
    return;
  }

  const matches = matchesFor(q);
  noResultsEl.hidden = matches.length > 0;
  suggestionsEl.hidden = matches.length === 0;
  suggestionsEl.innerHTML = matches.map((m, i) => {
    const label = m.petOnly ? `All guests at ${m.table}` : escapeHtml(m.guest);
    return `<li data-i="${i}"><span>${label}</span><span class="at">${escapeHtml(m.table)}</span></li>`;
  }).join("");

  suggestionsEl.querySelectorAll("li").forEach((li) => {
    li.addEventListener("click", () => selectMatch(matches[Number(li.dataset.i)], matches));
  });
  suggestionsEl._matches = matches;
}

function selectMatch(match, allMatches) {
  if (!match) return;
  const entry = tableByKey.get(tableKey(match.table));
  suggestionsEl.hidden = true;
  noResultsEl.hidden = true;

  // Highlight on the chart
  const el = document.getElementById(`table-${slug(match.table)}`);
  if (el) {
    el.classList.add("is-highlighted");
    el.classList.add("show-guests");
    el.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  if (!match.petOnly) {
    document.querySelectorAll(".guest.highlight").forEach((g) => g.classList.remove("highlight"));
    const item = document.querySelector(
      `#table-${slug(match.table)} .guest[data-guest="${CSS.escape(match.guest)}"]`);
    if (item) item.classList.add("highlight");
  }

  // Result card
  resultPhoto.innerHTML = "";
  if (entry && entry.type === "pet" && entry.file) {
    const img = document.createElement("img");
    img.src = entry.file;
    img.alt = entry.name;
    img.onerror = () => { resultPhoto.textContent = entry.name; };
    resultPhoto.appendChild(img);
  } else {
    resultPhoto.textContent = entry ? entry.name : match.table;
  }
  resultGuest.textContent = match.petOnly ? "" : `${match.guest}, you're seated at`;
  resultTable.textContent = entry && entry.type === "pet" ? `${entry.name}'s table` : match.table;
  resultHint.textContent = positionHint(entry);
  const others = (allMatches || []).filter((m) => m !== match && !m.petOnly);
  resultOthers.textContent = others.length
    ? `Also matching: ${others.map((o) => `${o.guest} — ${o.table}`).join("; ")}`
    : "";
  resultCard.hidden = false;
}

document.getElementById("resultClose").addEventListener("click", () => {
  resultCard.hidden = true;
});

input.addEventListener("input", showSuggestions);
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && suggestionsEl._matches && suggestionsEl._matches.length) {
    selectMatch(suggestionsEl._matches[0], suggestionsEl._matches);
  }
  if (e.key === "Escape") { input.value = ""; showSuggestions(); }
});
clearBtn.addEventListener("click", () => { input.value = ""; input.focus(); showSuggestions(); });

// Tap/click a table to show/hide its guest list.
document.getElementById("petTables").addEventListener("click", (e) => {
  const circle = e.target.closest(".pet-circle");
  if (circle) circle.closest(".pet-table").classList.toggle("show-guests");
});

// ---------- Go ----------
(async () => {
  // Build table index first so loadGuests can validate CSV rows.
  DATA.petTables.forEach((t, i) =>
    tableByKey.set(tableKey(t.pet), { type: "pet", name: t.pet, file: t.file, index: i }));

  guests = await loadGuests();
  render();
})();
