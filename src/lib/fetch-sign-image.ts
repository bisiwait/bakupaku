import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { mapPageError } from "@/lib/image-url";

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_URL_LENGTH = 4000;
const MAX_REDIRECTS = 4;

export type SignImage = { mimeType: string; base64: string };

function blockedIpv4(address: string): boolean {
  const parts = address.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function blockedIpv6(address: string): boolean {
  const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) return blockedIpv4(mapped[1]);
  const lower = address.toLowerCase();
  if (lower === "::" || lower === "::1") return true;
  const first = Number.parseInt(lower.split(":")[0] || "0", 16);
  if (!Number.isFinite(first)) return true;
  if (first >= 0xfc00 && first <= 0xfdff) return true;
  if (first >= 0xfe80 && first <= 0xfebf) return true;
  return false;
}

export function isBlockedAddress(address: string): boolean {
  if (isIP(address) === 4) return blockedIpv4(address);
  if (isIP(address) === 6) return blockedIpv6(address);
  return true;
}

function blockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (!host || host === "localhost" || host.endsWith(".localhost")) return true;
  if (host.endsWith(".local") || host.endsWith(".internal")) return true;
  if (host === "metadata.google.internal") return true;
  return isIP(host) !== 0 && isBlockedAddress(host);
}

export function inspectImageUrl(raw: string): { ok: true; url: URL } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: "画像のURLを入力してください。" };
  if (trimmed.length > MAX_URL_LENGTH) return { ok: false, error: "画像のURLが長すぎます。" };

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { ok: false, error: "画像のURLを読めませんでした。" };
  }

  if (url.protocol !== "https:") return { ok: false, error: "画像のURLは https にしてください。" };
  if (url.username || url.password) return { ok: false, error: "このURLは読み取れません。" };
  if (blockedHostname(url.hostname)) return { ok: false, error: "このURLは読み取れません。" };
  return { ok: true, url };
}

async function assertPublicHost(hostname: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (blockedHostname(hostname)) return { ok: false, error: "このURLは読み取れません。" };
  if (isIP(hostname) !== 0) return { ok: true };

  let records: { address: string }[];
  try {
    records = await lookup(hostname, { all: true, verbatim: true });
  } catch {
    return { ok: false, error: "画像のURL先を見つけられませんでした。" };
  }
  if (records.length === 0 || records.some((record) => isBlockedAddress(record.address))) {
    return { ok: false, error: "このURLは読み取れません。" };
  }
  return { ok: true };
}

function sniffMime(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return "image/gif";
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

async function readBody(response: Response): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; error: string }> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_IMAGE_BYTES) {
    return { ok: false, error: "画像は4MB以下にしてください。" };
  }
  if (!response.body) return { ok: false, error: "このURLからは画像を取得できませんでした。画像ファイルを選んでください。" };

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > MAX_IMAGE_BYTES) {
        await reader.cancel();
        return { ok: false, error: "画像は4MB以下にしてください。" };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, error: "このURLからは画像を取得できませんでした。画像ファイルを選んでください。" };
  }

  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  if (bytes.byteLength < 32) {
    return { ok: false, error: "このURLからは画像を取得できませんでした。画像ファイルを選んでください。" };
  }
  return { ok: true, bytes };
}

export async function fetchSignImage(raw: string): Promise<{ ok: true; image: SignImage } | { ok: false; error: string }> {
  const mapError = mapPageError(raw);
  if (mapError) return { ok: false, error: mapError };

  let current = inspectImageUrl(raw);
  if (!current.ok) return current;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const host = await assertPublicHost(current.url.hostname);
    if (!host.ok) return host;

    let response: Response;
    try {
      response = await fetch(current.url, {
        redirect: "manual",
        signal: AbortSignal.timeout(12_000),
        headers: { Accept: "image/avif,image/webp,image/png,image/jpeg,image/gif,*/*;q=0.1" },
      });
    } catch {
      return { ok: false, error: "このURLからは画像を取得できませんでした。画像ファイルを選んでください。" };
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location || hop === MAX_REDIRECTS) {
        return { ok: false, error: "このURLからは画像を取得できませんでした。画像ファイルを選んでください。" };
      }
      current = inspectImageUrl(new URL(location, current.url).toString());
      if (!current.ok) return current;
      continue;
    }

    if (!response.ok) {
      return { ok: false, error: "このURLからは画像を取得できませんでした。画像ファイルを選んでください。" };
    }

    const body = await readBody(response);
    if (!body.ok) return body;
    const mimeType = sniffMime(body.bytes);
    if (!mimeType) return { ok: false, error: "このURLは画像ではありません。JPEG、PNG、WebP、GIF を指定してください。" };
    return { ok: true, image: { mimeType, base64: Buffer.from(body.bytes).toString("base64") } };
  }

  return { ok: false, error: "このURLからは画像を取得できませんでした。画像ファイルを選んでください。" };
}

function fetchSignSelfCheck(): string[] {
  const errors: string[] = [];
  const rejected = [
    "http://lh3.googleusercontent.com/a",
    "https://127.0.0.1/a",
    "https://192.168.1.1/a",
    "https://169.254.169.254/latest",
    "https://user:pass@lh3.googleusercontent.com/a",
    "https://localhost/a",
  ];
  for (const url of rejected) {
    if (inspectImageUrl(url).ok) errors.push(`accepted ${url}`);
  }
  const allowed = inspectImageUrl("https://lh3.googleusercontent.com/place-photo");
  if (!allowed.ok) errors.push("google image host was rejected");
  const mapPage = mapPageError("https://www.google.com/maps/place/example");
  if (!mapPage) errors.push("map page was treated as an image");
  if (mapPageError("https://lh3.googleusercontent.com/place-photo")) errors.push("image host was treated as a map page");
  if (!isBlockedAddress("10.1.2.3") || !isBlockedAddress("::1")) errors.push("private address slipped through");
  return errors;
}

const fetchSignErrors = fetchSignSelfCheck();
if (fetchSignErrors.length > 0) {
  throw new Error(`画像URLの自己検証に失敗しました。\n${fetchSignErrors.join("\n")}`);
}
