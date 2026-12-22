'use client';

import { useCallback, useEffect, useState } from 'react';
import { Download, FileSpreadsheet, FileText, FileType2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import type { ClientExportRow } from '@/app/api/admin/reports/client-export/route';

interface ProjectOption {
  id: string;
  name: string;
  code: string;
}

interface Summary {
  total: number;
  approved: number;
  missingPreInstall: number;
}

interface ClientExportPanelProps {
  projects: ProjectOption[];
}

function safeFileName(prefix: string, projectLabel: string, ext: string) {
  const slug = projectLabel
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'all-projects';
  const date = new Date().toISOString().slice(0, 10);
  return `${prefix}-${slug}-${date}.${ext}`;
}

export function ClientExportPanel({ projects }: ClientExportPanelProps) {
  const [projectId, setProjectId] = useState<string>('all');
  const [status, setStatus] = useState<'all' | 'approved' | 'pending'>('all');
  const [village, setVillage] = useState<string>('all');

  const [rows, setRows] = useState<ClientExportRow[]>([]);
  const [villages, setVillages] = useState<string[]>([]);
  const [summary, setSummary] = useState<Summary>({
    total: 0,
    approved: 0,
    missingPreInstall: 0,
  });
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState<'xlsx' | 'csv' | 'pdf' | null>(null);

  const loadPreview = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        projectId,
        status,
        village,
      });
      const res = await fetch(`/api/admin/reports/client-export?${qs.toString()}`, {
        cache: 'no-store',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load export data');
      setRows((json.rows ?? []) as ClientExportRow[]);
      setVillages((json.villages ?? []) as string[]);
      setSummary(
        (json.summary as Summary) ?? { total: 0, approved: 0, missingPreInstall: 0 }
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load export preview');
    } finally {
      setLoading(false);
    }
  }, [projectId, status, village]);

  useEffect(() => {
    void loadPreview();
  }, [loadPreview]);

  const selectedProjectLabel =
    projectId === 'all'
      ? 'All Projects'
      : projects.find((p) => p.id === projectId)?.name ?? 'Selected Project';

  const selectedProjectCode =
    projectId === 'all'
      ? 'ALL'
      : projects.find((p) => p.id === projectId)?.code ?? '—';

  const handleExportCsv = () => {
    if (rows.length === 0) {
      toast.error('No rows match the selected filters.');
      return;
    }
    setExporting('csv');
    try {
      const headers = [
        'Sr. No.',
        'Pole ID',
        'Surveyor Name / Agent Name',
        'Village Name',
        'Latitude, Longitude (Gmap Location)',
        'Google Maps Link',
        'Consulted By',
        'Remarks',
        '(1) Pre-Installation Geo tagged Pic',
        '(1) Geotagged Pic of Foundation Work',
        '(1) Geotagged Image During Installation (Hydra + Branding Plate)',
        '(1) Final Working Geotagged Image (Evening + Branding Plate)',
      ];
      const csvRows = rows.map((r) => [
        r.srNo,
        r.poleId,
        r.surveyorName,
        r.villageName,
        r.coordsLabel,
        r.gmapUrl,
        r.consultedBy,
        r.remarks,
        r.preInstallUrl || 'Pending',
        r.foundationUrl || 'Pending',
        r.duringInstallUrl || 'Pending',
        r.finalWorkingUrl || 'Pending',
      ]);

      const escapeCell = (val: unknown) =>
        `"${String(val ?? '').replace(/"/g, '""')}"`;

      const csvContent =
        '\uFEFF' +
        [headers, ...csvRows].map((row) => row.map(escapeCell).join(',')).join('\n');

      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = safeFileName('client-report', selectedProjectLabel, 'csv');
      a.click();
      URL.revokeObjectURL(url);
      toast.success('CSV exported successfully');
    } finally {
      setExporting(null);
    }
  };

  const handleExportExcel = async () => {
    if (rows.length === 0) {
      toast.error('No rows match the selected filters.');
      return;
    }
    setExporting('xlsx');
    try {
      const ExcelJS = (await import('exceljs')).default;
      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'SuryaNexa Solar Street Management';
      workbook.created = new Date();

      const sheet = workbook.addWorksheet('Client Site Report', {
        views: [{ state: 'frozen', ySplit: 4 }],
      });

      // Summary banner rows
      sheet.mergeCells('A1:K1');
      const titleCell = sheet.getCell('A1');
      titleCell.value = 'SuryaNexa / Surya Sangam — Client Site Execution Report';
      titleCell.font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
      titleCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF07355E' },
      };
      titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      sheet.getRow(1).height = 28;

      sheet.mergeCells('A2:K2');
      const metaCell = sheet.getCell('A2');
      metaCell.value = `Project: ${selectedProjectLabel} (${selectedProjectCode})   |   Total Sites: ${summary.total}   |   Approved: ${summary.approved}   |   Generated: ${new Date().toLocaleString()}`;
      metaCell.font = { size: 10, color: { argb: 'FF334155' } };
      metaCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF1F5F9' },
      };
      metaCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      sheet.getRow(2).height = 20;

      sheet.getRow(3).height = 8;

      const headers = [
        'Sr. No.',
        'Pole ID',
        'Surveyor / Agent Name',
        'Village Name',
        'Lat, Lng (Gmap Location)',
        'Consulted By',
        'Remarks',
        '(1) Pre-Install Geo Pic',
        '(1) Foundation Work Pic',
        '(1) During Install (Hydra + Branding)',
        '(1) Final Working (Evening + Branding)',
      ];
      const widths = [8, 16, 22, 22, 28, 22, 34, 24, 24, 28, 28];

      const headerRow = sheet.getRow(4);
      headerRow.values = headers;
      headerRow.height = 30;
      headerRow.eachCell((cell) => {
        cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FF0F4C81' },
        };
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        };
      });

      sheet.columns = widths.map((w) => ({ width: w }));

      const setLinkCell = (
        cell: import('exceljs').Cell,
        url: string,
        label: string
      ) => {
        if (url) {
          cell.value = { text: label, hyperlink: url };
          cell.font = {
            color: { argb: 'FF0284C7' },
            underline: true,
            size: 10,
          };
        } else {
          cell.value = 'Pending';
          cell.font = { color: { argb: 'FF94A3B8' }, italic: true, size: 10 };
        }
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      };

      rows.forEach((r, i) => {
        const rowNum = 5 + i;
        const excelRow = sheet.getRow(rowNum);
        excelRow.getCell(1).value = r.srNo;
        excelRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
        excelRow.getCell(2).value = r.poleId;
        excelRow.getCell(2).alignment = { vertical: 'middle', horizontal: 'center' };
        excelRow.getCell(3).value = r.surveyorName;
        excelRow.getCell(4).value = r.villageName;
        setLinkCell(excelRow.getCell(5), r.gmapUrl, r.coordsLabel);
        excelRow.getCell(6).value = r.consultedBy;
        excelRow.getCell(7).value = r.remarks || '—';
        excelRow.getCell(7).alignment = { vertical: 'middle', wrapText: true };
        setLinkCell(excelRow.getCell(8), r.preInstallUrl, 'View Pre-Install Pic');
        setLinkCell(excelRow.getCell(9), r.foundationUrl, 'View Foundation Pic');
        setLinkCell(excelRow.getCell(10), r.duringInstallUrl, 'View Hydra/Install Pic');
        setLinkCell(excelRow.getCell(11), r.finalWorkingUrl, 'View Final Working Pic');

        excelRow.height = 24;
        excelRow.eachCell((cell) => {
          cell.border = {
            top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
            bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
            left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
            right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          };
          if (i % 2 === 1 && !cell.hyperlink) {
            cell.fill = {
              type: 'pattern',
              pattern: 'solid',
              fgColor: { argb: 'FFF8FAFC' },
            };
          }
        });
      });

      sheet.autoFilter = {
        from: 'A4',
        to: `K${4 + rows.length}`,
      };

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = safeFileName('client-report', selectedProjectLabel, 'xlsx');
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Excel (.xlsx) exported successfully');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Excel export failed');
    } finally {
      setExporting(null);
    }
  };

  const handleExportPdf = async () => {
    if (rows.length === 0) {
      toast.error('No rows match the selected filters.');
      return;
    }
    setExporting('pdf');
    try {
      const { jsPDF } = await import('jspdf');
      const autoTable = (await import('jspdf-autotable')).default;

      const doc = new jsPDF({
        orientation: 'landscape',
        unit: 'pt',
        format: 'a4',
      });

      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();

      // Branded top banner
      doc.setFillColor(7, 53, 94);
      doc.rect(0, 0, pageWidth, 64, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(16);
      doc.text('SuryaNexa / Surya Sangam — Client Site Execution Report', 32, 30);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(226, 232, 240);
      doc.text(
        `Project: ${selectedProjectLabel} (${selectedProjectCode})   |   Generated: ${new Date().toLocaleString()}`,
        32,
        48
      );

      // KPI Strip
      doc.setFillColor(241, 245, 249);
      doc.roundedRect(32, 76, pageWidth - 64, 30, 4, 4, 'F');
      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.text(`Total Sites: ${summary.total}`, 46, 95);
      doc.setTextColor(5, 150, 105);
      doc.text(`Approved: ${summary.approved}`, 170, 95);
      doc.setTextColor(180, 83, 9);
      doc.text(`Missing Pre-Install Pic: ${summary.missingPreInstall}`, 290, 95);
      doc.setTextColor(71, 85, 105);
      doc.setFont('helvetica', 'normal');
      doc.text('Tip: Click any blue link in the table to open Google Maps or Drive photos.', 510, 95);

      const linkCols: Record<number, { urlKey: keyof ClientExportRow; label: string }> = {
        4: { urlKey: 'gmapUrl', label: 'Open Map' },
        7: { urlKey: 'preInstallUrl', label: 'View Pic' },
        8: { urlKey: 'foundationUrl', label: 'View Pic' },
        9: { urlKey: 'duringInstallUrl', label: 'View Pic' },
        10: { urlKey: 'finalWorkingUrl', label: 'View Pic' },
      };

      autoTable(doc, {
        startY: 118,
        margin: { left: 28, right: 28, bottom: 34 },
        head: [[
          '#',
          'Pole ID',
          'Surveyor / Agent',
          'Village',
          'Gmap Location',
          'Consulted By',
          'Remarks',
          'Pre-Install Pic',
          'Foundation Pic',
          'During Install (Hydra)',
          'Final Working (Evening)',
        ]],
        body: rows.map((r) => [
          String(r.srNo),
          r.poleId,
          r.surveyorName,
          r.villageName,
          r.coordsLabel,
          r.consultedBy,
          r.remarks || '—',
          r.preInstallUrl ? 'View Pic' : 'Pending',
          r.foundationUrl ? 'View Pic' : 'Pending',
          r.duringInstallUrl ? 'View Pic' : 'Pending',
          r.finalWorkingUrl ? 'View Pic' : 'Pending',
        ]),
        theme: 'grid',
        styles: {
          fontSize: 7.5,
          cellPadding: 4,
          overflow: 'linebreak',
          valign: 'middle',
          textColor: [30, 41, 59],
          lineColor: [226, 232, 240],
          lineWidth: 0.5,
        },
        headStyles: {
          fillColor: [15, 76, 129],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          halign: 'center',
          fontSize: 7.5,
        },
        alternateRowStyles: {
          fillColor: [248, 250, 252],
        },
        columnStyles: {
          0: { cellWidth: 24, halign: 'center' },
          1: { cellWidth: 62, halign: 'center' },
          2: { cellWidth: 66 },
          3: { cellWidth: 68 },
          4: { cellWidth: 74, halign: 'center' },
          5: { cellWidth: 64 },
          6: { cellWidth: 122 },
          7: { cellWidth: 60, halign: 'center' },
          8: { cellWidth: 60, halign: 'center' },
          9: { cellWidth: 66, halign: 'center' },
          10: { cellWidth: 66, halign: 'center' },
        },
        didParseCell: (hook) => {
          if (hook.section !== 'body') return;
          const meta = linkCols[hook.column.index];
          if (!meta) return;
          const row = rows[hook.row.index];
          const urlVal = row?.[meta.urlKey] as string;
          if (urlVal) {
            hook.cell.styles.textColor = [2, 132, 199];
            hook.cell.styles.fontStyle = 'bold';
            if (hook.column.index === 4) {
              hook.cell.text = [`${row.coordsLabel}`, '(Open Map)'];
            }
          } else {
            hook.cell.styles.textColor = [148, 163, 184];
            hook.cell.styles.fontStyle = 'italic';
          }
        },
        didDrawCell: (hook) => {
          if (hook.section !== 'body') return;
          const meta = linkCols[hook.column.index];
          if (!meta) return;
          const row = rows[hook.row.index];
          const urlVal = row?.[meta.urlKey] as string;
          if (urlVal) {
            doc.link(hook.cell.x, hook.cell.y, hook.cell.width, hook.cell.height, {
              url: urlVal,
            });
          }
        },
        didDrawPage: (data) => {
          const totalPages = doc.getNumberOfPages();
          doc.setFontSize(8);
          doc.setTextColor(100, 116, 139);
          doc.text(
            `SuryaNexa Solar Street Management · Confidential Client Report`,
            28,
            pageHeight - 14
          );
          doc.text(
            `Page ${data.pageNumber} of ${totalPages}`,
            pageWidth - 28,
            pageHeight - 14,
            { align: 'right' }
          );
        },
      });

      doc.save(safeFileName('client-report', selectedProjectLabel, 'pdf'));
      toast.success('PDF exported successfully');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'PDF export failed');
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <Download className="h-5 w-5 text-sky-600" />
            Client Report Export
          </h2>
          <p className="text-xs text-slate-500">
            Export site details, GPS map links, remarks, and Google Drive photo links in Excel, CSV, or PDF.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full bg-slate-100 px-3 py-1 font-semibold text-slate-700">
            {loading ? 'Loading...' : `${summary.total} site(s)`}
          </span>
          <span className="rounded-full bg-emerald-50 px-3 py-1 font-semibold text-emerald-700">
            {summary.approved} approved
          </span>
          {summary.missingPreInstall > 0 && (
            <span className="rounded-full bg-amber-50 px-3 py-1 font-semibold text-amber-700">
              {summary.missingPreInstall} missing pre-install pic
            </span>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-600">
            Project
          </label>
          <select
            value={projectId}
            onChange={(e) => {
              setProjectId(e.target.value);
              setVillage('all');
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          >
            <option value="all">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.code})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-600">
            Review Status
          </label>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as 'all' | 'approved' | 'pending')}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          >
            <option value="all">All Sites</option>
            <option value="approved">Approved Only</option>
            <option value="pending">Submitted / Pending</option>
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-600">
            Village
          </label>
          <select
            value={village}
            onChange={(e) => setVillage(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          >
            <option value="all">All Villages</option>
            {villages.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Export Buttons */}
      <div className="flex flex-wrap items-center gap-3 pt-1">
        <button
          type="button"
          disabled={loading || exporting !== null || rows.length === 0}
          onClick={() => void handleExportExcel()}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          {exporting === 'xlsx' ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <FileSpreadsheet className="h-4 w-4" />
          )}
          Export Excel (.xlsx)
        </button>

        <button
          type="button"
          disabled={loading || exporting !== null || rows.length === 0}
          onClick={handleExportCsv}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
        >
          {exporting === 'csv' ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <FileType2 className="h-4 w-4" />
          )}
          Export CSV (.csv)
        </button>

        <button
          type="button"
          disabled={loading || exporting !== null || rows.length === 0}
          onClick={() => void handleExportPdf()}
          className="inline-flex items-center gap-2 rounded-lg bg-[#07355E] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0F4C81] disabled:opacity-50"
        >
          {exporting === 'pdf' ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <FileText className="h-4 w-4" />
          )}
          Export PDF (.pdf)
        </button>
      </div>
    </div>
  );
}
