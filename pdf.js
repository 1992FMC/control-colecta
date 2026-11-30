import { displayNumber } from "./core.js";

const fmt = value => value ? new Date(value).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" }) : "-";
const time = value => value ? new Date(value).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" }) : "-";

export function makeReceipt(collection) {
  if (!globalThis.jspdf?.jsPDF) throw new Error("No se pudo cargar el generador de PDF.");
  const doc = new jspdf.jsPDF({ unit: "mm", format: "a4" });
  const margin = 14;
  let y = 17;
  doc.setFont("helvetica", "bold"); doc.setFontSize(16);
  doc.text("Remito de Colecta / Comprobante de Despacho", margin, y); y += 10;
  doc.setFontSize(10);
  const meta = [
    ["N° de Remito", displayNumber(collection)],
    ["N° local de contingencia", collection.localNumber],
    ["Fecha y hora de cierre", fmt(collection.endedAt)],
    ["Jornada / Ruta", collection.route || "-"],
    ["Transportista", collection.carrier || "-"],
    ["Colaborador", collection.collaborator || collection.operator || "-"],
    ["Chofer / Patente", `${collection.driver || "-"} / ${collection.plate || "-"}`]
  ];
  for (const [label, value] of meta) {
    doc.setFont("helvetica", "bold"); doc.text(`${label}:`, margin, y);
    doc.setFont("helvetica", "normal"); doc.text(String(value), 62, y); y += 5.5;
  }
  y += 3;
  const header = () => {
    doc.setFont("helvetica", "bold");
    doc.text("N°", margin, y); doc.text("ID de Envío (Tracking)", 28, y); doc.text("Hora", 170, y);
    y += 2; doc.line(margin, y, 196, y); y += 5; doc.setFont("helvetica", "normal");
  };
  header();
  (collection.packages || []).forEach((item, index) => {
    if (y > 278) { doc.addPage(); y = 17; header(); }
    doc.text(String(index + 1), margin, y);
    doc.text(String(item.code).slice(0, 80), 28, y);
    doc.text(time(item.capturedAt), 170, y);
    y += 5;
  });
  if (y > 250) { doc.addPage(); y = 20; }
  y += 3; doc.line(margin, y, 196, y); y += 8;
  doc.setFont("helvetica", "bold"); doc.text(`Total de paquetes colectados: ${(collection.packages || []).length}`, margin, y); y += 7;
  doc.setFont("helvetica", "normal"); doc.text(`Usuario responsable: ${collection.operator || "-"}`, margin, y); y += 7;
  doc.text(`Conformidad del chofer: ${collection.clarification || "-"}`, margin, y); y += 5;
  if (collection.signature) {
    try { doc.addImage(collection.signature, "PNG", margin, y, 62, 28); y += 31; } catch {}
  }
  doc.line(margin, y, 80, y);
  return doc;
}

export function downloadReceipt(collection) {
  const doc = makeReceipt(collection);
  const name = `Remito_${displayNumber(collection).replaceAll(/[^A-Za-z0-9_-]/g, "_")}.pdf`;
  doc.save(name);
}
