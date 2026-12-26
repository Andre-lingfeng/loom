// Enforce the browser's data URI contract before allocating a shared model call.
// Magic bytes and end markers catch common transport damage, not all decoding errors.
export const MAX_IMAGE_CHARS = 8_000_000;
const PNG = Buffer.from("89504e470d0a1a0a", "hex");
const IEND = Buffer.from("0000000049454e44ae426082", "hex");
const JPEG = Buffer.from("ffd8ff", "hex");

function validImage(uri: string) {
  const match = /^data:image\/(png|jpeg|webp);base64,/.exec(uri);
  if (!match) return false;
  const encoded = uri.slice(match[0].length);
  if (encoded.length < 32 || encoded.length % 4 !== 0) return false;
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.toString("base64") !== encoded) return false;
  switch (match[1]) {
    case "jpeg":
      return bytes.subarray(0, 3).equals(JPEG) && bytes.readUInt16BE(bytes.length - 2) === 0xffd9;
    case "png":
      return (
        bytes.length >= 45 &&
        bytes.subarray(0, 8).equals(PNG) &&
        bytes.toString("latin1", 12, 16) === "IHDR" &&
        bytes.subarray(-12).equals(IEND)
      );
    case "webp":
      return (
        bytes.toString("latin1", 0, 4) === "RIFF" &&
        bytes.readUInt32LE(4) + 8 === bytes.length &&
        bytes.toString("latin1", 8, 12) === "WEBP" &&
        ["VP8 ", "VP8L", "VP8X"].includes(bytes.toString("latin1", 12, 16))
      );
    default:
      return false;
  }
}

type Vision = { image: string; baseUrl?: string; apiKey?: string; model?: string };
export function readVision(value: unknown): Vision | 400 | 413 {
  if (!value || typeof value !== "object" || Array.isArray(value)) return 400;
  const body = value as Record<string, unknown>;
  const image = body.image;
  if (typeof image !== "string") return 400;
  if (image.length > MAX_IMAGE_CHARS) return 413;
  const result: Vision = { image };
  for (const field of ["apiKey", "baseUrl", "model"] as const) {
    const setting = body[field];
    if (setting === undefined) continue;
    if (typeof setting !== "string" || setting.length > 4096) return 400;
    result[field] = setting;
  }
  return validImage(image) ? result : 400;
}
