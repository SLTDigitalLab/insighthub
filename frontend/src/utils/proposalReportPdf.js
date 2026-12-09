// The admin proposal report as a PDF (the same columns as the Excel). Returns the jsPDF document; the caller saves it.
import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { REPORT_COLUMNS, reportPdfBody, rangeLabel } from './proposalReport.js';

// The same report as a landscape A4 PDF: a heading with the date range and count, the table, page numbers
export function buildReportPdf(rows, fromDay, toDay) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(11, 42, 111);
  doc.text('Proposal Report', 14, 16);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Proposals generated: ${rangeLabel(fromDay, toDay)}   |   Total: ${rows.length}`, 14, 23);
  doc.text(`Exported ${new Date().toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`, pageWidth - 14, 23, { align: 'right' });
  autoTable(doc, {
    startY: 28,
    head: [REPORT_COLUMNS],
    body: reportPdfBody(rows),
    styles: { fontSize: 7.5, cellPadding: 1.8, overflow: 'linebreak', valign: 'middle' },
    rowPageBreak: 'avoid', // a row never splits across two pages
    headStyles: { fillColor: [2, 132, 199], textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    // the reference fits on one line (the longest are ~40 characters)
    columnStyles: { 0: { cellWidth: 64, fontSize: 7 }, 6: { cellWidth: 21 }, 7: { cellWidth: 21 } },
    margin: { left: 14, right: 14 },
    didDrawPage: () => {
      doc.setFontSize(8);
      doc.setTextColor(148, 163, 184);
      doc.text(`Page ${doc.getCurrentPageInfo().pageNumber}`, pageWidth - 14, doc.internal.pageSize.getHeight() - 8, { align: 'right' });
    }
  });
  return doc;
}
