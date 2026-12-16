# Our Honeymoon Fund — Wedding Page

A Cloudflare Worker that serves our wedding page: honeymoon fund QR codes for **Venmo** and **Zelle**, with a guest photo and video upload section planned next.

## Current status

- The static wedding page lives in `public/` and is served by the Worker in `src/index.js`.
- The guest upload form, R2 storage integration, and `/admin` gallery are not built yet.
- No R2 binding, Turnstile keys, or secrets are required for this initial deploy.

## Project layout

```
public/                 Static site served by the Worker
  index.html            Page content
  styles.css            Layout, colors, typography, responsive rules
  assets/               QR codes, favicon, bundled fonts + licenses
src/
  index.js              Cloudflare Worker entry point (currently serves static assets)
wrangler.jsonc          Worker configuration — name, entry point, static assets
package.json            Wrangler scripts and local dev dependency
LICENSE                 Apache License 2.0
```

## Preview locally

No build step is needed to view the static page. From the project root:

```powershell
python -m http.server 4173 --directory public
```

Then visit <http://localhost:4173>.

To run the actual Worker locally, install Node.js 22.19+ and run:

```powershell
npm install
npm run dev
```

Then visit <http://localhost:8787>.

## Deploying with Cloudflare Workers Builds

The Worker name in `wrangler.jsonc` is **`wedding-page`**. The Worker name in the Cloudflare dashboard must match it.

1. In the Cloudflare dashboard, open **Workers & Pages → Create application → GitHub**.
2. Select the `eneucere/wedding-page` repository.
3. Use these build settings:
   - **Project name:** `wedding-page`
   - **Production branch:** `main`
   - **Root directory:** leave blank
   - **Build command:** `npm run build` (or leave blank)
   - **Deploy command:** `npx wrangler deploy`
4. Select **Save and Deploy**.

The site will be available at:

```text
https://wedding-page.<your-account-subdomain>.workers.dev
```

Every push to `main` triggers a new deploy. Use that final URL to generate the guest QR code.

## Planned upload setup

The guest upload feature will use:

- **R2 bucket:** `wedding-guest-uploads`, bound to the Worker as `PHOTOS`
- **Worker secrets:** `TURNSTILE_SECRET_KEY`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`
- **Plain variable:** `TURNSTILE_SITE_KEY`
- **Cloudflare Access** on `/admin` for the private gallery for the couple only

Guests will upload without needing an account, can optionally enter their name, and cannot browse other guests' uploads. Originals are stored untouched; smaller previews are generated only for the admin gallery.

## Page content

- **Venmo:** Everett Neucere · 281-923-3901 · @EverettNeucere, with QR code and **Open Venmo** button
- **Zelle:** Mairegem Lampong · 346-857-8797, with bold **Scan the code in the app.** instruction and QR code

Both QR codes were cropped from the supplied screenshots and verified to decode correctly at desktop and phone sizes.

## License

Apache License 2.0 — see `LICENSE`.
