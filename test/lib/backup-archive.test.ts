import { expect, it } from "vitest";
import JSZip from "jszip";
import { openBackup } from "@/lib/backup-archive";

it("refuses an oversized directory or expanded size before reading any files", async () => {
  const zip = new JSZip().file("plants.json", " ".repeat(8192));
  const bytes = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  expect(bytes.length).toBeLessThan(1000);
  expect((await openBackup(bytes, 8000)).ok).toBe(false);
  const result = await openBackup(bytes, 8192);
  if (!result.ok) throw Error(result.error);
  expect((await result.data.read(result.data.entries[0], 8000)).ok).toBe(false);
  const many = new JSZip();
  for (let i = 0; i < 5001; i++) many.file(String(i), "");
  expect(await openBackup(await many.generateAsync({ type: "nodebuffer" }), 8192)).toEqual({
    ok: false,
    error: "Too many archive entries.",
  });
});

it("rejects normalized, extraneous and unsafe directory names", async () => {
  for (const path of ["../plants.json", "unused/", "images/../"]) {
    const zip = new JSZip().file("plants.json", "{}").file(path, "");
    const bytes = await zip.generateAsync({ type: "nodebuffer" });
    expect((await openBackup(bytes, 1024)).ok).toBe(false);
  }
});
