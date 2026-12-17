import zlib from 'node:zlib';

/**
 * Pure Node.js 22 ZIP archive builder & safe extractor (zero external dependencies, zero OS binary requirements).
 * Uses standard Deflate (method 8) + CRC32 (zlib.crc32).
 */

/**
 * Builds a standard ZIP Buffer from an array of `{ name: string, data: Buffer }`.
 * @param {Array<{ name: string, data: Buffer }>} files
 * @returns {Buffer}
 */
export function createZipBuffer(files) {
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const file of files) {
        const nameBuf = Buffer.from(file.name, 'utf8');
        const rawBuf = Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data);
        const crc = zlib.crc32(rawBuf) >>> 0;
        const compressed = zlib.deflateRawSync(rawBuf, { level: 6 });

        // Local file header (30 bytes + filename)
        const lfh = Buffer.alloc(30);
        lfh.writeUInt32LE(0x04034b50, 0); // signature
        lfh.writeUInt16LE(20, 4); // version needed
        lfh.writeUInt16LE(0x0800, 6); // UTF-8 flag
        lfh.writeUInt16LE(8, 8); // method: deflate
        lfh.writeUInt16LE(0, 10); // mod time
        lfh.writeUInt16LE(0, 12); // mod date
        lfh.writeUInt32LE(crc, 14);
        lfh.writeUInt32LE(compressed.length, 18);
        lfh.writeUInt32LE(rawBuf.length, 22);
        lfh.writeUInt16LE(nameBuf.length, 26);
        lfh.writeUInt16LE(0, 28); // extra len

        localParts.push(lfh, nameBuf, compressed);

        // Central directory header (46 bytes + filename)
        const cdh = Buffer.alloc(46);
        cdh.writeUInt32LE(0x02014b50, 0); // signature
        cdh.writeUInt16LE(20, 4); // version made by
        cdh.writeUInt16LE(20, 6); // version needed
        cdh.writeUInt16LE(0x0800, 8); // UTF-8 flag
        cdh.writeUInt16LE(8, 10); // method: deflate
        cdh.writeUInt16LE(0, 12); // mod time
        cdh.writeUInt16LE(0, 14); // mod date
        cdh.writeUInt32LE(crc, 16);
        cdh.writeUInt32LE(compressed.length, 20);
        cdh.writeUInt32LE(rawBuf.length, 24);
        cdh.writeUInt16LE(nameBuf.length, 28);
        cdh.writeUInt16LE(0, 30); // extra len
        cdh.writeUInt16LE(0, 32); // comment len
        cdh.writeUInt16LE(0, 34); // disk start
        cdh.writeUInt16LE(0, 36); // internal attrs
        cdh.writeUInt32LE(0, 38); // external attrs
        cdh.writeUInt32LE(offset, 42); // local header offset

        centralParts.push(cdh, nameBuf);
        offset += 30 + nameBuf.length + compressed.length;
    }

    const centralBuf = Buffer.concat(centralParts);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0); // EOCD signature
    eocd.writeUInt16LE(0, 4); // disk number
    eocd.writeUInt16LE(0, 6); // cd start disk
    eocd.writeUInt16LE(files.length & 0xffff, 8);
    eocd.writeUInt16LE(files.length & 0xffff, 10);
    eocd.writeUInt32LE(centralBuf.length, 12);
    eocd.writeUInt32LE(offset, 16);
    eocd.writeUInt16LE(0, 20); // comment len

    return Buffer.concat([...localParts, centralBuf, eocd]);
}

/**
 * Safely parses a ZIP Buffer (supporting Stored method 0 & Deflate method 8)
 * with strict Zip-Bomb limits.
 * @param {Buffer} zipBuf
 * @param {{ maxFiles?: number, maxFileBytes?: number }} [opts]
 * @returns {Array<{ name: string, data: Buffer }>}
 */
export function extractZipBuffer(zipBuf, { maxFiles = 200000, maxFileBytes = 20 * 1024 * 1024 } = {}) {
    if (!Buffer.isBuffer(zipBuf) || zipBuf.length < 22) {
        throw new Error('ملف ZIP غير صالح');
    }

    // Locate End of Central Directory (EOCD) signature 0x06054b50
    let eocdOffset = -1;
    const minSearch = Math.max(0, zipBuf.length - 65557);
    for (let i = zipBuf.length - 22; i >= minSearch; i--) {
        if (zipBuf.readUInt32LE(i) === 0x06054b50) {
            eocdOffset = i;
            break;
        }
    }
    if (eocdOffset === -1) throw new Error('توقيع ملف ZIP غير موجود أو تالف');

    const cdSize = zipBuf.readUInt32LE(eocdOffset + 12);
    const cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);
    if (cdOffset + cdSize > zipBuf.length) throw new Error('فهرس ملف ZIP تالف');

    const entries = [];
    let pos = cdOffset;
    const cdEnd = cdOffset + cdSize;

    while (pos < cdEnd) {
        if (entries.length >= maxFiles) throw new Error('عدد الملفات داخل الأرشيف يتجاوز الحد المسموح');
        if (zipBuf.readUInt32LE(pos) !== 0x02014b50) break;

        const method = zipBuf.readUInt16LE(pos + 10);
        const compSize = zipBuf.readUInt32LE(pos + 20);
        const uncompSize = zipBuf.readUInt32LE(pos + 24);
        const nameLen = zipBuf.readUInt16LE(pos + 28);
        const extraLen = zipBuf.readUInt16LE(pos + 30);
        const commentLen = zipBuf.readUInt16LE(pos + 32);
        const localHeaderOffset = zipBuf.readUInt32LE(pos + 42);

        const rawName = zipBuf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
        pos += 46 + nameLen + extraLen + commentLen;

        // Skip directory entries
        if (rawName.endsWith('/')) continue;
        if (uncompSize > maxFileBytes) continue;

        if (localHeaderOffset + 30 > zipBuf.length || zipBuf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
            continue;
        }
        const lNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
        const lExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
        const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
        const compData = zipBuf.subarray(dataStart, dataStart + compSize);

        let data;
        if (method === 0) {
            data = Buffer.from(compData);
        } else if (method === 8) {
            data = zlib.inflateRawSync(compData, { maxOutputLength: maxFileBytes });
        } else {
            continue;
        }

        entries.push({ name: rawName, data });
    }

    return entries;
}
