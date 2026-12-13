import zlib from 'node:zlib';

export interface ExportFuelEntry {
  id: number;
  vehicle_no: string;
  slip_no: string;
  fill_date: string;
  start_odo: number;
  end_odo: number;
  total_km: number;
  liter_amount_mmk: number;
  total_amount_mmk: number;
  total_liters: number;
  petrol_shop: string;
  location: string;
  remark: string;
  has_slip: number;
  entry_mode?: 'odometer' | 'daily_trips';
  trip_logs?: { date: string; start_odo?: number | null; end_odo?: number | null; km: number }[];
  created_by_name: string;
}

export type ReportType = 'all' | 'summary' | 'details';

export interface ExportVehicleSummary {
  vehicle_no: string;
  entry_count: number;
  total_km: number;
  total_liters: number;
  total_amount_mmk: number;
  avg_km_per_liter: number;
  cost_per_km_mmk: number;
  last_fill_date: string;
}

// ---------------------------------------------------------------------------
// Minimal Standard ZIP Builder (Store / Deflate with IEEE 802.3 CRC32)
// ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(files: { name: string; content: string | Buffer }[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const rawBuf = typeof file.content === 'string' ? Buffer.from(file.content, 'utf8') : file.content;
    const compressedBuf = zlib.deflateRawSync(rawBuf);
    const crc = crc32(rawBuf);

    // Local file header (30 bytes + name)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // signature
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(8, 8); // deflate compression
    localHeader.writeUInt16LE(0, 10); // mod time
    localHeader.writeUInt16LE(0, 12); // mod date
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressedBuf.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra len

    localParts.push(localHeader, nameBuf, compressedBuf);

    // Central directory header (46 bytes + name)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8
    centralHeader.writeUInt16LE(8, 10); // deflate
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressedBuf.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra
    centralHeader.writeUInt16LE(0, 32); // comment
    centralHeader.writeUInt16LE(0, 34); // disk start
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE(0, 38); // external attrs
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressedBuf.length;
  }

  const centralSize = centralParts.reduce((acc, b) => acc + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

// ---------------------------------------------------------------------------
// OOXML Worksheet Helpers
// ---------------------------------------------------------------------------
type CellSpec =
  | { type: 'str'; value: string; style?: number }
  | { type: 'num'; value: number; style?: number };

// Style IDs matching xl/styles.xml below:
// 0: default text
// 1: title bold 14pt
// 2: subtitle muted 10pt
// 3: table header (white bold on dark slate)
// 4: text cell with border
// 5: integer number (#,##0) with border
// 6: 1-decimal number (#,##0.0) with border
// 7: 2-decimal number (#,##0.00) with border
// 8: total text bold on light slate
// 9: total integer (#,##0) bold on light slate
// 10: total 1-decimal (#,##0.0) bold on light slate
// 11: total 2-decimal (#,##0.00) bold on light slate

function escapeXml(str: string): string {
  // Neutralize spreadsheet formula triggers on untrusted text
  const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
  return safe
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colLetter(colIndex: number): string {
  let n = colIndex + 1;
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

function buildWorksheetXml(params: {
  colWidths: number[];
  rows: { height?: number; cells: CellSpec[] }[];
  merges?: string[];
}): string {
  const colsXml = params.colWidths
    .map((w, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`)
    .join('');

  const rowsXml = params.rows
    .map((row, rIdx) => {
      const rowNum = rIdx + 1;
      const htAttr = row.height ? ` ht="${row.height}" customHeight="1"` : '';
      const cellsXml = row.cells
        .map((cell, cIdx) => {
          const ref = `${colLetter(cIdx)}${rowNum}`;
          const sAttr = cell.style !== undefined ? ` s="${cell.style}"` : '';
          if (cell.type === 'num') {
            const val = Number.isFinite(cell.value) ? cell.value : 0;
            return `<c r="${ref}"${sAttr}><v>${val}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"${sAttr}><is><t>${escapeXml(cell.value)}</t></is></c>`;
        })
        .join('');
      return `<row r="${rowNum}"${htAttr}>${cellsXml}</row>`;
    })
    .join('');

  const mergesXml =
    params.merges && params.merges.length > 0
      ? `<mergeCells count="${params.merges.length}">${params.merges
          .map((m) => `<mergeCell ref="${m}"/>`)
          .join('')}</mergeCells>`
      : '';

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews><sheetView workbookViewId="0"/></sheetViews>
  <sheetFormatPr defaultRowHeight="18"/>
  <cols>${colsXml}</cols>
  <sheetData>${rowsXml}</sheetData>
  ${mergesXml}
  <pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>
  <pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;
}

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="3">
    <numFmt numFmtId="164" formatCode="#,##0"/>
    <numFmt numFmtId="165" formatCode="#,##0.0"/>
    <numFmt numFmtId="166" formatCode="#,##0.00"/>
  </numFmts>
  <fonts count="4">
    <font><sz val="10"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="13"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><sz val="10"/><color rgb="FF475569"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="3">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="thin"><color rgb="FF94A3B8"/></left>
      <right style="thin"><color rgb="FF94A3B8"/></right>
      <top style="medium"><color rgb="FF64748B"/></top>
      <bottom style="medium"><color rgb="FF64748B"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="12">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="166" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="3" borderId="2" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="164" fontId="0" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="0" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="166" fontId="0" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
  </cellXfs>
</styleSheet>`;

function formatDateDMY(value: string): string {
  if (!value) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!match) return value;
  const [, year, month, day] = match;
  return `${day}/${month}/${year}`;
}

export async function generateFuelReportWorkbook(params: {
  entries: ExportFuelEntry[];
  summaries: ExportVehicleSummary[];
  filters: { vehicleNo?: string; startDate?: string; endDate?: string; petrolShop?: string };
  generatedBy: string;
  reportType?: ReportType;
}): Promise<Buffer> {
  const reportType: ReportType = params.reportType ?? 'all';
  const filterParts: string[] = [];
  if (params.filters.vehicleNo) filterParts.push(`Vehicle: ${params.filters.vehicleNo}`);
  if (params.filters.startDate) filterParts.push(`From: ${formatDateDMY(params.filters.startDate)}`);
  if (params.filters.endDate) filterParts.push(`To: ${formatDateDMY(params.filters.endDate)}`);
  if (params.filters.petrolShop) filterParts.push(`Shop: ${params.filters.petrolShop}`);
  const filterLine = filterParts.length > 0 ? filterParts.join(' | ') : 'All Vehicles & Dates';
  const nowIso = new Date().toISOString();
  const generatedStamp = `${formatDateDMY(nowIso.slice(0, 10))} ${nowIso.slice(11, 16)}`;

  // Sheet 1: Vehicle Summary
  const summaryRows: { height?: number; cells: CellSpec[] }[] = [
    {
      height: 24,
      cells: [{ type: 'str', value: 'FLEET FUEL CONSUMPTION — VEHICLE SUMMARY REPORT', style: 1 }],
    },
    {
      height: 18,
      cells: [
        {
          type: 'str',
          value: `Filters: ${filterLine}   |   Generated by: ${params.generatedBy}   |   Date: ${generatedStamp}`,
          style: 2,
        },
      ],
    },
    { cells: [] },
    {
      height: 22,
      cells: [
        { type: 'str', value: 'Vehicle No', style: 3 },
        { type: 'str', value: 'Refill Count', style: 3 },
        { type: 'str', value: 'Total KM', style: 3 },
        { type: 'str', value: 'Total Liters (L)', style: 3 },
        { type: 'str', value: 'Total Fuel Cost (MMK)', style: 3 },
        { type: 'str', value: 'Avg Efficiency (km/L)', style: 3 },
        { type: 'str', value: 'Cost per KM (MMK/km)', style: 3 },
        { type: 'str', value: 'Last Fill Date', style: 3 },
      ],
    },
  ];

  let sumRefills = 0;
  let sumKm = 0;
  let sumLiters = 0;
  let sumAmount = 0;

  for (const v of params.summaries) {
    sumRefills += v.entry_count;
    sumKm += v.total_km;
    sumLiters += v.total_liters;
    sumAmount += v.total_amount_mmk;
    summaryRows.push({
      cells: [
        { type: 'str', value: v.vehicle_no, style: 4 },
        { type: 'num', value: v.entry_count, style: 5 },
        { type: 'num', value: Number(v.total_km.toFixed(1)), style: 6 },
        { type: 'num', value: Number(v.total_liters.toFixed(2)), style: 7 },
        { type: 'num', value: Math.round(v.total_amount_mmk), style: 5 },
        { type: 'num', value: Number(v.avg_km_per_liter.toFixed(2)), style: 7 },
        { type: 'num', value: Math.round(v.cost_per_km_mmk), style: 5 },
        { type: 'str', value: formatDateDMY(v.last_fill_date), style: 4 },
      ],
    });
  }

  summaryRows.push({
    height: 22,
    cells: [
      { type: 'str', value: `TOTAL (${params.summaries.length} Vehicles)`, style: 8 },
      { type: 'num', value: sumRefills, style: 9 },
      { type: 'num', value: Number(sumKm.toFixed(1)), style: 10 },
      { type: 'num', value: Number(sumLiters.toFixed(2)), style: 11 },
      { type: 'num', value: Math.round(sumAmount), style: 9 },
      { type: 'num', value: sumLiters > 0 ? Number((sumKm / sumLiters).toFixed(2)) : 0, style: 11 },
      { type: 'num', value: sumKm > 0 ? Math.round(sumAmount / sumKm) : 0, style: 9 },
      { type: 'str', value: '', style: 8 },
    ],
  });

  const sheet1Xml = buildWorksheetXml({
    colWidths: [20, 14, 15, 17, 22, 20, 20, 16],
    rows: summaryRows,
    merges: ['A1:H1', 'A2:H2'],
  });

  // Sheet 2: Detailed Fuel Transactions
  const detailRows: { height?: number; cells: CellSpec[] }[] = [
    {
      height: 24,
      cells: [{ type: 'str', value: 'FLEET FUEL CONSUMPTION — DETAILED TRANSACTIONS REPORT', style: 1 }],
    },
    {
      height: 18,
      cells: [
        {
          type: 'str',
          value: `Filters: ${filterLine}   |   Records: ${params.entries.length}   |   Generated by: ${params.generatedBy}`,
          style: 2,
        },
      ],
    },
    { cells: [] },
    {
      height: 22,
      cells: [
        { type: 'str', value: 'No.', style: 3 },
        { type: 'str', value: 'Fill Date', style: 3 },
        { type: 'str', value: 'Vehicle No', style: 3 },
        { type: 'str', value: 'Slip No', style: 3 },
        { type: 'str', value: 'Start ODO (km)', style: 3 },
        { type: 'str', value: 'End ODO (km)', style: 3 },
        { type: 'str', value: 'Total KM', style: 3 },
        { type: 'str', value: '1L Rate (MMK)', style: 3 },
        { type: 'str', value: 'Liters (L)', style: 3 },
        { type: 'str', value: 'Total Amount (MMK)', style: 3 },
        { type: 'str', value: 'km / L', style: 3 },
        { type: 'str', value: 'Petrol Shop', style: 3 },
        { type: 'str', value: 'Location', style: 3 },
        { type: 'str', value: 'Remark', style: 3 },
      ],
    },
  ];

  let dKm = 0;
  let dLiters = 0;
  let dAmount = 0;

  params.entries.forEach((e, idx) => {
    dKm += e.total_km;
    dLiters += e.total_liters;
    dAmount += e.total_amount_mmk;
    const kmPerL = e.total_liters > 0 ? e.total_km / e.total_liters : 0;

    const isDaily = e.entry_mode === 'daily_trips';
    const hasOdo = e.start_odo > 0 || e.end_odo > 0;
    const tripCount = e.trip_logs?.length ?? 0;

    detailRows.push({
      cells: [
        { type: 'num', value: idx + 1, style: 5 },
        { type: 'str', value: formatDateDMY(e.fill_date), style: 4 },
        { type: 'str', value: e.vehicle_no, style: 4 },
        { type: 'str', value: e.slip_no, style: 4 },
        isDaily && !hasOdo
          ? { type: 'str', value: `Daily Log (${tripCount})`, style: 4 }
          : { type: 'num', value: Number(e.start_odo.toFixed(1)), style: 6 },
        isDaily && !hasOdo
          ? { type: 'str', value: '-', style: 4 }
          : { type: 'num', value: Number(e.end_odo.toFixed(1)), style: 6 },
        { type: 'num', value: Number(e.total_km.toFixed(1)), style: 6 },
        { type: 'num', value: Math.round(e.liter_amount_mmk), style: 5 },
        { type: 'num', value: Number(e.total_liters.toFixed(2)), style: 7 },
        { type: 'num', value: Math.round(e.total_amount_mmk), style: 5 },
        { type: 'num', value: Number(kmPerL.toFixed(2)), style: 7 },
        { type: 'str', value: e.petrol_shop, style: 4 },
        { type: 'str', value: e.location, style: 4 },
        { type: 'str', value: e.remark || '', style: 4 },
      ],
    });

    if (isDaily && e.trip_logs && e.trip_logs.length > 0) {
      e.trip_logs.forEach((trip, tIdx) => {
        const hasRowOdo =
          trip.start_odo !== undefined &&
          trip.start_odo !== null &&
          trip.end_odo !== undefined &&
          trip.end_odo !== null;
        detailRows.push({
          cells: [
            { type: 'str', value: '', style: 4 },
            { type: 'str', value: `  ${formatDateDMY(trip.date)}`, style: 4 },
            { type: 'str', value: `Daily Trip #${tIdx + 1}`, style: 4 },
            { type: 'str', value: '', style: 4 },
            hasRowOdo
              ? { type: 'num', value: Number(Number(trip.start_odo).toFixed(1)), style: 6 }
              : { type: 'str', value: '-', style: 4 },
            hasRowOdo
              ? { type: 'num', value: Number(Number(trip.end_odo).toFixed(1)), style: 6 }
              : { type: 'str', value: '-', style: 4 },
            { type: 'num', value: Number(trip.km.toFixed(1)), style: 6 },
            { type: 'str', value: '', style: 4 },
            { type: 'str', value: '', style: 4 },
            { type: 'str', value: '', style: 4 },
            { type: 'str', value: '', style: 4 },
            { type: 'str', value: '', style: 4 },
            { type: 'str', value: '', style: 4 },
            { type: 'str', value: '', style: 4 },
          ],
        });
      });
    }
  });

  detailRows.push({
    height: 22,
    cells: [
      { type: 'str', value: '', style: 8 },
      { type: 'str', value: 'GRAND TOTAL', style: 8 },
      { type: 'str', value: '', style: 8 },
      { type: 'str', value: '', style: 8 },
      { type: 'str', value: '', style: 8 },
      { type: 'str', value: '', style: 8 },
      { type: 'num', value: Number(dKm.toFixed(1)), style: 10 },
      { type: 'str', value: '', style: 8 },
      { type: 'num', value: Number(dLiters.toFixed(2)), style: 11 },
      { type: 'num', value: Math.round(dAmount), style: 9 },
      { type: 'num', value: dLiters > 0 ? Number((dKm / dLiters).toFixed(2)) : 0, style: 11 },
      { type: 'str', value: '', style: 8 },
      { type: 'str', value: '', style: 8 },
      { type: 'str', value: '', style: 8 },
    ],
  });

  const sheet2Xml = buildWorksheetXml({
    colWidths: [6, 13, 16, 16, 14, 14, 12, 14, 12, 18, 10, 22, 20, 28],
    rows: detailRows,
    merges: ['A1:N1', 'A2:N2'],
  });

  const sheets: { name: string; xml: string }[] = [];
  if (reportType === 'all' || reportType === 'summary') {
    sheets.push({ name: 'Summary Report', xml: sheet1Xml });
  }
  if (reportType === 'all' || reportType === 'details') {
    sheets.push({ name: 'Details Report', xml: sheet2Xml });
  }

  const sheetOverridesXml = sheets
    .map(
      (_s, idx) =>
        `  <Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('\n');

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
${sheetOverridesXml}
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookSheetsXml = sheets
    .map((s, idx) => `    <sheet name="${escapeXml(s.name)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`)
    .join('\n');

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
${workbookSheetsXml}
  </sheets>
</workbook>`;

  const stylesRelId = sheets.length + 1;
  const sheetRelsXml = sheets
    .map(
      (_s, idx) =>
        `  <Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`
    )
    .join('\n');

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${sheetRelsXml}
  <Relationship Id="rId${stylesRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const zipFiles: { name: string; content: string | Buffer }[] = [
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: rootRelsXml },
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
    { name: 'xl/styles.xml', content: STYLES_XML },
    ...sheets.map((s, idx) => ({
      name: `xl/worksheets/sheet${idx + 1}.xml`,
      content: s.xml,
    })),
  ];

  return buildZip(zipFiles);
}
