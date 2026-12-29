// Content checks. File names and browser-sent MIME types are never trusted on their own.
export const VIDEO_FORMATS = {
  mp4: { mime: 'video/mp4', family: 'iso' },
  mov: { mime: 'video/quicktime', family: 'iso' },
  m4v: { mime: 'video/mp4', family: 'iso' },
  webm: { mime: 'video/webm', family: 'webm' },
};
const OOXML = 'application/vnd.openxmlformats-officedocument.';
export const DOCUMENT_FORMATS = {
  pdf: 'application/pdf',
  docx: `${OOXML}wordprocessingml.document`,
  xlsx: `${OOXML}spreadsheetml.sheet`,
  pptx: `${OOXML}presentationml.presentation`,
  txt: 'text/plain',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
};
const OOXML_DIR = { docx: 'word/', xlsx: 'xl/', pptx: 'ppt/' };
const ISO_TOP = ['ftyp', 'moov', 'mdat', 'free', 'skip', 'wide', 'pnot'];
const MAX_MOOV = 64 * 1024 * 1024;

export const extensionOf = (name) => /\.([a-z0-9]{1,5})$/i.exec(String(name))?.[1].toLowerCase() ?? '';
const isWebm = (b) => b.length > 4 && b.readUInt32BE(0) === 0x1a45dfa3 && b.subarray(0, 64).includes('webm');

/** Quick check of the first bytes, used to refuse a bad file before the rest is uploaded. */
export function looksLikeVideo(ext, head) {
  const family = VIDEO_FORMATS[ext]?.family;
  if (family === 'webm') return isWebm(head);
  return family === 'iso' && head.length >= 12 && ISO_TOP.includes(head.toString('latin1', 4, 8));
}

function* boxes(buf, start = 0, end = buf.length) {
  let pos = start;
  while (pos + 8 <= end) {
    let size = buf.readUInt32BE(pos);
    let header = 8;
    if (size === 1 && pos + 16 <= end) { size = Number(buf.readBigUInt64BE(pos + 8)); header = 16; }
    if (size === 0) size = end - pos;
    if (size < header || pos + size > end) return;
    yield { type: buf.toString('latin1', pos + 4, pos + 8), start: pos + header, end: pos + size };
    pos += size;
  }
}
const child = (buf, parent, type) => [...boxes(buf, parent.start, parent.end)].find((b) => b.type === type);

async function probeIso(read, size) {
  let pos = 0;
  let moov = null;
  let hasMedia = false;
  for (let count = 0; pos + 8 <= size; count += 1) {
    if (count > 100_000) return { ok: false, reason: 'The video structure is not valid' };
    const h = await read(pos, Math.min(16, size - pos));
    let len = h.readUInt32BE(0);
    const type = h.toString('latin1', 4, 8);
    if (count === 0 && !ISO_TOP.includes(type)) return { ok: false, reason: 'This is not an MP4 or MOV video' };
    if (len === 1 && h.length >= 16) len = Number(h.readBigUInt64BE(8));
    if (len === 0) len = size - pos;
    if (len < 8 || pos + len > size) return { ok: false, reason: 'The video is incomplete or damaged' };
    if (type === 'mdat' || type === 'moof') hasMedia = true;
    if (type === 'moov') {
      if (len > MAX_MOOV) return { ok: false, reason: 'The video structure is not valid' };
      moov = await read(pos, len);
    }
    pos += len;
  }
  if (!moov || !hasMedia) return { ok: false, reason: 'The video is incomplete or damaged' };

  const [root] = boxes(moov);
  const hasVideo = [...boxes(moov, root.start, root.end)].filter((b) => b.type === 'trak').some((trak) => {
    const mdia = child(moov, trak, 'mdia');
    const hdlr = mdia && child(moov, mdia, 'hdlr');
    return hdlr && moov.toString('latin1', hdlr.start + 8, hdlr.start + 12) === 'vide';
  });
  if (!hasVideo) return { ok: false, reason: 'The file has no video track' };

  let duration = null;
  const mvhd = child(moov, root, 'mvhd');
  if (mvhd) {
    const v1 = moov[mvhd.start] === 1;
    const scale = moov.readUInt32BE(mvhd.start + (v1 ? 20 : 12));
    const units = v1 ? Number(moov.readBigUInt64BE(mvhd.start + 24)) : moov.readUInt32BE(mvhd.start + 16);
    if (scale && units && units !== 0xffffffff) duration = units / scale;
  }
  return { ok: true, duration };
}

async function probeWebm(read, size) {
  const head = await read(0, Math.min(size, 1024 * 1024));
  if (!isWebm(head)) return { ok: false, reason: 'This is not a WebM video' };
  if (!['V_VP8', 'V_VP9', 'V_AV1'].some((c) => head.includes(c))) return { ok: false, reason: 'The file has no video track' };
  // Browser recordings often have no duration element; that is allowed.
  let duration = null;
  const at = head.indexOf(Buffer.from([0x44, 0x89]));
  if (at > 0 && at + 11 < head.length) {
    if (head[at + 2] === 0x88) duration = head.readDoubleBE(at + 3) / 1000;
    if (head[at + 2] === 0x84) duration = head.readFloatBE(at + 3) / 1000;
  }
  return { ok: true, duration: duration > 0 && duration < 86400 ? duration : null };
}

/** `read(start, length)` returns a Buffer, so this works for local files and S3 objects alike. */
export const probeVideo = (ext, read, size) => (VIDEO_FORMATS[ext].family === 'webm' ? probeWebm(read, size) : probeIso(read, size));

export async function probeDocument(ext, read, size) {
  const head = await read(0, Math.min(size, 8192));
  const starts = (...bytes) => bytes.every((b, i) => head[i] === b);
  let ok = false;
  if (ext === 'pdf') ok = head.subarray(0, 1024).includes('%PDF-');
  else if (ext === 'png') ok = starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
  else if (ext === 'jpg' || ext === 'jpeg') ok = starts(0xff, 0xd8, 0xff);
  else if (ext === 'txt') ok = !head.includes(0);
  else if (OOXML_DIR[ext]) {
    const length = Math.min(size, 65536);
    const tail = await read(size - length, length);
    ok = starts(0x50, 0x4b, 3, 4) && tail.includes(OOXML_DIR[ext]) && tail.includes('[Content_Types].xml');
  }
  return ok ? { ok } : { ok, reason: `The file content does not match the .${ext} format` };
}
