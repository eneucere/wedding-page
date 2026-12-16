import { error, isSameOrigin, isUuid, json, methodNotAllowed } from "./http.js";
import { getMeta, metaKey } from "./storage.js";

function safeAsciiFilename(name) {
  return String(name || "upload")
    .replace(/[^\x20-\x7e]/g, "_")
    .replace(/["\\]/g, "'");
}

function encodeRfc5987(value) {
  return encodeURIComponent(value).replace(/['()*]/g, (char) => {
    return `%${char.charCodeAt(0).toString(16).toUpperCase()}`;
  });
}

function fileHeaders(type, filename, download, allowRanges) {
  return {
    "Content-Type": type,
    "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${safeAsciiFilename(filename)}"; filename*=UTF-8''${encodeRfc5987(filename)}`,
    "Cache-Control": "private, max-age=300",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow",
    "Accept-Ranges": allowRanges ? "bytes" : "none",
  };
}

function parseRange(header, total) {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return "invalid";
  const [, rawStart, rawEnd] = match;
  if (rawStart === "" && rawEnd === "") return "invalid";

  let start;
  let end;
  if (rawStart === "") {
    const suffix = Number(rawEnd);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return "invalid";
    start = Math.max(0, total - suffix);
    end = total - 1;
  } else {
    start = Number(rawStart);
    if (!Number.isSafeInteger(start) || start < 0 || start >= total) return "invalid";
    if (rawEnd === "") {
      end = total - 1;
    } else {
      end = Number(rawEnd);
      if (!Number.isSafeInteger(end) || end < start) return "invalid";
      end = Math.min(end, total - 1);
    }
  }
  return { start, end };
}

async function listPhotos(env) {
  const items = [];
  let cursor;
  let pages = 0;

  do {
    const result = await env.PHOTOS.list({
      prefix: "meta/",
      cursor,
      limit: 1000,
      include: ["customMetadata"],
    });
    for (const object of result.objects) {
      const meta = object.customMetadata || {};
      if (meta.status !== "complete" || !meta.id) continue;
      items.push({
        id: meta.id,
        guestName: meta.guestName || "",
        kind: meta.kind === "video" ? "video" : "image",
        name: meta.name || "upload",
        type: meta.type || "",
        size: Number(meta.size) || 0,
        uploadedAt: meta.uploadedAt || meta.createdAt || "",
        durationSeconds: meta.durationSeconds ? Number(meta.durationSeconds) : null,
        hasPreview: meta.hasPreview === "1",
      });
    }
    cursor = result.truncated ? result.cursor : undefined;
    pages += 1;
  } while (cursor && pages < 25);

  items.sort((a, b) => String(b.uploadedAt).localeCompare(String(a.uploadedAt)));
  return json({ items });
}

async function serveFile(request, env, id, url) {
  if (!isUuid(id)) return error("Not found.", 404);

  const meta = await getMeta(env, id);
  if (!meta || meta.status !== "complete") return error("Not found.", 404);

  const variant = url.searchParams.get("variant") || "original";
  const download = url.searchParams.get("download") === "1";

  let key;
  let type;
  let filename;
  let totalSize = 0;
  let allowRanges = false;

  if (variant === "preview") {
    if (!meta.preview || !meta.preview.key) return error("Preview not available.", 404);
    key = meta.preview.key;
    type = "image/jpeg";
    filename = `preview-${meta.id}.jpg`;
  } else if (variant === "original") {
    key = meta.original.key;
    type = meta.original.type;
    filename = meta.original.name || `upload.${meta.original.ext || "bin"}`;
    totalSize = Number(meta.original.size) || 0;
    allowRanges = true;
  } else {
    return error("Invalid file variant.", 400);
  }

  const head = await env.PHOTOS.head(key);
  if (!head) return error("Not found.", 404);

  const size = head.size;
  const range = allowRanges ? parseRange(request.headers.get("range"), size) : null;
  if (range === "invalid") {
    return new Response(null, {
      status: 416,
      headers: {
        "Content-Range": `bytes */${size}`,
        "X-Content-Type-Options": "nosniff",
        "X-Robots-Tag": "noindex, nofollow",
      },
    });
  }

  const headers = new Headers(fileHeaders(type, filename, download, allowRanges));
  if (range) {
    headers.set("Content-Length", String(range.end - range.start + 1));
    headers.set("Content-Range", `bytes ${range.start}-${range.end}/${size}`);
  } else {
    headers.set("Content-Length", String(size));
  }

  if (request.method === "HEAD") {
    return new Response(null, { status: range ? 206 : 200, headers });
  }

  let object;
  if (range) {
    object = await env.PHOTOS.get(key, {
      range: { offset: range.start, length: range.end - range.start + 1 },
    });
  } else {
    object = await env.PHOTOS.get(key);
  }
  if (!object) return error("Not found.", 404);

  return new Response(object.body, { status: range ? 206 : 200, headers });
}

async function deletePhoto(env, id) {
  if (!isUuid(id)) return error("Not found.", 404);

  const meta = await getMeta(env, id).catch(() => null);
  const keys = new Set([metaKey(id)]);
  if (meta?.original?.key) keys.add(meta.original.key);
  if (meta?.preview?.key) keys.add(meta.preview.key);

  await env.PHOTOS.delete([...keys]);
  return json({ ok: true });
}

export async function handleAdminApi(request, env) {
  if (!env.PHOTOS) {
    return error("Photo sharing is not available right now.", 503);
  }

  const url = new URL(request.url);
  const { pathname } = url;

  if (pathname === "/admin/api/photos") {
    if (request.method !== "GET") return methodNotAllowed();
    return listPhotos(env);
  }

  const fileMatch = pathname.match(/^\/admin\/api\/file\/([^/]+)$/);
  if (fileMatch) {
    if (request.method !== "GET" && request.method !== "HEAD") return methodNotAllowed();
    return serveFile(request, env, decodeURIComponent(fileMatch[1]), url);
  }

  const photoMatch = pathname.match(/^\/admin\/api\/photos\/([^/]+)$/);
  if (photoMatch) {
    if (request.method !== "DELETE") return methodNotAllowed();
    if (!isSameOrigin(request)) return error("Forbidden.", 403);
    return deletePhoto(env, decodeURIComponent(photoMatch[1]));
  }

  return error("Not found.", 404);
}
