# Everett & Mairegem — Wedding Page

A Cloudflare Worker that serves our wedding page: honeymoon fund QR codes for **Venmo** and **Zelle**, plus a private guest photo & video uploader with an admin-only gallery.

- **Live site:** <https://wedding.neucere.com/>
- **Seating chart:** <https://wedding.neucere.com/seating-chart/>
- **Admin gallery:** <https://wedding.neucere.com/admin/> (protected by Cloudflare Access)
- **Guest QR code targets:**
  - Main page: `https://wedding.neucere.com/`
  - Seating chart: `https://wedding.neucere.com/seating-chart/`

The Worker is still reachable at `https://wedding-page.neucere1.workers.dev/` as a fallback, but `https://wedding.neucere.com/` is the canonical address.

## What guests see

- A large **Find Your Seat** button at the very top of the main page, linking to `/seating-chart/`.
- Honeymoon fund cards:
  - **Venmo:** Everett Neucere · 281-923-3901 · @EverettNeucere, QR code and **Open Venmo** button
  - **Zelle:** Mairegem Lampong · 346-857-8797, **Scan the code in the app.** and QR code
- **Share your photos & videos** section:
  - Optional name field
  - Drag-and-drop or file picker
  - Separate **Photos** (`accept="image/*" multiple`) and **Videos** (`accept="video/*" multiple`) pickers. On Android Chrome this opens the Android photo/video pickers with multi-select and no Camera/Camcorder shortcuts. Files can be added over multiple selections and accumulate in the queue. Firefox for Android cannot invoke the Android Photo Picker from a web page, so it shows Firefox's own chooser (Camera/Camcorder/Files) and may return one file at a time. On Android Firefox the page shows a notice with an **Open in Chrome** link/instructions, and guests can keep tapping Photos/Videos to queue files one at a time if they stay in Firefox.
  - Photos up to 50 MB each; videos up to 2 minutes and 500 MB each
  - Up to 20 files per upload, including at most 3 videos
  - Guests cannot browse anyone else's uploads

Originals are stored untouched at full quality. For photos, the browser generates a 1,600px JPEG preview that is used only in the admin gallery; downloading always returns the original file.

## How uploads work

1. The browser validates files, generates photo previews, and checks video durations.
2. `POST /api/uploads/start` verifies Turnstile, validates metadata, and opens an R2 multipart upload for each file.
3. The browser sends each file in 24 MiB chunks to `PUT /api/uploads/part`, which streams each chunk into R2 through the `PHOTOS` binding.
4. Photo previews are sent to `PUT /api/uploads/preview`.
5. `POST /api/uploads/complete` finalizes the multipart uploads, checks the total size against the declared size, verifies file signatures (JPEG/PNG/WebP/HEIC/AVIF/GIF/MP4/MOV/WebM), then marks the upload complete.
6. Failed chunks are retried automatically up to two times.

No R2 S3 API token, presigned URLs, or bucket CORS policy are needed. The bucket stays private and is only accessed through the Worker binding.

### Upload limits

Defined in `src/constants.js`:

| Limit | Value |
|---|---|
| Files per batch | 20 |
| Videos per batch | 3 |
| Max photo size | 50 MB |
| Max video size | 500 MB |
| Max video duration | 2 minutes (checked in the browser) |
| Photo preview | 1600px long edge, JPEG, 3 MB max |
| Chunk size | 24 MiB |

`wrangler.jsonc` also defines a rate limiter (`UPLOAD_RATE_LIMITER`, 60 requests/60s per key). Upload starts are keyed by IP; chunks are keyed by upload session so one large video does not block other guests behind the same venue Wi-Fi.

## Seating chart (`/seating-chart/`)

The guest-facing **Find Your Seat** page is merged into this Worker as static files under `public/seating-chart/`, served at:

```text
https://wedding.neucere.com/seating-chart/
```

Guests can search their name to see their pet-named table and tap tables on the chart to see who is seated there. It is public and intentionally has no pin or login. It has its own **“← Back to wedding page”** link at the top, and the main page has a large **Find Your Seat** button at the top linking here.

- **Separate guest QR code:** `https://wedding.neucere.com/seating-chart/` (include the trailing slash to avoid the `307` redirect from `/seating-chart`).
- **Guest list:** `public/seating-chart/guests.csv` with `guest_name,table` columns. `table` must match a pet name in `data.js`. The page fetches this file relative to `/seating-chart/`.
- **Table layout and pet photos:** `public/seating-chart/data.js` and `public/seating-chart/pets_small/` (23 JPGs, all referenced by `data.js`). Keep file paths relative, as they are now.
- **Page code:** `index.html`, `styles.css`, and `script.js` in `public/seating-chart/`.
- **Privacy note:** `guests.csv` is a public static file by design in this version. Anyone with the URL can download it and read all guest names, and it is committed to the public GitHub repository. Do not put private information in it.

No separate Worker, DNS record, Turnstile widget, or Access policy is required for the seating chart. The existing Worker serves `/seating-chart/` as static assets, and Cloudflare Access only covers `/admin`.

## Admin gallery

The gallery lives at `/admin/` and its API under `/admin/api/*`. It lists completed uploads newest first, with filters for photos and videos, image previews, video playback, original downloads, and permanent delete.

**Protect `/admin` with Cloudflare Access before sharing the page.** Without an Access policy, anyone who knows the URL could open the gallery. See setup step 6 below.

Access enforces the email sign-in at Cloudflare's edge before requests reach the admin page or admin APIs, so the Worker does not implement a separate login. The admin routes are not otherwise protected — do not share or print the `/admin/` URL with guests.

## Cloudflare setup

### 1. Workers Paid

Enable **Workers Paid** ($5/month) in the Cloudflare dashboard.

### 2. Create the R2 bucket

Create a private R2 bucket named **`wedding-guest-uploads`**. Leave public access disabled.

The bucket is bound to the Worker in `wrangler.jsonc` as `PHOTOS`. The bucket must exist before the Worker deploys, or the build will fail on the binding.

### 3. Create a Turnstile widget

Create a Turnstile widget with hostname **`wedding.neucere.com`** (and optionally `wedding-page.neucere1.workers.dev` while the fallback URL is in use). Keep the Site Key and Secret Key.

### 4. Connect the repository to Workers Builds

1. In Cloudflare: **Workers & Pages → Create application → GitHub**.
2. Select `eneucere/wedding-page`.
3. Worker name: **`wedding-page`** (must match `wrangler.jsonc`).
4. Production branch: `main`.
5. Build command: `npm run build` (or blank).
6. Deploy command: `npx wrangler deploy`.
7. Save and deploy.

The Worker's default address is `https://wedding-page.<your-account-subdomain>.workers.dev`.

To serve it on the custom domain, open the Worker's **Settings → Domains & Routes → Add → Custom Domain** and add **`wedding.neucere.com`**. Cloudflare creates the DNS record and certificate automatically. The canonical site is then:

```text
https://wedding.neucere.com/
```

The `neucere.com` zone must be active in the same Cloudflare account. Every push to `main` redeploys both addresses. If the Worker already exists in Cloudflare under a different name, rename either the Worker or the `name` field in `wrangler.jsonc` so they match.

Generate the guest QR code for **`https://wedding.neucere.com/`**, not the `workers.dev` address.

### 5. Runtime variables and secrets

In the Worker: **Settings → Variables and Secrets**:

| Name | Type | Value |
|---|---|---|
| `TURNSTILE_SITE_KEY` | Plain text | Turnstile Site Key |
| `TURNSTILE_SECRET_KEY` | Secret | Turnstile Secret Key |

No R2 credentials are needed at runtime. The uploader section stays hidden until the bucket binding and both Turnstile values are present.

### 6. Protect `/admin` with Cloudflare Access

In **Zero Trust → Access → Applications → Add an application → Self-hosted**:

- **Application name:** `Wedding Admin`
- **Domain:** `wedding.neucere.com` (add `wedding-page.neucere1.workers.dev` as a second public hostname only if the fallback URL should stay protected too)
- **Path:** `admin` (covers `/admin` and its subpaths; if the UI asks for separate paths, add `admin` and `admin/*`)
- **Session duration:** one week or one month
- **Identity provider:** One-time PIN
- **Policy:** Allow → Include → Emails → your email addresses

Verify in a private browser window that `/admin/` prompts for email sign-in while `/` remains public.

### Do not make the R2 bucket public

Everything is served through the Worker. The bucket itself needs no CORS policy, custom domain, or public `r2.dev` URL.

## Local development

Requires Node.js 22.19+.

```powershell
npm install
Copy-Item .dev.vars.example .dev.vars
npm run dev
```

Then open <http://localhost:8787>. The example `.dev.vars` uses Cloudflare's Turnstile test keys, so uploads work without creating a widget. Local R2 data is stored under `.wrangler/` (ignored by Git).

To inspect the local gallery while developing, visit <http://localhost:8787/admin/>. Access is not active locally.

Useful checks:

```powershell
npm run build                 # no-op validation script used by Workers Builds
npx wrangler deploy --dry-run # bundle and validate bindings without deploying
```

To preview only the static page without the Worker:

```powershell
python -m http.server 4173 --directory public
```

## Project layout

```text
public/                     Static assets served by the Worker
  index.html                Honeymoon cards + upload section
  styles.css                Page styles
  upload.js                 Upload UI, image previews, chunked uploads, Turnstile
  admin/
    index.html              Admin gallery shell (Access-protected)
    admin.css               Admin gallery styles
    admin.js                Admin list, filters, lightbox, download, delete
  seating-chart/            Guest-facing "Find Your Seat" static page (/seating-chart/)
    index.html              Search bar + pet-table chart
    styles.css              Seating chart styles
    script.js               Renders chart, loads guests.csv, powers search
    data.js                 Pet table names + photo paths
    guests.csv              Public guest list (guest_name,table)
    pets_small/             Pet table photos (23 JPGs)
  assets/                   QR codes, favicon, bundled fonts + licenses
src/
  index.js                  Worker entry point and routing
  uploads.js                Upload start/part/preview/complete handlers
  admin.js                  Admin gallery APIs
  storage.js                R2 metadata helpers and file signature checks
  turnstile.js              Server-side Turnstile verification
  http.js                   JSON/error helpers and input sanitizing
  constants.js              Upload limits, MIME types, chunk size
wrangler.jsonc              Worker name, static assets, R2 binding, rate limiter
package.json                Wrangler scripts and dev dependency
.dev.vars.example           Local-only Turnstile test keys
README.md
LICENSE                     Apache License 2.0
```

## Privacy notes

- Guests cannot see other guests' uploads; only `/admin` (behind Access) can list or download them.
- R2 object keys use random UUIDs and are never exposed publicly.
- Images display a generic file-type icon if the browser cannot preview a format (for example HEIC in some desktop browsers); the original file is still available in the admin gallery.
- The QR codes and payment links are embedded in the public page, so share the page URL and guest QR code thoughtfully.
- The seating chart is public by design: guest names and table assignments are in `public/seating-chart/guests.csv`, which anyone can download from `https://wedding.neucere.com/seating-chart/guests.csv` (and from the public GitHub repo). Keep that in mind before adding any sensitive information.
- Incomplete multipart uploads left by abandoned sessions are automatically aborted by R2 after 7 days.
