export function metaKey(id) {
  return `meta/${id}.json`;
}

export function customFromMeta(meta) {
  return {
    v: "1",
    id: meta.id,
    status: meta.status,
    createdAt: meta.createdAt || "",
    uploadedAt: meta.uploadedAt || "",
    guestName: meta.guestName || "",
    kind: meta.kind || "",
    name: meta.original?.name || "",
    type: meta.original?.type || "",
    ext: meta.original?.ext || "",
    size: String(meta.original?.size || 0),
    durationSeconds: meta.durationSeconds == null ? "" : String(meta.durationSeconds),
    hasPreview: meta.preview ? "1" : "0",
  };
}

export async function putMeta(env, meta) {
  return env.PHOTOS.put(metaKey(meta.id), JSON.stringify(meta), {
    httpMetadata: { contentType: "application/json" },
    customMetadata: customFromMeta(meta),
  });
}

export async function getMeta(env, id) {
  const object = await env.PHOTOS.get(metaKey(id));
  if (!object) return null;
  try {
    return await object.json();
  } catch {
    return null;
  }
}

function ascii(bytes, start, length) {
  let out = "";
  const end = Math.min(bytes.length, start + length);
  for (let i = start; i < end; i += 1) out += String.fromCharCode(bytes[i]);
  return out;
}

export function matchesSignature(type, bytes) {
  if (!bytes || bytes.length < 4) return false;

  switch (type) {
    case "image/jpeg":
      return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

    case "image/png":
      return (
        bytes.length >= 8 &&
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47 &&
        bytes[4] === 0x0d &&
        bytes[5] === 0x0a &&
        bytes[6] === 0x1a &&
        bytes[7] === 0x0a
      );

    case "image/gif": {
      const header = ascii(bytes, 0, 6);
      return header === "GIF87a" || header === "GIF89a";
    }

    case "image/webp":
      return bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP";

    case "image/heic":
    case "image/heif":
    case "image/avif":
      return bytes.length >= 12 && ascii(bytes, 4, 4) === "ftyp";

    case "video/webm":
      return bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;

    case "video/mp4":
    case "video/quicktime": {
      const tag = ascii(bytes, 4, 4);
      return ["ftyp", "moov", "mdat", "wide", "free", "skip"].includes(tag);
    }

    default:
      return false;
  }
}
