import "server-only";
import { crc32 } from "node:zlib";
import JSZip from "jszip";
import { err, ok, type Result } from "@/lib/result";

const endSignature = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
const damaged = "Unreadable ZIP. The file may be incomplete or damaged. Choose the original Sprig export.";

// Sprig exports a single-disk ZIP32. Inspect the central directory before
// JSZip indexes entries by name (which would discard duplicates). Verify CRC
// only after each bounded read. JSZip's checkCRC32 option inflates every
// entry during load, before our per-file or total limits can take effect.
function directory(bytes: Buffer, limit: number) {
  const end = bytes.lastIndexOf(endSignature);
  if (
    end < 0 ||
    end + 22 > bytes.length ||
    end + 22 + bytes.readUInt16LE(end + 20) !== bytes.length ||
    bytes.readUInt32LE(end + 4) !== 0
  )
    return err(damaged);

  const count = bytes.readUInt16LE(end + 10);
  if (count > 5000) return err("Too many archive entries.");
  let cursor = bytes.readUInt32LE(end + 16);
  if (bytes.readUInt16LE(end + 8) !== count || cursor + bytes.readUInt32LE(end + 12) !== end)
    return err(damaged);

  const files = new Map<string, { length: number; crc: number }>();
  const start = cursor;
  let expanded = 0;
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > end || bytes.readUInt32LE(cursor) !== 0x02014b50) return err(damaged);
    const nameLength = bytes.readUInt16LE(cursor + 28);
    const nameStart = cursor + 46;
    const local = bytes.readUInt32LE(cursor + 42);
    const next = nameStart + nameLength + bytes.readUInt16LE(cursor + 30) + bytes.readUInt16LE(cursor + 32);
    if (next > end || local + 30 + nameLength > start || bytes.readUInt32LE(local) !== 0x04034b50)
      return err(damaged);
    const nameBytes = bytes.subarray(nameStart, nameStart + nameLength);
    if (
      bytes.readUInt16LE(local + 26) !== nameLength ||
      !bytes.subarray(local + 30, local + 30 + nameLength).equals(nameBytes)
    )
      return err(damaged);

    const name = nameBytes.toString("utf8");
    if (files.has(name))
      return err("Duplicate archive entry. Choose a backup with a single copy of each file.");
    const length = bytes.readUInt32LE(cursor + 24);
    const crc = bytes.readUInt32LE(cursor + 16);
    if (name.endsWith("/") && (length !== 0 || crc !== 0 || !/^images\/(?:[\w-]+\/)?$/.test(name)))
      return err("Unexpected directory in backup.");
    expanded += length;
    if (expanded > limit) return err("Expanded ZIP exceeds the backup size limit.");
    files.set(name, { length, crc });
    cursor = next;
  }
  return cursor === end ? ok(files) : err(damaged);
}

export async function openBackup(bytes: Buffer, limit: number) {
  const verified = directory(bytes, limit);
  if (!verified.ok) return verified;
  const zip = await JSZip.loadAsync(bytes);
  const entries = Object.values(zip.files);
  const files = verified.data;
  if (
    entries.length !== files.size ||
    entries.some(
      (entry) =>
        !files.has(entry.name) ||
        entry.dir !== entry.name.endsWith("/") ||
        (entry.unsafeOriginalName && entry.unsafeOriginalName !== entry.name),
    )
  )
    return err("Invalid or ambiguous archive path.");

  async function read(entry: JSZip.JSZipObject, max: number) {
    const expected = files.get(entry.name);
    if (!expected || expected.length > max) return err("A file exceeds the backup size limit.");
    const chunks: Buffer[] = [];
    let length = 0;
    const stream = entry.nodeStream();
    return new Promise<Result<Buffer>>((resolve) => {
      stream
        .on("error", () => resolve(err(damaged)))
        .on("data", (chunk: Buffer) => {
          length += chunk.length;
          if (length > expected.length) {
            stream.pause();
            resolve(err(damaged));
            return;
          }
          chunks.push(chunk);
        })
        .on("end", () => {
          const data = Buffer.concat(chunks);
          resolve(length === expected.length && crc32(data) === expected.crc ? ok(data) : err(damaged));
        });
    });
  }

  return ok({ zip, entries, read });
}
