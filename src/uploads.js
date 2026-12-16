import { LIMITS, resolveMediaType } from "./constants.js";
import {
  HttpError,
  cleanFileName,
  cleanGuestName,
  error,
  getClientIp,
  isUuid,
  json,
  readJson,
} from "./http.js";
import { getMeta, matchesSignature, metaKey, putMeta } from "./storage.js";
import { verifyTurnstile } from "./turnstile.js";

export function uploadsConfigured(env) {
  return Boolean(env.PHOTOS && env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY);
}

export function handleConfig(env) {
  const checks = {
    r2BucketBinding: Boolean(env.PHOTOS),
    turnstileSiteKey: Boolean(env.TURNSTILE_SITE_KEY),
    turnstileSecretKey: Boolean(env.TURNSTILE_SECRET_KEY),
  };
  const enabled = checks.r2BucketBinding && checks.turnstileSiteKey && checks.turnstileSecretKey;
  return json({
    uploadsEnabled: enabled,
    checks,
    turnstileSiteKey: enabled ? env.TURNSTILE_SITE_KEY : "",
    limits: {
      maxFiles: LIMITS.maxFiles,
      maxVideos: LIMITS.maxVideos,
      maxImageBytes: LIMITS.maxImageBytes,
      maxVideoBytes: LIMITS.maxVideoBytes,
      maxVideoDurationSeconds: LIMITS.maxVideoDurationSeconds,
      maxGuestNameLength: LIMITS.maxGuestNameLength,
      maxPreviewBytes: LIMITS.maxPreviewBytes,
      chunkSize: LIMITS.chunkSize,
    },
  });
}

function randomToken() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function parseJsonError(err) {
  if (err instanceof HttpError) return error(err.message, err.status);
  throw err;
}

export function partSize(meta, partNumber) {
  if (partNumber < meta.partCount) return meta.chunkSize;
  return meta.original.size - (meta.partCount - 1) * meta.chunkSize;
}

async function discardUpload(env, meta) {
  const keys = [metaKey(meta.id), meta.original?.key, meta.preview?.key].filter(Boolean);
  try {
    await env.PHOTOS.delete(keys);
  } catch (err) {
    console.error("Failed to clean up rejected upload", err);
  }
}

async function readPrefix(env, key, length) {
  const object = await env.PHOTOS.get(key, { range: { offset: 0, length } });
  if (!object) return new Uint8Array(0);
  return new Uint8Array(await object.arrayBuffer());
}

// ---------------------------------------------------------------------------
// POST /api/uploads/start
// Verifies Turnstile, validates metadata, and opens an R2 multipart upload per file.
// ---------------------------------------------------------------------------
export async function handleStart(request, env) {
  if (!uploadsConfigured(env)) {
    return error("Photo sharing is not available right now.", 503);
  }

  const ip = getClientIp(request);
  if (env.UPLOAD_RATE_LIMITER) {
    const { success } = await env.UPLOAD_RATE_LIMITER.limit({ key: `start:${ip}` });
    if (!success) {
      return json(
        { error: "Too many upload attempts. Please wait a minute and try again." },
        429,
        { "Retry-After": "60" },
      );
    }
  }

  let body;
  try {
    body = await readJson(request, LIMITS.maxJsonBytes);
  } catch (err) {
    return parseJsonError(err);
  }

  if (!body || typeof body !== "object" || !Array.isArray(body.items)) {
    return error("Invalid upload request.", 400);
  }
  if (body.items.length < 1) {
    return error("Choose at least one photo or video.", 400);
  }
  if (body.items.length > LIMITS.maxFiles) {
    return error(`You can upload up to ${LIMITS.maxFiles} files at once.`, 400);
  }

  const verification = await verifyTurnstile(env, body.turnstileToken, ip);
  if (!verification.ok) {
    if (verification.reason === "not_configured") {
      return error("Photo sharing is not available right now.", 503);
    }
    return error("Verification failed. Please refresh the page and try again.", 403);
  }

  const guestName = cleanGuestName(body.guestName);
  const createdAt = new Date().toISOString();
  const monthPath = createdAt.slice(0, 7);
  const prepared = [];
  let videoCount = 0;

  for (const item of body.items) {
    if (!item || typeof item !== "object") {
      return error("Invalid upload request.", 400);
    }

    const originalName = cleanFileName(item.name);
    const resolved = resolveMediaType(item.type, originalName);
    if (!resolved) {
      return error(`"${originalName}" is not a supported photo or video type.`, 400);
    }
    if (item.kind && item.kind !== resolved.kind) {
      return error(`"${originalName}" does not match its file type.`, 400);
    }

    const size = Number(item.size);
    if (!Number.isSafeInteger(size) || size <= 0) {
      return error(`"${originalName}" has an invalid file size.`, 400);
    }

    const maxBytes = resolved.kind === "video" ? LIMITS.maxVideoBytes : LIMITS.maxImageBytes;
    if (size > maxBytes) {
      const limitLabel = resolved.kind === "video" ? "500 MB" : "50 MB";
      return error(`"${originalName}" is larger than the ${limitLabel} limit.`, 400);
    }

    let durationSeconds = null;
    if (resolved.kind === "video") {
      videoCount += 1;
      if (videoCount > LIMITS.maxVideos) {
        return error(`You can upload up to ${LIMITS.maxVideos} videos at once.`, 400);
      }
      if (item.durationSeconds != null) {
        const parsedDuration = Number(item.durationSeconds);
        if (Number.isFinite(parsedDuration) && parsedDuration > 0) {
          if (parsedDuration > LIMITS.maxVideoDurationSeconds) {
            return error(
              `"${originalName}" is longer than ${Math.round(LIMITS.maxVideoDurationSeconds / 60)} minutes.`,
              400,
            );
          }
          durationSeconds = Math.round(parsedDuration * 10) / 10;
        }
      }
    }

    let previewSize = null;
    if (resolved.kind === "image" && item.preview != null) {
      if (!item.preview || typeof item.preview !== "object" || item.preview.type !== "image/jpeg") {
        return error(`"${originalName}" has an invalid preview image.`, 400);
      }
      const parsedPreviewSize = Number(item.preview.size);
      if (
        !Number.isSafeInteger(parsedPreviewSize) ||
        parsedPreviewSize <= 0 ||
        parsedPreviewSize > LIMITS.maxPreviewBytes
      ) {
        return error(`"${originalName}" has an invalid preview image.`, 400);
      }
      previewSize = parsedPreviewSize;
    }

    const partCount = Math.ceil(size / LIMITS.chunkSize);
    if (partCount < 1 || partCount > 10000) {
      return error(`"${originalName}" has an unsupported file size.`, 400);
    }

    const id = crypto.randomUUID();
    prepared.push({
      id,
      kind: resolved.kind,
      type: resolved.type,
      ext: resolved.ext,
      originalName,
      size,
      durationSeconds,
      previewSize,
      partCount,
      originalKey: `originals/${monthPath}/${id}.${resolved.ext}`,
      previewKey: previewSize ? `previews/${monthPath}/${id}.jpg` : null,
      uploadToken: randomToken(),
    });
  }

  const created = [];
  const responseItems = [];

  try {
    for (const item of prepared) {
      const multipart = await env.PHOTOS.createMultipartUpload(item.originalKey, {
        httpMetadata: { contentType: item.type },
      });
      created.push({ id: item.id, key: item.originalKey, uploadId: multipart.uploadId });

      const meta = {
        version: 2,
        id: item.id,
        status: "pending",
        createdAt,
        uploadedAt: null,
        guestName,
        kind: item.kind,
        original: {
          key: item.originalKey,
          name: item.originalName,
          type: item.type,
          ext: item.ext,
          size: item.size,
          uploadId: multipart.uploadId,
        },
        durationSeconds: item.durationSeconds,
        preview: item.previewKey
          ? { key: item.previewKey, type: "image/jpeg", size: item.previewSize }
          : null,
        uploadToken: item.uploadToken,
        chunkSize: LIMITS.chunkSize,
        partCount: item.partCount,
      };
      await putMeta(env, meta);

      responseItems.push({
        id: item.id,
        uploadToken: item.uploadToken,
        chunkSize: LIMITS.chunkSize,
        partCount: item.partCount,
        hasPreview: Boolean(item.previewKey),
      });
    }
  } catch (err) {
    console.error("Failed to start upload", err);
    for (const entry of created) {
      try {
        await env.PHOTOS.resumeMultipartUpload(entry.key, entry.uploadId).abort();
      } catch {
        // Ignore cleanup errors.
      }
      try {
        await env.PHOTOS.delete(metaKey(entry.id));
      } catch {
        // Ignore cleanup errors.
      }
    }
    return error("Could not start the upload. Please try again.", 500);
  }

  return json({ items: responseItems });
}

// ---------------------------------------------------------------------------
// PUT /api/uploads/part?id=<uuid>&part=<n>
// Streams one chunk (24 MiB or the final remainder) into the R2 multipart upload.
// ---------------------------------------------------------------------------
export async function handlePart(request, env) {
  if (!uploadsConfigured(env)) {
    return error("Photo sharing is not available right now.", 503);
  }

  const url = new URL(request.url);
  const id = url.searchParams.get("id") || "";
  const partNumber = Number(url.searchParams.get("part") || "0");
  if (!isUuid(id)) return error("Invalid upload.", 400);

  const meta = await getMeta(env, id);
  if (!meta || meta.status !== "pending") {
    return error("This upload is no longer active. Please start again.", 404);
  }
  if (!timingSafeEqual(request.headers.get("x-upload-token") || "", meta.uploadToken || "")) {
    return error("Invalid upload session.", 403);
  }
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > meta.partCount) {
    return error("Invalid upload chunk.", 400);
  }

  if (env.UPLOAD_RATE_LIMITER) {
    const { success } = await env.UPLOAD_RATE_LIMITER.limit({ key: `part:${meta.original.uploadId}` });
    if (!success) {
      return json(
        { error: "This upload is moving too quickly. Please wait a moment and try again." },
        429,
        { "Retry-After": "60" },
      );
    }
  }

  const expectedLength = partSize(meta, partNumber);
  const lengthHeader = request.headers.get("content-length");
  if (lengthHeader !== null) {
    const declaredLength = Number(lengthHeader);
    if (!Number.isFinite(declaredLength) || declaredLength !== expectedLength) {
      return error("Upload chunk size did not match. Please try again.", 400);
    }
  }
  if (!request.body) {
    return error("Upload chunk is empty.", 400);
  }

  try {
    const upload = env.PHOTOS.resumeMultipartUpload(meta.original.key, meta.original.uploadId);
    const uploaded = await upload.uploadPart(partNumber, request.body);
    return json({ ok: true, partNumber: uploaded.partNumber, etag: uploaded.etag });
  } catch (err) {
    console.error("R2 uploadPart failed", err);
    return error("Could not save that part of the upload. Please try again.", 500);
  }
}

// ---------------------------------------------------------------------------
// PUT /api/uploads/preview?id=<uuid>
// Stores the small JPEG preview generated in the browser.
// ---------------------------------------------------------------------------
export async function handlePreview(request, env) {
  if (!uploadsConfigured(env)) {
    return error("Photo sharing is not available right now.", 503);
  }

  const url = new URL(request.url);
  const id = url.searchParams.get("id") || "";
  if (!isUuid(id)) return error("Invalid upload.", 400);

  const meta = await getMeta(env, id);
  if (!meta || meta.status !== "pending" || !meta.preview?.key) {
    return error("This upload is no longer active. Please start again.", 404);
  }
  if (!timingSafeEqual(request.headers.get("x-upload-token") || "", meta.uploadToken || "")) {
    return error("Invalid upload session.", 403);
  }

  const contentType = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (contentType !== "image/jpeg") {
    return error("Preview must be a JPEG image.", 400);
  }

  let bytes;
  try {
    bytes = new Uint8Array(await request.arrayBuffer());
  } catch {
    return error("Could not read the preview image.", 400);
  }
  if (
    bytes.byteLength === 0 ||
    bytes.byteLength > LIMITS.maxPreviewBytes ||
    bytes[0] !== 0xff ||
    bytes[1] !== 0xd8 ||
    bytes[2] !== 0xff
  ) {
    return error("Invalid preview image.", 400);
  }

  try {
    await env.PHOTOS.put(meta.preview.key, bytes, {
      httpMetadata: { contentType: "image/jpeg" },
    });
    return json({ ok: true });
  } catch (err) {
    console.error("R2 preview put failed", err);
    return error("Could not store the preview image.", 500);
  }
}

function validParts(parts, partCount) {
  if (!Array.isArray(parts) || parts.length !== partCount) return null;
  const seen = new Set();
  const clean = [];
  for (const part of parts) {
    if (!part || typeof part !== "object") return null;
    const partNumber = Number(part.partNumber);
    const etag = part.etag;
    if (
      !Number.isInteger(partNumber) ||
      partNumber < 1 ||
      partNumber > partCount ||
      seen.has(partNumber) ||
      typeof etag !== "string" ||
      etag.length < 1 ||
      etag.length > 512
    ) {
      return null;
    }
    seen.add(partNumber);
    clean.push({ partNumber, etag });
  }
  clean.sort((a, b) => a.partNumber - b.partNumber);
  return clean;
}

async function completeOne(env, entry) {
  if (!entry || typeof entry !== "object" || !isUuid(entry.id)) {
    return { id: entry?.id, ok: false, error: "Invalid upload." };
  }
  const id = entry.id;
  const meta = await getMeta(env, id);
  if (!meta) {
    return { id, ok: false, error: "Upload was not found." };
  }
  if (!timingSafeEqual(String(entry.uploadToken || ""), meta.uploadToken || "")) {
    return { id, ok: false, error: "Invalid upload session." };
  }
  if (meta.status === "complete") {
    return { id, ok: true };
  }
  if (meta.status !== "pending") {
    return { id, ok: false, error: "Upload is no longer valid." };
  }

  const parts = validParts(entry.parts, meta.partCount);
  if (!parts) {
    return { id, ok: false, error: "The upload is incomplete. Please try again." };
  }

  const upload = env.PHOTOS.resumeMultipartUpload(meta.original.key, meta.original.uploadId);
  let object;
  try {
    object = await upload.complete(parts);
  } catch (err) {
    console.error("R2 multipart complete failed", err);
    try {
      await upload.abort();
    } catch {
      // Ignore abort errors; the upload may already be closed.
    }
    await discardUpload(env, meta);
    return { id, ok: false, error: "The upload could not be finalized. Please try again." };
  }

  const maxBytes = meta.kind === "video" ? LIMITS.maxVideoBytes : LIMITS.maxImageBytes;
  if (!object || !object.size || object.size !== meta.original.size || object.size > maxBytes) {
    await discardUpload(env, meta);
    return { id, ok: false, error: "The uploaded file size did not match. Please try again." };
  }

  const prefix = await readPrefix(env, meta.original.key, 32);
  if (!matchesSignature(meta.original.type, prefix)) {
    await discardUpload(env, meta);
    return { id, ok: false, error: "The file contents did not match its type." };
  }

  if (meta.preview) {
    const previewHead = await env.PHOTOS.head(meta.preview.key);
    if (previewHead && previewHead.size > 0 && previewHead.size <= LIMITS.maxPreviewBytes) {
      const previewPrefix = await readPrefix(env, meta.preview.key, 3);
      const isJpeg =
        previewPrefix.length >= 3 &&
        previewPrefix[0] === 0xff &&
        previewPrefix[1] === 0xd8 &&
        previewPrefix[2] === 0xff;
      if (isJpeg) {
        meta.preview.size = previewHead.size;
      } else {
        await env.PHOTOS.delete(meta.preview.key).catch(() => {});
        meta.preview = null;
      }
    } else {
      if (previewHead) await env.PHOTOS.delete(meta.preview.key).catch(() => {});
      meta.preview = null;
    }
  }

  delete meta.original.uploadId;
  delete meta.uploadToken;
  delete meta.chunkSize;
  delete meta.partCount;
  meta.status = "complete";
  meta.uploadedAt = new Date().toISOString();
  await putMeta(env, meta);
  return { id, ok: true };
}

// ---------------------------------------------------------------------------
// POST /api/uploads/complete
// Finalizes multipart uploads after every chunk has arrived, then verifies size/type.
// ---------------------------------------------------------------------------
export async function handleComplete(request, env) {
  if (!uploadsConfigured(env)) {
    return error("Photo sharing is not available right now.", 503);
  }

  let body;
  try {
    body = await readJson(request, 100_000);
  } catch (err) {
    return parseJsonError(err);
  }

  if (!body || !Array.isArray(body.items) || body.items.length < 1) {
    return error("Invalid request.", 400);
  }
  if (body.items.length > LIMITS.maxFiles) {
    return error("Too many items in one request.", 400);
  }

  const results = [];
  for (const entry of body.items) {
    results.push(await completeOne(env, entry));
  }
  return json({ results });
}
