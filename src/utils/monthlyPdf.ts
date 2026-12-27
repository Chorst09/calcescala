import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { DAYS } from '../constants/wfmRules';
import type { ScaleRecord } from '../types/wfm';
import { GRID_LEGEND, buildMonthGrid, getCellText } from './monthGrid';
import { sanitizeFileName } from './pdfExporter';
import { getScaleCalendarPeriod } from './wfmEngine';

/** PDF para mural: só nomes, cargos e horários, sem salários nem custos. */
export function buildMonthlyPdf(scale: ScaleRecord): {
  doc: jsPDF;
  fileName: string;
} {
  const { slots, rows } = buildMonthGrid(scale);
  const period = getScaleCalendarPeriod(scale);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const marginX = 8;
  const nameWidth = 36;
  const daysWidth = 9;
  const dayWidth =
    (doc.internal.pageSize.getWidth() - marginX * 2 - nameWidth - daysWidth) /
    slots.length;

  const drawHeader = () => {
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(`${scale.scaleName} — ${period.monthLabel}`, marginX, 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(
      [scale.companyName, scale.scaleUnit].filter(Boolean).join(' · '),
      marginX,
      17
    );
    doc.setFontSize(7);
    doc.text(
      GRID_LEGEND,
      marginX,
      doc.internal.pageSize.getHeight() - 5
    );
  };

  autoTable(doc, {
    startY: 20,
    margin: { left: marginX, right: marginX, top: 20, bottom: 10 },
    theme: 'grid',
    rowPageBreak: 'avoid',
    styles: {
      fontSize: 5.6,
      cellPadding: { horizontal: 0.2, vertical: 0.9 },
      halign: 'center',
      valign: 'middle',
      textColor: [15, 23, 42],
      lineColor: [148, 163, 184],
      lineWidth: 0.15,
    },
    headStyles: { fillColor: [226, 232, 240], fontStyle: 'bold' },
    columnStyles: {
      0: {
        halign: 'left',
        cellWidth: nameWidth,
        fontSize: 7,
        cellPadding: 0.9,
      },
      ...Object.fromEntries(
        slots.map((_, idx) => [idx + 1, { cellWidth: dayWidth }])
      ),
      [slots.length + 1]: { cellWidth: daysWidth, fontSize: 7 },
    },
    head: [
      [
        'Nome',
        ...slots.map((s) => `${s.dayOfMonth}\n${DAYS[s.dowIdx].short}`),
        'Dias',
      ],
    ],
    body: rows.map(({ employee, cells, workedDays }) => [
      employee.role ? `${employee.name}\n${employee.role}` : employee.name,
      ...cells.map(getCellText),
      String(workedDays),
    ]),
    didParseCell: ({ section, column, row, cell }) => {
      const slot = slots[column.index - 1];
      if (!slot) return;
      if (section === 'head') {
        if (slot.dowIdx === 6 || period.holidayMap.has(slot.dateIso)) {
          cell.styles.fillColor = [203, 213, 225];
        }
        return;
      }
      const kind = rows[row.index]?.cells[column.index - 1].kind;
      if (kind === 'work') return;
      cell.styles.fontStyle = 'bold';
      cell.styles.fillColor =
        kind === 'absence' ? [254, 243, 199] : [241, 245, 249];
    },
    didDrawPage: drawHeader,
  });

  const month = String(period.month).padStart(2, '0');
  return {
    doc,
    fileName: `escala_${sanitizeFileName(scale.scaleName)}_${period.year}_${month}.pdf`,
  };
}
