export interface ExtractedAudioMetadata {
  title: string | null;
  artist: string | null;
  artworkDataUrl: string | null;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function detectImageMime(bytes: Uint8Array, fallback = 'image/jpeg'): string {
  if (bytes.length >= 4) {
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
      return 'image/png';
    }
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return 'image/jpeg';
    }
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
      return 'image/gif';
    }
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
      return 'image/webp';
    }
  }
  return fallback;
}

function toArtworkDataUrl(bytes: Uint8Array, mimeHint?: string): string | null {
  if (bytes.length < 16) return null;
  const cleanMime =
    mimeHint && mimeHint.startsWith('image/') ? mimeHint : detectImageMime(bytes);
  return `data:${cleanMime};base64,${uint8ToBase64(bytes)}`;
}

function decodeTextBytes(bytes: Uint8Array, encodingByte: number): string {
  if (bytes.length === 0) return '';
  try {
    if (encodingByte === 0) {
      return new TextDecoder('iso-8859-1').decode(bytes).replace(/\0+$/, '').trim();
    }
    if (encodingByte === 1) {
      if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
        return new TextDecoder('utf-16be').decode(bytes.subarray(2)).replace(/\0+$/, '').trim();
      }
      if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
        return new TextDecoder('utf-16le').decode(bytes.subarray(2)).replace(/\0+$/, '').trim();
      }
      return new TextDecoder('utf-16le').decode(bytes).replace(/\0+$/, '').trim();
    }
    if (encodingByte === 2) {
      return new TextDecoder('utf-16be').decode(bytes).replace(/\0+$/, '').trim();
    }
    return new TextDecoder('utf-8').decode(bytes).replace(/\0+$/, '').trim();
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes).replace(/\0+$/, '').trim();
  }
}

function readSyncSafeInt(b: Uint8Array, offset: number): number {
  return (
    ((b[offset] & 0x7f) << 21) |
    ((b[offset + 1] & 0x7f) << 14) |
    ((b[offset + 2] & 0x7f) << 7) |
    (b[offset + 3] & 0x7f)
  );
}

function readUint32BE(b: Uint8Array, offset: number): number {
  return (
    ((b[offset] << 24) >>> 0) +
    (b[offset + 1] << 16) +
    (b[offset + 2] << 8) +
    b[offset + 3]
  );
}

function readUint24BE(b: Uint8Array, offset: number): number {
  return (b[offset] << 16) | (b[offset + 1] << 8) | b[offset + 2];
}

function readAscii(b: Uint8Array, start: number, len: number): string {
  let out = '';
  const end = Math.min(b.length, start + len);
  for (let i = start; i < end; i++) {
    out += String.fromCharCode(b[i]);
  }
  return out;
}

function removeId3Unsync(bytes: Uint8Array): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < bytes.length; i++) {
    out.push(bytes[i]);
    if (bytes[i] === 0xff && i + 1 < bytes.length && bytes[i + 1] === 0x00) {
      i++;
    }
  }
  return new Uint8Array(out);
}

function skipNullTerminated(bytes: Uint8Array, start: number, twoByte: boolean): number {
  if (twoByte) {
    let i = start;
    while (i + 1 < bytes.length) {
      if (bytes[i] === 0 && bytes[i + 1] === 0) return i + 2;
      i += 2;
    }
    return bytes.length;
  }
  let i = start;
  while (i < bytes.length) {
    if (bytes[i] === 0) return i + 1;
    i++;
  }
  return bytes.length;
}

function parseId3v2(bytes: Uint8Array): ExtractedAudioMetadata {
  const result: ExtractedAudioMetadata = { title: null, artist: null, artworkDataUrl: null };
  if (bytes.length < 10 || bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) {
    return result;
  }

  const majorVersion = bytes[3];
  const tagFlags = bytes[5];
  const tagSize = readSyncSafeInt(bytes, 6);
  const tagEnd = Math.min(bytes.length, 10 + tagSize);

  let pos = 10;
  // Extended header in v2.3 / v2.4
  if ((tagFlags & 0x40) !== 0 && pos + 4 <= tagEnd) {
    const extSize =
      majorVersion === 4 ? readSyncSafeInt(bytes, pos) : readUint32BE(bytes, pos) + 4;
    pos += Math.max(4, extSize);
  }

  const globalUnsync = (tagFlags & 0x80) !== 0;

  while (pos < tagEnd) {
    if (bytes[pos] === 0) break;

    let frameId = '';
    let frameSize = 0;
    let frameFlags = 0;

    if (majorVersion === 2) {
      if (pos + 6 > tagEnd) break;
      frameId = readAscii(bytes, pos, 3);
      frameSize = readUint24BE(bytes, pos + 3);
      pos += 6;
    } else {
      if (pos + 10 > tagEnd) break;
      frameId = readAscii(bytes, pos, 4);
      frameSize =
        majorVersion === 4 ? readSyncSafeInt(bytes, pos + 4) : readUint32BE(bytes, pos + 4);
      frameFlags = (bytes[pos + 8] << 8) | bytes[pos + 9];
      pos += 10;
    }

    if (frameSize <= 0 || pos + frameSize > tagEnd) break;

    let payload = bytes.subarray(pos, pos + frameSize);
    pos += frameSize;

    const frameUnsync = globalUnsync || (majorVersion === 4 && (frameFlags & 0x0002) !== 0);
    if (frameUnsync) {
      payload = removeId3Unsync(payload);
    }

    if ((frameId === 'TIT2' || frameId === 'TT2') && payload.length > 1 && !result.title) {
      const parsed = decodeTextBytes(payload.subarray(1), payload[0]);
      if (parsed) result.title = parsed;
    } else if ((frameId === 'TPE1' || frameId === 'TP1') && payload.length > 1 && !result.artist) {
      const parsed = decodeTextBytes(payload.subarray(1), payload[0]);
      if (parsed) result.artist = parsed;
    } else if (frameId === 'APIC' && payload.length > 4 && !result.artworkDataUrl) {
      const encoding = payload[0];
      const mimeEnd = payload.indexOf(0, 1);
      if (mimeEnd > 0) {
        const mime = readAscii(payload, 1, mimeEnd - 1).toLowerCase();
        const afterPicType = mimeEnd + 2; // skip null + 1-byte picture type
        if (afterPicType < payload.length) {
          const isUtf16 = encoding === 1 || encoding === 2;
          const imgStart = skipNullTerminated(payload, afterPicType, isUtf16);
          if (imgStart < payload.length) {
            const normalizedMime = mime === 'jpg' ? 'image/jpeg' : mime;
            result.artworkDataUrl = toArtworkDataUrl(payload.subarray(imgStart), normalizedMime);
          }
        }
      }
    } else if (frameId === 'PIC' && payload.length > 6 && !result.artworkDataUrl) {
      const encoding = payload[0];
      const fmt = readAscii(payload, 1, 3).toLowerCase();
      const mimeHint = fmt === 'png' ? 'image/png' : 'image/jpeg';
      const afterPicType = 5; // encoding(1) + format(3) + picType(1)
      const isUtf16 = encoding === 1 || encoding === 2;
      const imgStart = skipNullTerminated(payload, afterPicType, isUtf16);
      if (imgStart < payload.length) {
        result.artworkDataUrl = toArtworkDataUrl(payload.subarray(imgStart), mimeHint);
      }
    }
  }

  return result;
}

function parseFlac(bytes: Uint8Array): ExtractedAudioMetadata {
  const result: ExtractedAudioMetadata = { title: null, artist: null, artworkDataUrl: null };
  if (
    bytes.length < 8 ||
    bytes[0] !== 0x66 ||
    bytes[1] !== 0x4c ||
    bytes[2] !== 0x61 ||
    bytes[3] !== 0x43
  ) {
    return result;
  }

  let pos = 4;
  while (pos + 4 <= bytes.length) {
    const header = bytes[pos];
    const isLast = (header & 0x80) !== 0;
    const blockType = header & 0x7f;
    const blockLen = readUint24BE(bytes, pos + 1);
    pos += 4;

    if (pos + blockLen > bytes.length) break;
    const block = bytes.subarray(pos, pos + blockLen);
    pos += blockLen;

    if (blockType === 6 && !result.artworkDataUrl && block.length >= 32) {
      let p = 4; // skip picture type
      const mimeLen = readUint32BE(block, p);
      p += 4;
      if (p + mimeLen + 4 <= block.length) {
        const mime = readAscii(block, p, mimeLen).toLowerCase();
        p += mimeLen;
        const descLen = readUint32BE(block, p);
        p += 4 + descLen + 16; // skip desc + width/height/depth/colors
        if (p + 4 <= block.length) {
          const dataLen = readUint32BE(block, p);
          p += 4;
          if (p + dataLen <= block.length) {
            result.artworkDataUrl = toArtworkDataUrl(block.subarray(p, p + dataLen), mime);
          }
        }
      }
    } else if (blockType === 4 && block.length >= 8) {
      const vendorLen =
        block[0] | (block[1] << 8) | (block[2] << 16) | ((block[3] << 24) >>> 0);
      let p = 4 + vendorLen;
      if (p + 4 <= block.length) {
        const count =
          block[p] | (block[p + 1] << 8) | (block[p + 2] << 16) | ((block[p + 3] << 24) >>> 0);
        p += 4;
        for (let i = 0; i < count && p + 4 <= block.length; i++) {
          const cLen =
            block[p] | (block[p + 1] << 8) | (block[p + 2] << 16) | ((block[p + 3] << 24) >>> 0);
          p += 4;
          if (p + cLen > block.length) break;
          const comment = new TextDecoder('utf-8').decode(block.subarray(p, p + cLen));
          p += cLen;
          const eq = comment.indexOf('=');
          if (eq > 0) {
            const key = comment.slice(0, eq).toUpperCase();
            const val = comment.slice(eq + 1).trim();
            if (key === 'TITLE' && val && !result.title) result.title = val;
            if (key === 'ARTIST' && val && !result.artist) result.artist = val;
          }
        }
      }
    }

    if (isLast) break;
  }

  return result;
}

function walkMp4Boxes(
  bytes: Uint8Array,
  start: number,
  end: number,
  out: ExtractedAudioMetadata
): void {
  let pos = start;
  while (pos + 8 <= end) {
    let size = readUint32BE(bytes, pos);
    const type = readAscii(bytes, pos + 4, 4);
    let headerSize = 8;

    if (size === 1 && pos + 16 <= end) {
      // 64-bit size (use lower 32 bits for in-memory buffer)
      size = readUint32BE(bytes, pos + 12);
      headerSize = 16;
    } else if (size === 0) {
      size = end - pos;
    }

    if (size < headerSize || pos + size > end) break;
    const contentStart = pos + headerSize;
    const contentEnd = pos + size;

    if (type === 'moov' || type === 'udta' || type === 'ilst') {
      walkMp4Boxes(bytes, contentStart, contentEnd, out);
    } else if (type === 'meta') {
      // MP4 'meta' box has a 4-byte version/flags field before child boxes
      if (contentStart + 4 < contentEnd) {
        walkMp4Boxes(bytes, contentStart + 4, contentEnd, out);
      }
    } else if (type === 'covr' || type === '\xa9nam' || type === '\xa9ART') {
      let inner = contentStart;
      while (inner + 16 <= contentEnd) {
        const dSize = readUint32BE(bytes, inner);
        const dType = readAscii(bytes, inner + 4, 4);
        if (dSize < 16 || inner + dSize > contentEnd) break;
        if (dType === 'data') {
          const dataFlags = readUint32BE(bytes, inner + 8);
          const payload = bytes.subarray(inner + 16, inner + dSize);
          if (type === 'covr' && !out.artworkDataUrl) {
            const mimeHint =
              dataFlags === 14 ? 'image/png' : dataFlags === 13 ? 'image/jpeg' : undefined;
            out.artworkDataUrl = toArtworkDataUrl(payload, mimeHint);
          } else if (type === '\xa9nam' && !out.title) {
            const txt = new TextDecoder('utf-8').decode(payload).trim();
            if (txt) out.title = txt;
          } else if (type === '\xa9ART' && !out.artist) {
            const txt = new TextDecoder('utf-8').decode(payload).trim();
            if (txt) out.artist = txt;
          }
        }
        inner += dSize;
      }
    }

    pos += size;
  }
}

export async function extractAudioMetadata(blob: Blob): Promise<ExtractedAudioMetadata> {
  const empty: ExtractedAudioMetadata = { title: null, artist: null, artworkDataUrl: null };
  try {
    // Read up to 6 MB first (covers nearly all ID3v2 / FLAC / M4A headers); fall back to full blob for trailing moov atoms in M4A
    const headSlice = blob.slice(0, Math.min(blob.size, 6 * 1024 * 1024));
    const headBytes = new Uint8Array(await headSlice.arrayBuffer());

    if (
      headBytes.length >= 10 &&
      headBytes[0] === 0x49 &&
      headBytes[1] === 0x44 &&
      headBytes[2] === 0x33
    ) {
      const id3Size = readSyncSafeInt(headBytes, 6) + 10;
      if (id3Size <= headBytes.length) {
        return parseId3v2(headBytes);
      }
      const fullBytes = new Uint8Array(await blob.arrayBuffer());
      return parseId3v2(fullBytes);
    }

    if (
      headBytes.length >= 4 &&
      headBytes[0] === 0x66 &&
      headBytes[1] === 0x4c &&
      headBytes[2] === 0x61 &&
      headBytes[3] === 0x43
    ) {
      const res = parseFlac(headBytes);
      if (!res.artworkDataUrl && blob.size > headBytes.length && blob.size <= 32 * 1024 * 1024) {
        const fullBytes = new Uint8Array(await blob.arrayBuffer());
        return parseFlac(fullBytes);
      }
      return res;
    }

    if (headBytes.length >= 12 && readAscii(headBytes, 4, 4) === 'ftyp') {
      const out: ExtractedAudioMetadata = { title: null, artist: null, artworkDataUrl: null };
      walkMp4Boxes(headBytes, 0, headBytes.length, out);
      if (!out.artworkDataUrl && blob.size > headBytes.length && blob.size <= 40 * 1024 * 1024) {
        const fullBytes = new Uint8Array(await blob.arrayBuffer());
        walkMp4Boxes(fullBytes, 0, fullBytes.length, out);
      }
      return out;
    }

    return empty;
  } catch {
    return empty;
  }
}
