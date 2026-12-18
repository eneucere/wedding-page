import csv
import html
import re
from collections import OrderedDict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_JS = ROOT / "public" / "seating-chart" / "data.js"
GUESTS_CSV = ROOT / "public" / "seating-chart" / "guests.csv"
OUT_HTML = ROOT / "print" / "sign-in-sheet.html"

# Table grid order comes from data.js (3 columns per row): row = index // 3 + 1
tables = re.findall(r'pet:\s*"([^"]+)"', DATA_JS.read_text(encoding="utf-8"))
if not tables:
    raise SystemExit("No tables found in data.js")
COL_NAMES = ["Left", "Middle", "Right"]
loc = {t: (i // 3 + 1, COL_NAMES[i % 3]) for i, t in enumerate(tables)}

# Read CSV, skip header/blank, dedupe exact duplicate name+table rows.
guests = []
seen = set()
with GUESTS_CSV.open(newline="", encoding="utf-8-sig") as f:
    for row in csv.reader(f):
        if len(row) < 2:
            continue
        name, table = row[0].strip(), row[1].strip()
        if not name or not table:
            continue
        if name.lower() in ("guest_name", "guest name", "guest", "name"):
            continue
        if table not in loc:
            raise SystemExit(f"Unknown table for {name!r}: {table!r}")
        key = (name, table)
        if key in seen:
            continue
        seen.add(key)
        guests.append({"name": name, "table": table, "row": loc[table][0], "col": loc[table][1]})

PARTICLES = {"de", "del", "dela", "delos", "la", "las", "los", "van", "von", "der"}


def split_name(name):
    base = re.sub(r"\s*\+1$", "", name).replace('"', "").strip()
    toks = base.split()
    if len(toks) == 1:
        return toks[0], ""
    if len(toks) >= 3 and toks[-2].lower() in PARTICLES:
        return f"{toks[-2]} {toks[-1]}", " ".join(toks[:-2])
    return toks[-1], " ".join(toks[:-1])


for g in guests:
    g["surname"], g["given"] = split_name(g["name"])

guests.sort(key=lambda g: (g["surname"].lower(), g["given"].lower(), g["name"].lower()))

groups = OrderedDict()
for g in guests:
    groups.setdefault(g["surname"][0].upper(), []).append(g)

# Paginate into columns by whole letter groups, balanced via DP.
# Heights are in row units; heading = 1.22 rows.
MAX_CAPACITY = 45.2
HEAD_COST = 1.22
block_sizes = [len(entries) + HEAD_COST for entries in groups.values()]
block_count = len(block_sizes)
prefix = [0.0]
for size in block_sizes:
    prefix.append(prefix[-1] + size)
total_units = prefix[-1]

from functools import lru_cache


def partition_into(k):
    @lru_cache(None)
    def solve(i, cols):
        if cols == 0:
            return (0.0, []) if i == block_count else (float("inf"), [])
        if block_count - i < cols:
            return (float("inf"), [])
        best = (float("inf"), [])
        for j in range(i + 1, block_count + 1):
            load = prefix[j] - prefix[i]
            rest_max, rest_parts = solve(j, cols - 1)
            candidate = max(load, rest_max)
            if candidate < best[0]:
                best = (candidate, [(i, j, load)] + rest_parts)
        return best

    return solve(0, k)


column_count = max(1, int(total_units // MAX_CAPACITY) + (1 if total_units % MAX_CAPACITY else 0))
while True:
    worst_load, parts = partition_into(column_count)
    if worst_load <= MAX_CAPACITY + 0.01:
        break
    column_count += 1

letters = list(groups.keys())
columns = []
for start, end, load in parts:
    items = []
    for idx in range(start, end):
        letter = letters[idx]
        items.append(("letter", letter))
        for g in groups[letter]:
            items.append(("row", g))
    columns.append({"items": items, "used": load})

# Two columns per page.
pages = []
for i in range(0, len(columns), 2):
    pages.append(columns[i:i + 2])
total_pages = len(pages)


def render_col(col):
    parts = [
        '<div class="col">',
        '<div class="col-head"><span>Guest</span><span>Table</span>'
        '<span class="row-col">Row</span><span>Column</span></div>',
    ]
    for kind, val in col["items"]:
        if kind == "letter":
            parts.append(f'<div class="letter">{html.escape(val)}</div>')
        else:
            parts.append(
                '<div class="guest-row">'
                f'<span class="name">{html.escape(val["name"])}</span>'
                f'<span class="table">{html.escape(val["table"])}</span>'
                f'<span class="row-col">{val["row"]}</span>'
                f'<span class="col-val">{val["col"]}</span>'
                "</div>"
            )
    parts.append("</div>")
    return "\n".join(parts)


CSS = """
@page { size: Letter; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body {
  font-family: "Segoe UI", "Helvetica Neue", Arial, sans-serif;
  color: #13233d;
  background: #e8ecf2;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
.page {
  position: relative;
  width: 8.5in;
  height: 11in;
  padding: 0.38in 0.42in 0.32in;
  background: #ffffff;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  page-break-after: always;
  break-after: page;
}
.page:last-child { page-break-after: auto; break-after: auto; }
@media screen {
  body { padding: 24px 0; }
  .page { margin: 0 auto 24px; box-shadow: 0 3px 18px rgba(19, 35, 61, 0.18); }
}
.page-head {
  flex: 0 0 auto;
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 16px;
  border-bottom: 2px solid #17304d;
  padding-bottom: 5px;
  margin-bottom: 5px;
}
.eyebrow {
  font-size: 7pt;
  font-weight: 700;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: #8a6a2f;
  margin-bottom: 2px;
}
h1 {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 19pt;
  font-weight: 600;
  line-height: 1.05;
  margin: 0;
  color: #17304d;
}
.head-meta {
  text-align: right;
  font-size: 8pt;
  line-height: 1.45;
  color: #4d5f7a;
  white-space: nowrap;
}
.head-meta strong { color: #17304d; font-weight: 700; }
.orientation {
  flex: 0 0 auto;
  font-size: 7.6pt;
  line-height: 1.3;
  color: #4d5f7a;
  margin: 0 0 7px;
}
.orientation strong { color: #17304d; }
.cols {
  flex: 1 1 auto;
  min-height: 0;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.28in;
}
.col {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}
.col-head,
.guest-row {
  display: grid;
  grid-template-columns: 1.80in 0.94in 0.27in 0.56in;
  column-gap: 0.04in;
  align-items: center;
}
.col-head {
  flex: 0 0 auto;
  height: 0.22in;
  padding: 0 3px;
  font-size: 6.9pt;
  font-weight: 700;
  letter-spacing: 0.07em;
  text-transform: uppercase;
  color: #5b6d86;
  border-bottom: 1px solid #c6d0de;
}
.row-col { text-align: center; }
.letter {
  flex: 0 0 auto;
  height: 0.24in;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 2px 3px 0;
  font-family: Georgia, "Times New Roman", serif;
  font-size: 11pt;
  font-weight: 700;
  color: #17304d;
  line-height: 1;
}
.letter::after {
  content: "";
  flex: 1 1 auto;
  height: 1px;
  background: #d7dfea;
}
.guest-row {
  flex: 0 0 auto;
  height: 0.2in;
  padding: 0 3px;
  font-size: 8.9pt;
  line-height: 1;
  border-bottom: 0.5px solid #edf1f6;
}
.guest-row .name {
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: #13233d;
}
.guest-row .table {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: #1f3555;
}
.guest-row .row-col { color: #1f3555; }
.guest-row .col-val { color: #4d5f7a; }
"""

page_html = []
for idx, page_cols in enumerate(pages, 1):
    cols_html = "\n".join(render_col(c) for c in page_cols)
    page_html.append(
        f'<section class="page" aria-label="Page {idx} of {total_pages}">\n'
        '  <header class="page-head">\n'
        '    <div>\n'
        '      <div class="eyebrow">Everett &amp; Mairegem</div>\n'
        "      <h1>Guest Sign-In Lookup</h1>\n"
        "    </div>\n"
        '    <div class="head-meta">\n'
        "      <div><strong>Sorted by last name</strong></div>\n"
        f"      <div>Page {idx} of {total_pages}</div>\n"
        "    </div>\n"
        "  </header>\n"
        '  <p class="orientation">Ask for the guest&rsquo;s last name &middot; '
        "<strong>Rows</strong> run from the Chapel (Row 1) to the Entrance (Row 8) &middot; "
        "<strong>Columns</strong> are Left, Middle, and Right</p>\n"
        '  <div class="cols">\n'
        f"{cols_html}\n"
        "  </div>\n"
        "</section>"
    )

doc = (
    "<!DOCTYPE html>\n"
    '<html lang="en">\n<head>\n<meta charset="utf-8" />\n'
    '<meta name="viewport" content="width=device-width, initial-scale=1.0" />\n'
    "<title>Guest Sign-In Lookup &middot; Everett &amp; Mairegem</title>\n"
    f"<style>{CSS}</style>\n</head>\n<body>\n"
    + "\n\n".join(page_html)
    + "\n</body>\n</html>\n"
)

OUT_HTML.parent.mkdir(parents=True, exist_ok=True)
OUT_HTML.write_text(doc, encoding="utf-8", newline="\n")
print(f"guests: {len(guests)}")
print(f"letters: {len(groups)}")
print(f"columns: {len(columns)} -> pages: {total_pages}")
print("column usage:", [round(c["used"], 1) for c in columns])
print("wrote", OUT_HTML)

