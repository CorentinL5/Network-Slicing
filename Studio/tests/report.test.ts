import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { generateProjectReport } from "../src/network/report.ts";
import { buildTemplate, defaultsFor } from "../src/network/templates.ts";

test("technical report creates a readable PDF with pagination and supported Unicode", async () => {
  const topology = buildTemplate(defaultsFor("multisite"));
  const pdf = await generateProjectReport(
    { id: "report", name: "Réseau école — β", topology },
    new Date("2026-12-25T00:00:00Z"),
  );
  assert.equal(new TextDecoder().decode(pdf.slice(0, 5)), "%PDF-");
  const document = await PDFDocument.load(pdf);
  assert.match(document.getTitle() ?? "", /Réseau école/);
  assert.ok(document.getPageCount() >= 2);
  for (const page of document.getPages()) {
    assert.ok(Math.abs(page.getWidth() - 595.28) < 0.1);
    assert.ok(Math.abs(page.getHeight() - 841.89) < 0.1);
  }
});
