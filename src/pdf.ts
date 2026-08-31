import type { EnrichedChange } from './types';

const CQC_BLUE = [0, 94, 184];
const LIGHT_GRAY = [248, 250, 252];
const MID_GRAY = [203, 211, 222];
const DARK_TEXT = [26, 26, 26];
const MUTED_TEXT = [92, 107, 114];
const PDF_MAX_ROWS = 500;

function formatDate(iso?: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('en-GB', {
      day: '2-digit', month: 'short', year: 'numeric',
    });
  } catch {
    return iso;
  }
}

function changeMeta(type: EnrichedChange['changeType']): { label: string; badgeColor: number[] } {
  switch (type) {
    case 'new':     return { label: 'New',      badgeColor: [27, 122, 61] };
    case 'deleted': return { label: 'Deleted',  badgeColor: [179, 38, 30] };
    case 'updated': return { label: 'Updated',  badgeColor: [212, 165, 22] };
    default:        return { label: 'Unchanged', badgeColor: [120, 120, 120] };
  }
}

/** Returns plain content objects for the PDF. */
function buildContent(changes: EnrichedChange[]): any[] {
  const parts: any[] = [];

  // ── Header ──────────────────────────────────────────────────────────────────
  parts.push({
    columns: [
      { text: 'CQC Syndication Report', style: 'reportTitle', margin: [0, 0, 0, 4] as [number,number,number,number] },
      {
        stack: [
          { text: 'Care Quality Commission', style: 'orgName' },
          { text: `${new Date().toLocaleDateString('en-GB')} – ${new Date().toLocaleDateString('en-GB')}`, style: 'dateRange', margin: [0, 2, 0, 0] as [number,number,number,number] },
        ],
        alignment: 'right',
      },
    ],
    margin: [0, 0, 0, 20] as [number,number,number,number],
  });

  // ── Summary ───────────────────────────────────────────────────────────────────
  const byType = { new: 0, updated: 0, deleted: 0, unchanged: 0 };
  const byProvider = new Set<string>();
  const byRegion = new Set<string>();
  for (const c of changes) {
    byType[c.changeType]++;
    if (c.details?.providerId) byProvider.add(c.details.providerId);
    if (c.details?.region) byRegion.add(c.details.region);
  }

  const summaryRows = [
    [{ text: 'Metric', style: 'th' }, { text: 'Value', style: 'th' }],
    ['Total records', String(changes.length)],
    ['New registrations', String(byType.new)],
    ['Updated records', String(byType.updated)],
    ['De-registrations', String(byType.deleted)],
    ['Unique providers', String(byProvider.size)],
    ['Unique regions', String(byRegion.size)],
  ];

  parts.push({
    table: {
      headerRows: 1,
      widths: [220, '*'] as (string | number)[],
      body: summaryRows.map((row, i) =>
        row.map((cell) =>
          typeof cell === 'string'
            ? { text: cell, style: i === 0 ? 'th' : 'tr', fillColor: i % 2 === 0 ? [...LIGHT_GRAY] : 'white', color: i === 0 ? [255,255,255] : [...DARK_TEXT] }
            : cell,
        ),
      ),
    },
    layout: {
      hLineWidth: () => 0.5,
      vLineWidth: () => 0,
      hLineColor: () => [...MID_GRAY],
      fillColor: (i: number) => (i === 0 ? [...CQC_BLUE] : i % 2 === 0 ? [...LIGHT_GRAY] : 'white'),
      textColor: (i: number) => (i === 0 ? [255, 255, 255] : [...DARK_TEXT]),
    },
    margin: [0, 0, 0, 20] as [number,number,number,number],
  });

  // ── Detail table ──────────────────────────────────────────────────────────────
  const capped = changes.slice(0, PDF_MAX_ROWS);

  if (capped.length === 0) {
    parts.push({ text: 'No records to display.', style: 'muted', margin: [0, 20, 0, 0] as [number,number,number,number] });
  } else {
    const headers = [
      { text: 'Name',         style: 'th' as string, width: 110 as number },
      { text: 'Location ID',  style: 'th' as string, width: 90  as number },
      { text: 'Region',       style: 'th' as string, width: 60  as number },
      { text: 'Postcode',     style: 'th' as string, width: 50  as number },
      { text: 'Type',         style: 'th' as string, width: 70  as number },
      { text: 'Status',       style: 'th' as string, width: 60  as number },
      { text: 'Registered',   style: 'th' as string, width: '*' as string },
    ];

    const rows = capped.map((c) => {
      const { label, badgeColor } = changeMeta(c.changeType);
      const d = c.details;
      return [
        { text: d?.name ?? c.locationId, style: 'td' as string },
        { text: d?.providerId ?? '—',   style: 'td' as string },
        { text: d?.region ?? '—',      style: 'td' as string },
        { text: d?.postalCode ?? '—',   style: 'td' as string },
        { text: d?.type ?? '—',         style: 'td' as string },
        { text: label, style: 'td' as string, color: badgeColor, fillColor: badgeColor.map(v => Math.round(v * 0.15)) },
        { text: formatDate(d?.registrationDate), style: 'td' as string },
      ];
    });

    parts.push({
      table: {
        headerRows: 1,
        widths: [110, 90, 60, 50, 70, 60, '*'] as (string | number)[],
        body: [headers, ...rows],
      },
      layout: {
        hLineWidth: () => 0.5,
        vLineWidth: () => 0,
        hLineColor: () => [...MID_GRAY],
        fillColor: (i: number) => (i === 0 ? [...CQC_BLUE] : i % 2 === 0 ? [...LIGHT_GRAY] : 'white'),
        textColor: (i: number) => (i === 0 ? [255, 255, 255] : [...DARK_TEXT]),
      },
      margin: [0, 0, 0, 10] as [number,number,number,number],
    });

    if (capped.length < changes.length) {
      parts.push({
        text: `Showing ${capped.length} of ${changes.length} records (capped at ${PDF_MAX_ROWS}).`,
        style: 'muted',
        margin: [0, 8, 0, 0] as [number,number,number,number],
      });
    }
  }

  return parts;
}

export async function generatePdf(
  changes: EnrichedChange[],
  from: Date,
  to: Date,
): Promise<Blob> {
  // Load pdfmake fresh each time — avoids stale module state from caching.
  const pdfMakeModule: any = await import('pdfmake/build/pdfmake');
  const pdfFontsModule: any = await import('pdfmake/build/vfs_fonts');

  // pdfmake exports createPdf at the top level.
  const pdfMake = pdfMakeModule.default ?? pdfMakeModule;

  // vfs_fonts exports font binary data as module properties (Roboto by default).
  // vfs = the whole module object, each key is a font filename.
  const vfs = pdfFontsModule.default ?? pdfFontsModule;

  const content = buildContent(changes);

  // Define the Roboto font family using the VFS data.
  const fonts: any = {
    Roboto: {
      normal:      'Roboto-Regular.ttf',
      bold:        'Roboto-Medium.ttf',
      italics:     'Roboto-Italic.ttf',
      boldItalics: 'Roboto-MediumItalic.ttf',
    },
  };

  const docDefinition = {
    pageSize: 'A4',
    pageMargins: [30, 40, 30, 40] as [number,number,number,number],
    defaultStyle: { font: 'Roboto', fontSize: 9, color: [...DARK_TEXT] },
    styles: {
      reportTitle: { fontSize: 20, bold: true, color: [...CQC_BLUE] },
      orgName:     { fontSize: 10, bold: true, color: [...DARK_TEXT], alignment: 'right' },
      dateRange:   { fontSize: 9, color: [...MUTED_TEXT], alignment: 'right' },
      th:          { fontSize: 8, bold: true, color: [255, 255, 255] },
      td:          { fontSize: 8, color: [...DARK_TEXT], margin: [4, 3, 4, 3] as [number,number,number,number] },
      tr:          { fontSize: 8, color: [...DARK_TEXT] },
      muted:       { fontSize: 9, color: [...MUTED_TEXT], italics: true },
    },
    content,
    footer: (currentPage: number, pageCount: number): any => ({
      columns: [
        { text: `CQC Syndication Report • ${new Date().toLocaleString('en-GB')}`, fontSize: 7, color: [...MUTED_TEXT] },
        { text: `Page ${currentPage} of ${pageCount}`, fontSize: 7, color: [...MUTED_TEXT], alignment: 'right' },
      ],
      margin: [30, 0, 30, 0] as [number,number,number,number],
    }),
  };

  return new Promise<Blob>((resolve, reject) => {
    try {
      // Pass vfs and fonts as the 3rd and 4th arguments to createPdf.
      const pdfDoc = pdfMake.createPdf(docDefinition, undefined, fonts, vfs);
      pdfDoc.getBlob(
        (blob: Blob) => resolve(blob),
        {},
      );
    } catch (err) {
      reject(err);
    }
  });
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}