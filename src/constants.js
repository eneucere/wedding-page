export const LIMITS = Object.freeze({
  maxFiles: 20,
  maxVideos: 3,
  maxImageBytes: 50 * 1024 * 1024,
  maxVideoBytes: 500 * 1024 * 1024,
  maxVideoDurationSeconds: 120,
  maxGuestNameLength: 80,
  maxPreviewBytes: 3 * 1024 * 1024,
  chunkSize: 24 * 1024 * 1024,
  maxJsonBytes: 100 * 1024,
});

export const IMAGE_TYPES = Object.freeze({
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
  "image/gif": "gif",
  "image/avif": "avif",
});

export const VIDEO_TYPES = Object.freeze({
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
});

export const TYPE_ALIASES = Object.freeze({
  "image/jpg": "image/jpeg",
  "image/pjpeg": "image/jpeg",
  "video/x-m4v": "video/mp4",
  "video/m4v": "video/mp4",
});

export const EXTENSION_TO_TYPE = Object.freeze({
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
});

export function resolveMediaType(rawType, fileName) {
  let type = String(rawType || "").trim().toLowerCase();
  if (TYPE_ALIASES[type]) type = TYPE_ALIASES[type];

  if (IMAGE_TYPES[type]) {
    return { kind: "image", type, ext: IMAGE_TYPES[type] };
  }
  if (VIDEO_TYPES[type]) {
    return { kind: "video", type, ext: VIDEO_TYPES[type] };
  }

  const name = String(fileName || "");
  const dot = name.lastIndexOf(".");
  const ext = dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
  const fromExt = EXTENSION_TO_TYPE[ext];
  if (fromExt && IMAGE_TYPES[fromExt]) {
    return { kind: "image", type: fromExt, ext: IMAGE_TYPES[fromExt] };
  }
  if (fromExt && VIDEO_TYPES[fromExt]) {
    return { kind: "video", type: fromExt, ext: VIDEO_TYPES[fromExt] };
  }
  return null;
}
