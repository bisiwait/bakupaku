export type GpsPoint = { lat: number; lng: number };

function dms(parts: number[]): number {
  const [degrees = 0, minutes = 0, seconds = 0] = parts;
  return degrees + minutes / 60 + seconds / 3600;
}

function gpsFromTiff(bytes: Uint8Array, tiffStart: number, tiffEnd: number): GpsPoint | null {
  if (tiffStart + 8 > tiffEnd) return null;
  const little = bytes[tiffStart] === 0x49 && bytes[tiffStart + 1] === 0x49;
  const big = bytes[tiffStart] === 0x4d && bytes[tiffStart + 1] === 0x4d;
  if (!little && !big) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (position: number) => view.getUint16(position, little);
  const u32 = (position: number) => view.getUint32(position, little);
  if (u16(tiffStart + 2) !== 42) return null;

  function entryValue(entry: number, type: number): number | null {
    if (entry + 12 > bytes.length) return null;
    if (u16(entry) !== type) return null;
    return u32(entry + 8);
  }

  function find(ifd: number, tag: number): number | null {
    if (ifd < tiffStart || ifd + 2 > tiffEnd) return null;
    const count = u16(ifd);
    if (ifd + 2 + count * 12 > tiffEnd) return null;
    for (let index = 0; index < count; index += 1) {
      const entry = ifd + 2 + index * 12;
      if (u16(entry) === tag) return entry;
    }
    return null;
  }

  function ascii(entry: number): string {
    const count = u32(entry + 4);
    const inline = count <= 4;
    const start = inline ? entry + 8 : tiffStart + u32(entry + 8);
    let text = "";
    for (let index = 0; index < count && start + index < bytes.length; index += 1) {
      const code = bytes[start + index];
      if (code === 0) break;
      text += String.fromCharCode(code);
    }
    return text;
  }

  function rationals(entry: number): number[] {
    const count = u32(entry + 4);
    const start = tiffStart + u32(entry + 8);
    const values: number[] = [];
    for (let index = 0; index < count; index += 1) {
      const position = start + index * 8;
      if (position + 8 > bytes.length) break;
      const denominator = u32(position + 4);
      values.push(denominator === 0 ? 0 : u32(position) / denominator);
    }
    return values;
  }

  const ifd0 = tiffStart + u32(tiffStart + 4);
  const gpsPointer = find(ifd0, 0x8825);
  if (gpsPointer == null) return null;
  const gpsOffset = entryValue(gpsPointer, 0x8825);
  if (gpsOffset == null || u16(gpsPointer + 2) !== 4) return null;
  const gps = tiffStart + gpsOffset;
  const latitudeRef = find(gps, 1);
  const latitude = find(gps, 2);
  const longitudeRef = find(gps, 3);
  const longitude = find(gps, 4);
  if (latitudeRef == null || latitude == null || longitudeRef == null || longitude == null) return null;

  let lat = dms(rationals(latitude));
  let lng = dms(rationals(longitude));
  if (ascii(latitudeRef).toUpperCase().startsWith("S")) lat *= -1;
  if (ascii(longitudeRef).toUpperCase().startsWith("W")) lng *= -1;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

export function readExifGps(bytes: Uint8Array): GpsPoint | null {
  try {
    if (bytes.length < 16 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
    let offset = 2;
    while (offset + 4 < bytes.length) {
      if (bytes[offset] !== 0xff) return null;
      const marker = bytes[offset + 1];
      if (marker === 0xda || marker === 0xd9) return null;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2;
        continue;
      }
      const segmentLength = (bytes[offset + 2] << 8) | bytes[offset + 3];
      if (segmentLength < 2 || offset + 2 + segmentLength > bytes.length) return null;
      if (marker === 0xe1) {
        const header = offset + 4;
        const exif =
          bytes[header] === 0x45 &&
          bytes[header + 1] === 0x78 &&
          bytes[header + 2] === 0x69 &&
          bytes[header + 3] === 0x66 &&
          bytes[header + 4] === 0 &&
          bytes[header + 5] === 0;
        if (exif) return gpsFromTiff(bytes, header + 6, offset + 2 + segmentLength);
      }
      offset += 2 + segmentLength;
    }
    return null;
  } catch {
    return null;
  }
}

function exifSelfCheck(): string[] {
  const errors: string[] = [];
  if (readExifGps(new Uint8Array([0x3c, 0x68, 0x74, 0x6d])) !== null) errors.push("html");

  const tiff = new Uint8Array(8 + 2 + 12 + 4 + 2 + 12 * 4 + 4 + 8 * 6);
  const view = new DataView(tiff.buffer);
  view.setUint16(0, 0x4949, true);
  view.setUint16(2, 42, true);
  view.setUint32(4, 8, true);
  view.setUint16(8, 1, true);
  view.setUint16(10, 0x8825, true);
  view.setUint16(12, 4, true);
  view.setUint32(14, 1, true);
  const gpsAt = 8 + 2 + 12 + 4;
  view.setUint32(18, gpsAt, true);
  view.setUint16(gpsAt, 4, true);
  const writeAscii = (entry: number, tag: number, text: string) => {
    view.setUint16(entry, tag, true);
    view.setUint16(entry + 2, 2, true);
    view.setUint32(entry + 4, 2, true);
    view.setUint8(entry + 8, text.charCodeAt(0));
  };
  const rationalAt = gpsAt + 2 + 12 * 4 + 4;
  const writeRationalPointer = (entry: number, tag: number, start: number) => {
    view.setUint16(entry, tag, true);
    view.setUint16(entry + 2, 5, true);
    view.setUint32(entry + 4, 3, true);
    view.setUint32(entry + 8, start, true);
  };
  writeAscii(gpsAt + 2, 1, "N");
  writeRationalPointer(gpsAt + 2 + 12, 2, rationalAt);
  writeAscii(gpsAt + 2 + 24, 3, "E");
  writeRationalPointer(gpsAt + 2 + 36, 4, rationalAt + 24);
  const writeDms = (start: number, degrees: number, minutes: number) => {
    view.setUint32(start, degrees, true);
    view.setUint32(start + 4, 1, true);
    view.setUint32(start + 8, minutes, true);
    view.setUint32(start + 12, 1, true);
    view.setUint32(start + 16, 0, true);
    view.setUint32(start + 20, 1, true);
  };
  writeDms(rationalAt, 35, 30);
  writeDms(rationalAt + 24, 139, 45);
  const jpeg = new Uint8Array(2 + 2 + 2 + 6 + tiff.length);
  jpeg[0] = 0xff;
  jpeg[1] = 0xd8;
  jpeg[2] = 0xff;
  jpeg[3] = 0xe1;
  const segmentLength = 2 + 6 + tiff.length;
  jpeg[4] = segmentLength >> 8;
  jpeg[5] = segmentLength & 0xff;
  jpeg.set([0x45, 0x78, 0x69, 0x66, 0, 0], 6);
  jpeg.set(tiff, 12);
  const point = readExifGps(jpeg);
  if (!point || Math.abs(point.lat - 35.5) > 0.0001 || Math.abs(point.lng - 139.75) > 0.0001) errors.push("gps");
  return errors;
}

const exifErrors = exifSelfCheck();
if (exifErrors.length > 0) {
  throw new Error(`Exif GPSの自己検証に失敗しました。\n${exifErrors.join("\n")}`);
}
