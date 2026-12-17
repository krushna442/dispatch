import React, { useState, useEffect, useRef } from 'react';
import * as XLSX from 'xlsx-js-style';
import { api } from '../utils/api';
import { useAuth } from '../context/AuthContext';
import { toast } from 'sonner';
import {
  FileSpreadsheet,
  Upload,
  Database,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Loader2,
  Play,
  Pause,
  Square,
  Trash2,
  RefreshCw,
  Calendar,
  Layers,
  ScanLine,
  Info,
  Clock,
  Users,
  Building2,
} from 'lucide-react';

interface ManagedUserOption {
  id: number;
  name: string;
  username: string;
  role: string;
  is_active: boolean | number;
}

interface HistoricalSummary {
  total_plans: number;
  total_scans: number;
  ok_scans: number;
  duplicate_scans: number;
  unique_parts: number;
  earliest_date: string | null;
  latest_date: string | null;
}

interface ParsedScanRow {
  rowNumber: number;
  scan_text: string;
  scanned_date: string;
  remark: string;
  is_reject: boolean;
  occ: number;
}

interface ParsedPlanBlock {
  blockKey: string;
  blockOcc: number;
  part_number: string;
  quantity: number;
  balance_quantity: number;
  scanned_quantity: number;
  plan_date: string;
  scans: ParsedScanRow[];
}

interface PreviewRow {
  rowNumber: number;
  part_number: string;
  quantity: number;
  balance_quantity: number;
  scanned_quantity: number;
  scan_text: string;
  scanned_date: string;
  remark: string;
  is_reject: boolean;
  isBlockStart: boolean;
}

const CUSTOMER_PRESETS = [
  { name: 'ASL PNR MBP', code: '7201012' },
  { name: 'ASL ALW MBP', code: '7205761' },
  { name: 'ASL ALH MBP', code: '7200868' },
  { name: 'Switch Mobility', code: '7207001' },
  { name: 'Tata Motors (TML)', code: 'R64535' },
  { name: 'IPLT', code: '10830-6' },
  { name: 'VE Commercial Vehicles (VECV)', code: 'V113072' },
];

function parseExcelDateTime(raw: unknown): { mysqlDateTime: string; dateOnly: string } | null {
  if (raw === null || raw === undefined || raw === '') return null;

  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 1000) {
    let days = Math.floor(raw);
    let totalSec = Math.round((raw - days) * 86400);
    if (totalSec >= 86400) {
      days += 1;
      totalSec -= 86400;
    }
    const utcMs = (days - 25569) * 86400 * 1000;
    const d = new Date(utcMs);
    if (!isNaN(d.getTime())) {
      const y = d.getUTCFullYear();
      const m = String(d.getUTCMonth() + 1).padStart(2, '0');
      const day = String(d.getUTCDate()).padStart(2, '0');
      const hh = String(Math.floor(totalSec / 3600)).padStart(2, '0');
      const mm = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
      const ss = String(totalSec % 60).padStart(2, '0');
      const dateOnly = `${y}-${m}-${day}`;
      return { mysqlDateTime: `${dateOnly} ${hh}:${mm}:${ss}`, dateOnly };
    }
  }

  if (raw instanceof Date && !isNaN(raw.getTime())) {
    const y = raw.getFullYear();
    const m = String(raw.getMonth() + 1).padStart(2, '0');
    const day = String(raw.getDate()).padStart(2, '0');
    const hh = String(raw.getHours()).padStart(2, '0');
    const mm = String(raw.getMinutes()).padStart(2, '0');
    const ss = String(raw.getSeconds()).padStart(2, '0');
    const dateOnly = `${y}-${m}-${day}`;
    return { mysqlDateTime: `${dateOnly} ${hh}:${mm}:${ss}`, dateOnly };
  }

  const s = String(raw).trim();
  // DD/MM/YYYY HH:mm:ss or DD-MM-YYYY HH:mm:ss
  const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
  if (dmy) {
    const [, dd, mm, yyyy, hh = '00', min = '00', ss = '00'] = dmy;
    const dateOnly = `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
    return {
      mysqlDateTime: `${dateOnly} ${hh.padStart(2, '0')}:${min.padStart(2, '0')}:${ss.padStart(2, '0')}`,
      dateOnly,
    };
  }

  // YYYY-MM-DD HH:mm:ss
  const iso = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:[T\s](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
  if (iso) {
    const [, yyyy, mm, dd, hh = '00', min = '00', ss = '00'] = iso;
    const dateOnly = `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
    return {
      mysqlDateTime: `${dateOnly} ${hh.padStart(2, '0')}:${min.padStart(2, '0')}:${ss.padStart(2, '0')}`,
      dateOnly,
    };
  }

  return null;
}

function isRejectRemark(remark: string): boolean {
  const r = remark.toLowerCase();
  return (
    r.includes('already') ||
    r.includes('dup') ||
    r.includes('reject') ||
    r.includes('fail') ||
    r.includes('error')
  );
}

export default function HistoricalImportPage() {
  const { user } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  // DB Historical Archive Summary
  const [dbSummary, setDbSummary] = useState<HistoricalSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);

  // Users list for attributing scans
  const [usersList, setUsersList] = useState<ManagedUserOption[]>([]);

  // Import Config
  const [uploadMode, setUploadMode] = useState<'plans_and_scans' | 'scans_only'>('plans_and_scans');
  const [assignUserId, setAssignUserId] = useState<number>(user?.id || 1);
  const [defaultCustomer, setDefaultCustomer] = useState<string>('ASL PNR MBP');
  const [defaultVendor, setDefaultVendor] = useState<string>('7201012');
  const [batchSize, setBatchSize] = useState<number>(500);

  // Parsed Workbook State
  const [selectedFileName, setSelectedFileName] = useState<string>('');
  const [selectedFileSizeMB, setSelectedFileSizeMB] = useState<string>('');
  const [isParsing, setIsParsing] = useState(false);
  const [parsedBlocks, setParsedBlocks] = useState<ParsedPlanBlock[]>([]);
  const [previewRows, setPreviewRows] = useState<PreviewRow[]>([]);
  const [fileStats, setFileStats] = useState<{
    totalBlocks: number;
    totalScans: number;
    okCount: number;
    rejectCount: number;
    uniqueParts: number;
    minDate: string;
    maxDate: string;
  } | null>(null);

  // Batch Upload State
  const [uploadStatus, setUploadStatus] = useState<'idle' | 'running' | 'paused' | 'completed' | 'cancelled' | 'error'>('idle');
  const pauseRef = useRef(false);
  const cancelRef = useRef(false);
  const [progress, setProgress] = useState({
    currentBatch: 0,
    totalBatches: 0,
    processedScans: 0,
    totalScans: 0,
    insertedPlans: 0,
    skippedPlans: 0,
    insertedScans: 0,
    skippedScans: 0,
    failedBatches: 0,
    rowsPerSec: 0,
    etaSeconds: 0,
    lastError: '',
  });

  // Clear Historical Data Modal
  const [showClearModal, setShowClearModal] = useState(false);
  const [clearConfirmText, setClearConfirmText] = useState('');
  const [isClearing, setIsClearing] = useState(false);

  const fetchDbSummary = async () => {
    setSummaryLoading(true);
    try {
      const data = await api.get('/api/scan/historical-summary');
      if (data) setDbSummary(data);
    } catch (err) {
      console.error('Failed to fetch historical summary:', err);
    } finally {
      setSummaryLoading(false);
    }
  };

  const fetchUsers = async () => {
    try {
      const data = await api.get('/api/users');
      if (Array.isArray(data)) {
        setUsersList(data.filter((u: ManagedUserOption) => u.is_active));
      }
    } catch {
      // fallback silently
    }
  };

  useEffect(() => {
    fetchDbSummary();
    fetchUsers();
  }, []);

  const handleCustomerPresetChange = (custName: string) => {
    setDefaultCustomer(custName);
    const found = CUSTOMER_PRESETS.find((c) => c.name === custName);
    if (found) setDefaultVendor(found.code);
  };

  // Parse Excel Workbook (handles 55,000+ rows + vertically merged Plan columns cleanly)
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setSelectedFileName(file.name);
    setSelectedFileSizeMB((file.size / (1024 * 1024)).toFixed(2));
    setIsParsing(true);
    setParsedBlocks([]);
    setPreviewRows([]);
    setFileStats(null);
    setUploadStatus('idle');

    // Allow React to paint loading banner before heavy Excel decode
    await new Promise((r) => setTimeout(r, 40));

    try {
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array', cellDates: false });
      const sheetName = wb.SheetNames[0];
      const ws = wb.Sheets[sheetName];

      const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, {
        header: 1,
        raw: true,
        defval: '',
      });

      if (!aoa || aoa.length < 2) {
        toast.error('Excel sheet appears to be empty.');
        return;
      }

      // Detect header row within first 10 rows
      let headerRowIdx = 0;
      let colIdx = {
        part: -1,
        qty: -1,
        bal: -1,
        scanned: -1,
        scanText: -1,
        scanDate: -1,
        remark: -1,
      };

      for (let r = 0; r < Math.min(10, aoa.length); r++) {
        const row = aoa[r] || [];
        const temp = { part: -1, qty: -1, bal: -1, scanned: -1, scanText: -1, scanDate: -1, remark: -1 };
        row.forEach((cell, c) => {
          const h = String(cell || '').trim().toLowerCase().replace(/\s+/g, ' ');
          if (!h) return;
          if (temp.part === -1 && /^part(\s*(no|number))?$/i.test(h)) temp.part = c;
          else if (temp.qty === -1 && /^(qty|quantity|target(\s*qty)?)$/i.test(h)) temp.qty = c;
          else if (temp.bal === -1 && /balance/i.test(h)) temp.bal = c;
          else if (temp.scanned === -1 && /scanned\s*(qty|quantity)/i.test(h)) temp.scanned = c;
          else if (temp.scanText === -1 && /scan\s*text|barcode|label/i.test(h)) temp.scanText = c;
          else if (temp.scanDate === -1 && /scan(ned)?\s*date|timestamp/i.test(h)) temp.scanDate = c;
          else if (temp.remark === -1 && /remark|status/i.test(h)) temp.remark = c;
        });

        if (temp.part !== -1 && (temp.scanText !== -1 || temp.scanDate !== -1)) {
          headerRowIdx = r;
          colIdx = temp;
          break;
        }
      }

      if (colIdx.part === -1 || colIdx.scanText === -1) {
        toast.error(
          'Could not detect required columns ("Part Number", "Scan Text", "Scanned Date", "Remark"). Please verify the Excel headers.'
        );
        return;
      }

      // Build map of merged start rows in Part Number column so blocks are exact
      const mergeStartRows = new Set<number>();
      if (Array.isArray(ws['!merges'])) {
        for (const m of ws['!merges']) {
          if (m.s.c === colIdx.part && m.s.r > headerRowIdx) {
            mergeStartRows.add(m.s.r);
          }
        }
      }

      const blocks: ParsedPlanBlock[] = [];
      const preview: PreviewRow[] = [];
      const uniquePartsSet = new Set<string>();
      const scanOccMap = new Map<string, number>();
      const blockOccMap = new Map<string, number>();

      let currentBlock: ParsedPlanBlock | null = null;
      let totalScans = 0;
      let okCount = 0;
      let rejectCount = 0;
      let minDate = '';
      let maxDate = '';

      for (let r = headerRowIdx + 1; r < aoa.length; r++) {
        const row = aoa[r];
        if (!row || row.length === 0) continue;

        const rawPart = String(row[colIdx.part] ?? '').trim().toUpperCase();
        const rawQty = colIdx.qty !== -1 ? row[colIdx.qty] : '';
        const rawBal = colIdx.bal !== -1 ? row[colIdx.bal] : '';
        const rawScanned = colIdx.scanned !== -1 ? row[colIdx.scanned] : '';
        const scanText = String(row[colIdx.scanText] ?? '').trim();
        const rawScanDate = colIdx.scanDate !== -1 ? row[colIdx.scanDate] : '';
        const remark = colIdx.remark !== -1 ? String(row[colIdx.remark] ?? '').trim() : '';

        // Skip completely empty trailing rows
        if (!rawPart && !scanText && !rawScanDate && !remark) continue;

        const parsedDt = parseExcelDateTime(rawScanDate);
        const mysqlDateTime = parsedDt?.mysqlDateTime || `${new Date().toISOString().split('T')[0]} 00:00:00`;
        const dateOnly = parsedDt?.dateOnly || new Date().toISOString().split('T')[0];

        if (parsedDt) {
          if (!minDate || dateOnly < minDate) minDate = dateOnly;
          if (!maxDate || dateOnly > maxDate) maxDate = dateOnly;
        }

        const isNewBlock = rawPart !== '' || mergeStartRows.has(r) || currentBlock === null;
        if (isNewBlock) {
          const partNo = rawPart || (scanText.includes('$') ? (scanText.split('$')[1] || '').trim().toUpperCase() : '') || 'UNKNOWN';
          const qty = Math.max(0, parseInt(String(rawQty || '0'), 10) || 0);
          const bal = rawBal !== '' && rawBal !== null && rawBal !== undefined
            ? Math.max(0, parseInt(String(rawBal), 10) || 0)
            : 0;
          const scannedQty = rawScanned !== '' && rawScanned !== null && rawScanned !== undefined
            ? Math.max(0, parseInt(String(rawScanned), 10) || 0)
            : Math.max(0, qty - bal);

          const occKey = `${partNo}|${dateOnly}|${qty}|${bal}|${scannedQty}|${scanText}`;
          const blockOcc = (blockOccMap.get(occKey) || 0) + 1;
          blockOccMap.set(occKey, blockOcc);

          currentBlock = {
            blockKey: `blk_${blocks.length}`,
            blockOcc,
            part_number: partNo,
            quantity: qty,
            balance_quantity: bal,
            scanned_quantity: scannedQty,
            plan_date: dateOnly,
            scans: [],
          };
          blocks.push(currentBlock);
          uniquePartsSet.add(partNo);
        } else if (parsedDt && currentBlock && dateOnly < currentBlock.plan_date) {
          currentBlock.plan_date = dateOnly;
        }

        if (currentBlock && (scanText || rawScanDate || remark)) {
          const reject = isRejectRemark(remark);
          if (reject) rejectCount++;
          else okCount++;

          const cleanRemark = remark || (reject ? 'Already Scanned' : 'Ok');
          const scanKey = `${currentBlock.part_number}|${scanText}|${mysqlDateTime}|${reject ? 'reject' : 'success'}|${cleanRemark}`;
          const occ = (scanOccMap.get(scanKey) || 0) + 1;
          scanOccMap.set(scanKey, occ);

          currentBlock.scans.push({
            rowNumber: r + 1,
            scan_text: scanText,
            scanned_date: mysqlDateTime,
            remark: cleanRemark,
            is_reject: reject,
            occ,
          });
          totalScans++;

          if (preview.length < 50) {
            preview.push({
              rowNumber: r + 1,
              part_number: currentBlock.part_number,
              quantity: currentBlock.quantity,
              balance_quantity: currentBlock.balance_quantity,
              scanned_quantity: currentBlock.scanned_quantity,
              scan_text: scanText,
              scanned_date: mysqlDateTime,
              remark: cleanRemark,
              is_reject: reject,
              isBlockStart: isNewBlock,
            });
          }
        }
      }

      if (totalScans === 0) {
        toast.warning('No scan rows found in the uploaded file.');
        return;
      }

      setParsedBlocks(blocks);
      setPreviewRows(preview);
      setFileStats({
        totalBlocks: blocks.length,
        totalScans,
        okCount,
        rejectCount,
        uniqueParts: uniquePartsSet.size,
        minDate: minDate || '—',
        maxDate: maxDate || '—',
      });
      toast.success(`Parsed ${totalScans.toLocaleString()} scan records across ${blocks.length.toLocaleString()} plan blocks!`);
    } catch (err: any) {
      console.error('Excel parse error:', err);
      toast.error(err.message || 'Failed to parse Excel file');
    } finally {
      setIsParsing(false);
    }
  };

  // Build chunked HTTP batches (~batchSize scans per batch, handling huge blocks cleanly)
  const buildBatches = () => {
    const batches: Array<{
      blocks: Array<ParsedPlanBlock & { existing_plan_id?: number }>;
      scanCount: number;
    }> = [];

    let currentBatchBlocks: Array<ParsedPlanBlock & { existing_plan_id?: number }> = [];
    let currentBatchScans = 0;

    for (const blk of parsedBlocks) {
      if (blk.scans.length === 0) continue;

      if (blk.scans.length > batchSize) {
        // Flush pending batch first
        if (currentBatchBlocks.length > 0) {
          batches.push({ blocks: currentBatchBlocks, scanCount: currentBatchScans });
          currentBatchBlocks = [];
          currentBatchScans = 0;
        }
        // Split oversized block into multiple batches sharing the same blockKey
        for (let i = 0; i < blk.scans.length; i += batchSize) {
          const slice = blk.scans.slice(i, i + batchSize);
          batches.push({
            blocks: [{ ...blk, scans: slice }],
            scanCount: slice.length,
          });
        }
      } else {
        if (currentBatchScans + blk.scans.length > batchSize && currentBatchBlocks.length > 0) {
          batches.push({ blocks: currentBatchBlocks, scanCount: currentBatchScans });
          currentBatchBlocks = [];
          currentBatchScans = 0;
        }
        currentBatchBlocks.push(blk);
        currentBatchScans += blk.scans.length;
      }
    }

    if (currentBatchBlocks.length > 0) {
      batches.push({ blocks: currentBatchBlocks, scanCount: currentBatchScans });
    }

    return batches;
  };

  // Execute chunked bulk upload with Pause / Cancel / Retry support
  const handleStartUpload = async () => {
    if (parsedBlocks.length === 0 || !fileStats) return;

    const batches = buildBatches();
    if (batches.length === 0) return;

    pauseRef.current = false;
    cancelRef.current = false;
    setUploadStatus('running');

    const startTime = Date.now();
    const createdPlanIdMap = new Map<string, number>();

    let accInsertedPlans = 0;
    let accSkippedPlans = 0;
    let accInsertedScans = 0;
    let accSkippedScans = 0;
    let accProcessedScans = 0;
    let accFailedBatches = 0;

    setProgress({
      currentBatch: 0,
      totalBatches: batches.length,
      processedScans: 0,
      totalScans: fileStats.totalScans,
      insertedPlans: 0,
      skippedPlans: 0,
      insertedScans: 0,
      skippedScans: 0,
      failedBatches: 0,
      rowsPerSec: 0,
      etaSeconds: 0,
      lastError: '',
    });

    for (let i = 0; i < batches.length; i++) {
      // Wait while paused
      while (pauseRef.current && !cancelRef.current) {
        await new Promise((r) => setTimeout(r, 250));
      }
      if (cancelRef.current) {
        setUploadStatus('cancelled');
        toast.warning('Upload cancelled by user.');
        fetchDbSummary();
        return;
      }

      const batch = batches[i];
      const payloadBlocks = batch.blocks.map((b) => {
        const existingId = createdPlanIdMap.get(b.blockKey);
        return {
          blockKey: b.blockKey,
          blockOcc: b.blockOcc,
          existing_plan_id: existingId,
          part_number: b.part_number,
          quantity: b.quantity,
          balance_quantity: b.balance_quantity,
          scanned_quantity: b.scanned_quantity,
          plan_date: b.plan_date,
          scans: b.scans.map((s) => ({
            scan_text: s.scan_text,
            scanned_date: s.scanned_date,
            remark: s.remark,
            occ: s.occ,
          })),
        };
      });

      const isFinalBatch = i === batches.length - 1;
      let batchSuccess = false;
      let lastErrMsg = '';

      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const res = await api.post('/api/scan/import-historical-batch', {
            uploadMode,
            assignUserId,
            defaultCustomerName: defaultCustomer,
            defaultVendorCode: defaultVendor,
            blocks: payloadBlocks,
            isFinalBatch,
            totalSummary: isFinalBatch
              ? {
                  insertedPlans: accInsertedPlans,
                  insertedScans: accInsertedScans,
                  skippedScans: accSkippedScans,
                }
              : null,
          });

          if (res?.blockPlanIds) {
            for (const [k, id] of Object.entries(res.blockPlanIds)) {
              createdPlanIdMap.set(k, Number(id));
            }
          }

          accInsertedPlans += Number(res?.insertedPlans || 0);
          accSkippedPlans += Number(res?.skippedPlans || 0);
          accInsertedScans += Number(res?.insertedScans || 0);
          accSkippedScans += Number(res?.skippedScans || 0);
          batchSuccess = true;
          break;
        } catch (err: any) {
          lastErrMsg = err?.message || 'Batch upload failed';
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
          }
        }
      }

      if (!batchSuccess) {
        accFailedBatches++;
      }

      accProcessedScans += batch.scanCount;
      const elapsedSec = Math.max(0.5, (Date.now() - startTime) / 1000);
      const speed = Math.round(accProcessedScans / elapsedSec);
      const remaining = Math.max(0, fileStats.totalScans - accProcessedScans);
      const eta = speed > 0 ? Math.round(remaining / speed) : 0;

      setProgress({
        currentBatch: i + 1,
        totalBatches: batches.length,
        processedScans: accProcessedScans,
        totalScans: fileStats.totalScans,
        insertedPlans: accInsertedPlans,
        skippedPlans: accSkippedPlans,
        insertedScans: accInsertedScans,
        skippedScans: accSkippedScans,
        failedBatches: accFailedBatches,
        rowsPerSec: speed,
        etaSeconds: eta,
        lastError: batchSuccess ? '' : lastErrMsg,
      });
    }

    if (accFailedBatches > 0) {
      setUploadStatus('error');
      toast.warning(
        `Finished with ${accFailedBatches} failed batch(es). ${accInsertedScans.toLocaleString()} scans inserted.`
      );
    } else {
      setUploadStatus('completed');
      toast.success(
        `Import complete! ${accInsertedScans.toLocaleString()} scans inserted (${accSkippedScans.toLocaleString()} duplicates skipped).`
      );
    }

    fetchDbSummary();
  };

  const handleTogglePause = () => {
    if (uploadStatus === 'running') {
      pauseRef.current = true;
      setUploadStatus('paused');
    } else if (uploadStatus === 'paused') {
      pauseRef.current = false;
      setUploadStatus('running');
    }
  };

  const handleCancelUpload = () => {
    cancelRef.current = true;
    pauseRef.current = false;
  };

  const handleClearHistorical = async () => {
    if (clearConfirmText.trim() !== 'DELETE') return;
    setIsClearing(true);
    try {
      const res = await api.delete('/api/scan/historical-clear');
      toast.success(res.message || 'Historical archive cleared');
      setShowClearModal(false);
      setClearConfirmText('');
      fetchDbSummary();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to clear historical data');
    } finally {
      setIsClearing(false);
    }
  };

  const pct =
    progress.totalScans > 0
      ? Math.min(100, Math.round((progress.processedScans / progress.totalScans) * 100))
      : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-6 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-teal-500/10 text-teal-400 border border-teal-500/20">
              High-Volume Bulk Loader (55,000+ Records)
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight flex items-center gap-2.5">
            <FileSpreadsheet className="w-6 h-6 text-teal-400" />
            Historical Scan Data Import
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Upload legacy Excel scan exports with merged Plan/Quantity rows directly into MySQL in safe batched transactions
          </p>
        </div>

        <div className="flex items-center gap-2 self-start md:self-auto">
          <button
            type="button"
            onClick={fetchDbSummary}
            disabled={summaryLoading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${summaryLoading ? 'animate-spin text-teal-400' : ''}`} />
            Refresh Archive Stats
          </button>
          {(dbSummary?.total_scans || 0) > 0 && (
            <button
              type="button"
              onClick={() => setShowClearModal(true)}
              disabled={uploadStatus === 'running' || uploadStatus === 'paused'}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-400 text-xs font-semibold border border-red-500/30 cursor-pointer disabled:opacity-40"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Archive
            </button>
          )}
        </div>
      </div>

      {/* Live DB Archive Stats */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <span className="text-[11px] font-semibold uppercase text-slate-400 block">Archived Plans</span>
          <span className="text-xl font-bold text-sky-400 font-mono mt-1 block">
            {(dbSummary?.total_plans ?? 0).toLocaleString()}
          </span>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <span className="text-[11px] font-semibold uppercase text-slate-400 block">Archived Scans</span>
          <span className="text-xl font-bold text-teal-400 font-mono mt-1 block">
            {(dbSummary?.total_scans ?? 0).toLocaleString()}
          </span>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <span className="text-[11px] font-semibold uppercase text-slate-400 block">Verified (Ok)</span>
          <span className="text-xl font-bold text-emerald-400 font-mono mt-1 block">
            {(dbSummary?.ok_scans ?? 0).toLocaleString()}
          </span>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <span className="text-[11px] font-semibold uppercase text-slate-400 block">Duplicates (Already Scanned)</span>
          <span className="text-xl font-bold text-amber-400 font-mono mt-1 block">
            {(dbSummary?.duplicate_scans ?? 0).toLocaleString()}
          </span>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 col-span-2 md:col-span-1">
          <span className="text-[11px] font-semibold uppercase text-slate-400 block">Date Span</span>
          <span className="text-xs font-bold text-slate-200 font-mono mt-2 block">
            {dbSummary?.earliest_date
              ? `${new Date(dbSummary.earliest_date).toLocaleDateString('en-GB')} → ${new Date(dbSummary.latest_date!).toLocaleDateString('en-GB')}`
              : 'No archive yet'}
          </span>
        </div>
      </div>

      {/* Info Banner */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 flex items-start gap-3 text-xs text-slate-300">
        <Info className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p>
            <strong className="text-white">Supported Excel Layout:</strong> Columns <span className="font-mono text-teal-300">Part Number</span>, <span className="font-mono text-teal-300">Quantity</span>, <span className="font-mono text-teal-300">Balance Quantity</span>, <span className="font-mono text-teal-300">Scanned Quantity</span> (including vertically merged rows), <span className="font-mono text-teal-300">Scan Text</span>, <span className="font-mono text-teal-300">Scanned Date</span>, and <span className="font-mono text-teal-300">Remark</span> (<span className="text-emerald-400">Ok</span> / <span className="text-amber-400">Already Scanned</span>).
          </p>
          <p className="text-slate-400 text-[11px]">
            Historical plans are isolated from today's active scanning & gate-pass queue (<span className="font-mono">is_historical = 1</span>) so daily operations remain unaffected, while scans are fully indexed for Analytics, Search, and Historical Reports. Uploads are chunked & idempotent—re-uploading the same file safely skips duplicates.
          </p>
        </div>
      </div>

      {/* Upload Config & File Picker */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: Configuration */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-white flex items-center gap-2 border-b border-slate-800 pb-3">
            <Database className="w-4 h-4 text-teal-400" />
            Import Options
          </h3>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-teal-400" />
              Import Mode
            </label>
            <select
              value={uploadMode}
              disabled={uploadStatus === 'running' || uploadStatus === 'paused'}
              onChange={(e) => setUploadMode(e.target.value as 'plans_and_scans' | 'scans_only')}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
            >
              <option value="plans_and_scans">Plans + Scan Logs (Recommended)</option>
              <option value="scans_only">Scan Logs Only</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-sky-400" />
              Attribute Historical Scans To User
            </label>
            <select
              value={assignUserId}
              disabled={uploadStatus === 'running' || uploadStatus === 'paused'}
              onChange={(e) => setAssignUserId(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
            >
              {usersList.length === 0 ? (
                <option value={user?.id || 1}>{user?.name || 'Admin'} (@{user?.username || 'admin'})</option>
              ) : (
                usersList.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} (@{u.username}) — {u.role.toUpperCase()}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-emerald-400" />
              Default Customer (Fallback if missing in barcode)
            </label>
            <select
              value={defaultCustomer}
              disabled={uploadStatus === 'running' || uploadStatus === 'paused'}
              onChange={(e) => handleCustomerPresetChange(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
            >
              {CUSTOMER_PRESETS.map((c) => (
                <option key={c.code} value={c.name}>
                  {c.name} ({c.code})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-amber-400" />
              Batch Size (Rows per HTTP Request)
            </label>
            <select
              value={batchSize}
              disabled={uploadStatus === 'running' || uploadStatus === 'paused'}
              onChange={(e) => setBatchSize(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
            >
              <option value={250}>250 rows / batch (Safest for slow network)</option>
              <option value={500}>500 rows / batch (Recommended for 55k+)</option>
              <option value={1000}>1,000 rows / batch (Fastest)</option>
            </select>
          </div>
        </div>

        {/* Right: File Dropzone & Summary */}
        <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col justify-between space-y-5">
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-2 border-b border-slate-800 pb-3 mb-4">
              <Upload className="w-4 h-4 text-teal-400" />
              Select Excel File (.xlsx / .xls / .csv)
            </h3>

            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileChange}
              disabled={isParsing || uploadStatus === 'running' || uploadStatus === 'paused'}
              className="hidden"
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isParsing || uploadStatus === 'running' || uploadStatus === 'paused'}
              className="w-full border-2 border-dashed border-slate-700 hover:border-teal-500/70 bg-slate-950/60 hover:bg-slate-950 rounded-2xl p-6 text-center transition-all cursor-pointer disabled:opacity-50"
            >
              {isParsing ? (
                <div className="flex flex-col items-center gap-2">
                  <Loader2 className="w-8 h-8 animate-spin text-teal-400" />
                  <p className="text-sm font-semibold text-white">Decoding & analyzing Excel workbook...</p>
                  <p className="text-xs text-slate-400">Large 55,000+ row files take a few seconds in browser memory</p>
                </div>
              ) : selectedFileName ? (
                <div className="flex flex-col items-center gap-1.5">
                  <FileSpreadsheet className="w-8 h-8 text-teal-400" />
                  <p className="text-sm font-bold text-white font-mono">{selectedFileName}</p>
                  <p className="text-xs text-slate-400">{selectedFileSizeMB} MB &bull; Click to pick a different file</p>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-2">
                  <Upload className="w-8 h-8 text-slate-400" />
                  <p className="text-sm font-semibold text-white">Click to select your Historical Scan Excel file</p>
                  <p className="text-xs text-slate-500">Supports 55,000+ rows with vertically merged Plan cells</p>
                </div>
              )}
            </button>
          </div>

          {fileStats && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5 text-center">
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5">
                  <span className="text-[10px] text-slate-400 uppercase block">Plan Blocks</span>
                  <span className="text-base font-bold text-sky-400 font-mono">{fileStats.totalBlocks.toLocaleString()}</span>
                </div>
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5">
                  <span className="text-[10px] text-slate-400 uppercase block">Total Scans</span>
                  <span className="text-base font-bold text-white font-mono">{fileStats.totalScans.toLocaleString()}</span>
                </div>
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5">
                  <span className="text-[10px] text-slate-400 uppercase block">Ok Scans</span>
                  <span className="text-base font-bold text-emerald-400 font-mono">{fileStats.okCount.toLocaleString()}</span>
                </div>
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5">
                  <span className="text-[10px] text-slate-400 uppercase block">Duplicates</span>
                  <span className="text-base font-bold text-amber-400 font-mono">{fileStats.rejectCount.toLocaleString()}</span>
                </div>
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5">
                  <span className="text-[10px] text-slate-400 uppercase block">Unique Parts</span>
                  <span className="text-base font-bold text-teal-400 font-mono">{fileStats.uniqueParts.toLocaleString()}</span>
                </div>
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-2.5">
                  <span className="text-[10px] text-slate-400 uppercase block">Date Range</span>
                  <span className="text-[11px] font-bold text-slate-200 font-mono block mt-0.5">
                    {fileStats.minDate}
                    <br />
                    {fileStats.maxDate}
                  </span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center gap-3">
                {(uploadStatus === 'idle' || uploadStatus === 'completed' || uploadStatus === 'cancelled' || uploadStatus === 'error') && (
                  <button
                    type="button"
                    onClick={handleStartUpload}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white text-sm font-bold shadow-lg cursor-pointer"
                  >
                    <Play className="w-4 h-4" />
                    Start Bulk Import ({fileStats.totalScans.toLocaleString()} Scans)
                  </button>
                )}

                {(uploadStatus === 'running' || uploadStatus === 'paused') && (
                  <>
                    <button
                      type="button"
                      onClick={handleTogglePause}
                      className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-sm font-bold cursor-pointer"
                    >
                      {uploadStatus === 'paused' ? (
                        <>
                          <Play className="w-4 h-4" /> Resume Import
                        </>
                      ) : (
                        <>
                          <Pause className="w-4 h-4" /> Pause Import
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleCancelUpload}
                      className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-bold cursor-pointer"
                    >
                      <Square className="w-4 h-4" /> Cancel
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Live Upload Progress Card */}
      {uploadStatus !== 'idle' && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 shadow-xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {uploadStatus === 'running' && <Loader2 className="w-5 h-5 animate-spin text-teal-400" />}
              {uploadStatus === 'paused' && <Pause className="w-5 h-5 text-amber-400" />}
              {uploadStatus === 'completed' && <CheckCircle2 className="w-5 h-5 text-emerald-400" />}
              {(uploadStatus === 'error' || uploadStatus === 'cancelled') && <XCircle className="w-5 h-5 text-red-400" />}
              <h3 className="text-sm font-bold text-white">
                {uploadStatus === 'running' && `Importing Batch ${progress.currentBatch} of ${progress.totalBatches}...`}
                {uploadStatus === 'paused' && `Paused at Batch ${progress.currentBatch} of ${progress.totalBatches}`}
                {uploadStatus === 'completed' && 'Historical Bulk Import Completed Successfully!'}
                {uploadStatus === 'cancelled' && 'Import Cancelled'}
                {uploadStatus === 'error' && `Completed with ${progress.failedBatches} Failed Batch(es)`}
              </h3>
            </div>
            <div className="text-xs font-mono text-slate-300">
              {progress.processedScans.toLocaleString()} / {progress.totalScans.toLocaleString()} rows ({pct}%)
              {uploadStatus === 'running' && progress.rowsPerSec > 0 && (
                <span className="text-teal-400 ml-2">
                  &bull; {progress.rowsPerSec} rows/s &bull; ETA ~{progress.etaSeconds}s
                </span>
              )}
            </div>
          </div>

          <div className="w-full h-4 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
            <div
              className={`h-full transition-all duration-300 ${
                uploadStatus === 'completed'
                  ? 'bg-emerald-500'
                  : uploadStatus === 'error' || uploadStatus === 'cancelled'
                  ? 'bg-amber-500'
                  : 'bg-gradient-to-r from-teal-500 to-emerald-400'
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
            <div className="bg-slate-950 p-3 rounded-xl border border-slate-800">
              <span className="text-[10px] text-slate-500 uppercase block">Plans Inserted</span>
              <span className="text-base font-bold text-sky-400 font-mono">{progress.insertedPlans.toLocaleString()}</span>
            </div>
            <div className="bg-slate-950 p-3 rounded-xl border border-slate-800">
              <span className="text-[10px] text-slate-500 uppercase block">Scans Inserted</span>
              <span className="text-base font-bold text-emerald-400 font-mono">{progress.insertedScans.toLocaleString()}</span>
            </div>
            <div className="bg-slate-950 p-3 rounded-xl border border-slate-800">
              <span className="text-[10px] text-slate-500 uppercase block">Duplicates Skipped</span>
              <span className="text-base font-bold text-amber-400 font-mono">{progress.skippedScans.toLocaleString()}</span>
            </div>
            <div className="bg-slate-950 p-3 rounded-xl border border-slate-800">
              <span className="text-[10px] text-slate-500 uppercase block">Plans Skipped</span>
              <span className="text-base font-bold text-slate-400 font-mono">{progress.skippedPlans.toLocaleString()}</span>
            </div>
            <div className="bg-slate-950 p-3 rounded-xl border border-slate-800">
              <span className="text-[10px] text-slate-500 uppercase block">Failed Batches</span>
              <span className={`text-base font-bold font-mono ${progress.failedBatches > 0 ? 'text-red-400' : 'text-slate-400'}`}>
                {progress.failedBatches}
              </span>
            </div>
          </div>

          {progress.lastError && (
            <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-3 text-xs text-red-300 font-mono">
              Last Batch Error: {progress.lastError}
            </div>
          )}
        </div>
      )}

      {/* Preview Table (First 50 Parsed Rows) */}
      {previewRows.length > 0 && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl shadow-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <ScanLine className="w-4 h-4 text-teal-400" />
              Parsed Data Preview (First {previewRows.length} of {fileStats?.totalScans.toLocaleString()} Rows)
            </h3>
            <span className="text-[11px] text-slate-400">
              Merged plan headers automatically resolved onto each scan row
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-950/70 border-b border-slate-800 text-[11px] font-bold text-slate-400 uppercase">
                  <th className="py-3 px-3">Row</th>
                  <th className="py-3 px-3">Part Number</th>
                  <th className="py-3 px-3 text-right">Qty</th>
                  <th className="py-3 px-3 text-right">Bal</th>
                  <th className="py-3 px-3 text-right">Scanned</th>
                  <th className="py-3 px-4">Scan Text</th>
                  <th className="py-3 px-3">Scanned Date</th>
                  <th className="py-3 px-3 text-center">Remark</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-slate-300">
                {previewRows.map((row) => (
                  <tr
                    key={row.rowNumber}
                    className={`hover:bg-slate-800/40 ${row.isBlockStart ? 'border-t-2 border-slate-700/80' : ''}`}
                  >
                    <td className="py-2.5 px-3 font-mono text-slate-500">{row.rowNumber}</td>
                    <td className="py-2.5 px-3 font-mono font-bold text-white">
                      {row.part_number}
                      {row.isBlockStart && (
                        <span className="ml-1.5 text-[9px] px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-400 border border-sky-500/20">
                          PLAN
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono">{row.quantity}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-amber-300">{row.balance_quantity}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-teal-300">{row.scanned_quantity}</td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-200 max-w-md truncate" title={row.scan_text}>
                      {row.scan_text}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                      <Calendar className="w-3 h-3 inline mr-1 text-slate-500" />
                      {row.scanned_date}
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold border ${
                          row.is_reject
                            ? 'bg-red-500/10 text-red-400 border-red-500/20'
                            : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                        }`}
                      >
                        {row.remark}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Clear Historical Archive Confirmation Modal */}
      {showClearModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 w-full max-w-md shadow-2xl space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-red-500/10 text-red-400 flex items-center justify-center border border-red-500/20 mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div className="text-center space-y-1">
              <h3 className="text-lg font-bold text-white">Clear Historical Archive</h3>
              <p className="text-xs text-slate-400">
                This removes ONLY imported historical records (<span className="font-mono text-red-300">HIST_%</span> scans and <span className="font-mono text-red-300">is_historical = 1</span> plans). Live operational plans and scans remain untouched.
              </p>
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-400">
                Type <strong className="text-white">DELETE</strong> to confirm:
              </label>
              <input
                type="text"
                value={clearConfirmText}
                onChange={(e) => setClearConfirmText(e.target.value)}
                placeholder="Type DELETE"
                className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white text-sm font-mono focus:outline-none focus:ring-2 focus:ring-red-500"
              />
            </div>
            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowClearModal(false);
                  setClearConfirmText('');
                }}
                disabled={isClearing}
                className="flex-1 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleClearHistorical}
                disabled={clearConfirmText.trim() !== 'DELETE' || isClearing}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-xs cursor-pointer disabled:opacity-40"
              >
                {isClearing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                Clear Archive
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
