import { useRef, useState } from 'react';
import { Download, Loader2, Printer, X } from 'lucide-react';
import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';
import type { Order, SiteSettings } from '../../types';
import { formatBDT, formatDateBn } from '../../utils/formatters';
import { BrandLogo } from '../common/BrandLogo';

interface InvoiceReportModalProps {
  order: Order | null;
  settings: SiteSettings;
  onClose: () => void;
}

// Deterministic crisp SVG QR-style matrix generated from Order ID
function OrderQrMatrix({ value }: { value: string }) {
  const size = 15;
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const cells: boolean[][] = [];
  for (let r = 0; r < size; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < size; c++) {
      const inFinder =
        (r < 4 && c < 4) ||
        (r < 4 && c >= size - 4) ||
        (r >= size - 4 && c < 4);
      if (inFinder) {
        const lr = r < 4 ? r : r - (size - 4);
        const lc = c < 4 ? c : c - (size - 4);
        row.push(
          lr === 0 ||
            lr === 3 ||
            lc === 0 ||
            lc === 3 ||
            (lr === 1 && lc === 1) ||
            (lr === 2 && lc === 2)
        );
      } else {
        hash ^= r * 31 + c * 17 + value.charCodeAt((r + c) % value.length);
        hash = Math.imul(hash, 16777619);
        row.push(Math.abs(hash) % 10 > 4);
      }
    }
    cells.push(row);
  }

  return (
    <svg
      width={68}
      height={68}
      viewBox={`0 0 ${size} ${size}`}
      className="border border-gray-900 bg-white p-1"
      aria-label={`Order QR ${value}`}
    >
      {cells.map((row, r) =>
        row.map((filled, c) =>
          filled ? <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#0F172A" /> : null
        )
      )}
    </svg>
  );
}

const STATUS_LABEL: Record<Order['status'], string> = {
  Pending: 'PENDING',
  Processing: 'PROCESSING',
  Delivered: 'DELIVERED',
  Canceled: 'CANCELED',
};

const PAYMENT_LABEL: Record<Order['paymentMethod'], string> = {
  cod: 'CASH ON DELIVERY',
  bkash: 'BKASH',
  nagad: 'NAGAD',
  card: 'CARD PAYMENT',
};

async function captureNodeToPng(node: HTMLElement): Promise<string> {
  try {
    return await toPng(node, {
      backgroundColor: '#FFFFFF',
      pixelRatio: 2.5,
      cacheBust: true,
    });
  } catch {
    // Retry skipping external stylesheets if cross-origin Google Fonts block canvas serialization
    return await toPng(node, {
      backgroundColor: '#FFFFFF',
      pixelRatio: 2.5,
      cacheBust: true,
      skipFonts: true,
    });
  }
}

export function InvoiceReportModal({ order, settings, onClose }: InvoiceReportModalProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const [busyMode, setBusyMode] = useState<'none' | 'print' | 'download'>('none');
  const [hint, setHint] = useState('');

  if (!order) return null;

  const flashHint = (msg: string) => {
    setHint(msg);
    setTimeout(() => setHint(''), 4200);
  };

  // Generates a pixel-identical A4 PDF from the exact preview sheet DOM
  const buildPdfBlobFromPreview = async (): Promise<Blob | null> => {
    if (!sheetRef.current) return null;
    const dataUrl = await captureNodeToPng(sheetRef.current);

    const img = new Image();
    img.src = dataUrl;
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Image load failed'));
    });

    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const margin = 10;
    const maxWidth = pageWidth - margin * 2;
    const maxHeight = pageHeight - margin * 2;

    const imgAspect = img.naturalWidth / img.naturalHeight;
    let drawW = maxWidth;
    let drawH = drawW / imgAspect;
    if (drawH > maxHeight) {
      drawH = maxHeight;
      drawW = drawH * imgAspect;
    }
    const offsetX = (pageWidth - drawW) / 2;
    pdf.addImage(dataUrl, 'PNG', offsetX, margin, drawW, drawH, undefined, 'FAST');
    return pdf.output('blob');
  };

  const handleDownloadPdf = async () => {
    if (busyMode !== 'none') return;
    setBusyMode('download');
    try {
      const pdfBlob = await buildPdfBlobFromPreview();
      if (!pdfBlob) throw new Error('Could not capture invoice.');
      const url = URL.createObjectURL(pdfBlob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `INVOICE-${order.id}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2500);
      flashHint(`DOWNLOADED: INVOICE-${order.id}.PDF (EXACT COPY).`);
    } catch {
      // Fallback: download exact PNG image directly if PDF step fails
      try {
        if (!sheetRef.current) return;
        const dataUrl = await captureNodeToPng(sheetRef.current);
        const link = document.createElement('a');
        link.href = dataUrl;
        link.download = `INVOICE-${order.id}.png`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        flashHint(`DOWNLOADED: INVOICE-${order.id}.PNG (EXACT COPY).`);
      } catch {
        flashHint('DOWNLOAD FAILED — PLEASE TRY PRINT.');
      }
    } finally {
      setBusyMode('none');
    }
  };

  const handlePrint = async () => {
    if (busyMode !== 'none') return;
    setBusyMode('print');
    try {
      // First trigger native window.print() — uses exact @media print rules on #bt-printable-invoice-sheet
      const isEmbedded = (() => {
        try {
          return window.self !== window.top;
        } catch {
          return true;
        }
      })();

      if (!isEmbedded) {
        window.print();
        setBusyMode('none');
        return;
      }

      // Inside embedded preview iframe: try direct print first, and also prepare exact printable PNG iframe fallback
      let printed = false;
      try {
        window.focus();
        window.print();
        printed = true;
      } catch {
        printed = false;
      }

      // Also capture exact image so if the iframe sandbox silently swallows print(), user immediately gets the exact copy!
      if (!printed && sheetRef.current) {
        await handleDownloadPdf();
      } else {
        flashHint('PRINT SENT! IF PREVIEW BLOCKS PRINT, CLICK DOWNLOAD PDF.');
      }
    } finally {
      setBusyMode('none');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-6 bg-black/70 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="PRINTABLE INVOICE"
      onClick={onClose}
    >
      <div
        id="bt-printable-invoice"
        className="w-full max-w-2xl bg-white border border-gray-300 rounded-sm shadow-2xl my-auto overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Action Bar (hidden in print) */}
        <div className="px-4 sm:px-5 py-3 bg-[#F8F9FA] border-b border-gray-200 flex flex-wrap items-center justify-between gap-2 no-print">
          <span className="text-xs font-extrabold text-[#0B1E40]">
            CASH MEMO / INVOICE PREVIEW
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busyMode !== 'none'}
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#007562] text-white rounded-xs text-xs font-extrabold hover:bg-[#005C4D] disabled:opacity-60 cursor-pointer"
            >
              {busyMode === 'print' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Printer className="w-3.5 h-3.5" />
              )}
              <span>PRINT</span>
            </button>
            <button
              type="button"
              disabled={busyMode !== 'none'}
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#0B1E40] text-white rounded-xs text-xs font-extrabold hover:bg-[#162C58] disabled:opacity-60 cursor-pointer"
            >
              {busyMode === 'download' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>DOWNLOAD PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="CLOSE"
              className="w-8 h-8 border border-gray-300 rounded-xs bg-white hover:bg-[#0B1E40] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {hint && (
          <div className="px-5 py-2 bg-[#ECFDF5] border-b border-[#A7F3D0] text-[11px] font-extrabold text-[#065F46] no-print">
            {hint}
          </div>
        )}

        {/* Exact Printable / Downloadable Invoice Sheet — Captured Pixel-Identically */}
        <div
          ref={sheetRef}
          id="bt-printable-invoice-sheet"
          className="p-6 sm:p-8 space-y-6 text-[#0F172A] bg-white"
        >
          <div className="flex items-start justify-between gap-4 pb-5 border-b-2 border-[#0F172A]">
            <div className="space-y-1.5">
              <BrandLogo name={settings.siteName} variant="dark" size="lg" />
              <p className="text-xs font-bold text-gray-500">{settings.tagline}</p>
              <p className="text-xs font-semibold text-gray-700 pt-1">{settings.address}</p>
              <p className="text-xs font-mono font-bold text-gray-700">
                {settings.phone} · {settings.email}
              </p>
            </div>
            <div className="flex flex-col items-end gap-2 shrink-0">
              <OrderQrMatrix value={order.id} />
              <div className="text-right">
                <div className="text-[11px] font-bold text-gray-500">INVOICE NO</div>
                <div className="font-mono text-sm font-extrabold">{order.id}</div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 text-xs">
            <div className="space-y-1">
              <div className="font-extrabold text-[#F26522] border-b border-gray-200 pb-1 mb-1.5">
                CUSTOMER DETAILS
              </div>
              <div className="font-extrabold text-sm">{order.customerName}</div>
              <div className="font-mono font-bold">{order.customerPhone}</div>
              <div className="leading-relaxed font-semibold text-gray-700">
                {order.address}, {order.city}
              </div>
              {order.note && (
                <div className="text-gray-500 font-semibold pt-1">NOTE: {order.note}</div>
              )}
            </div>
            <div className="space-y-1 sm:text-right">
              <div className="font-extrabold text-[#F26522] border-b border-gray-200 pb-1 mb-1.5">
                ORDER DETAILS
              </div>
              <div>
                DATE: <strong>{formatDateBn(order.createdAt)}</strong>
              </div>
              <div>
                STATUS: <strong>{STATUS_LABEL[order.status]}</strong>
              </div>
              <div>
                PAYMENT: <strong>{PAYMENT_LABEL[order.paymentMethod]}</strong>
              </div>
              {order.transactionId && (
                <div className="font-mono font-bold">TRXID: {order.transactionId}</div>
              )}
            </div>
          </div>

          {/* Itemized Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse border border-gray-900">
              <thead className="bg-gray-100">
                <tr>
                  <th className="border border-gray-900 px-3 py-2 text-left font-extrabold">
                    PRODUCT &amp; SKU
                  </th>
                  <th className="border border-gray-900 px-3 py-2 text-center w-20 font-extrabold">
                    QTY
                  </th>
                  <th className="border border-gray-900 px-3 py-2 text-right w-24 font-extrabold">
                    PRICE
                  </th>
                  <th className="border border-gray-900 px-3 py-2 text-right w-28 font-extrabold">
                    TOTAL
                  </th>
                </tr>
              </thead>
              <tbody>
                {order.items.map((item, idx) => (
                  <tr key={`${item.sku}-${idx}`}>
                    <td className="border border-gray-900 px-3 py-2.5">
                      <div className="font-bold">{item.name}</div>
                      <div className="text-[11px] text-gray-500 font-mono">
                        {item.sku}
                        {item.variant ? ` · ${item.variant}` : ''}
                      </div>
                    </td>
                    <td className="border border-gray-900 px-3 py-2.5 text-center font-mono font-bold tabular-nums">
                      {item.quantity}
                    </td>
                    <td className="border border-gray-900 px-3 py-2.5 text-right tabular-nums">
                      {formatBDT(item.price)}
                    </td>
                    <td className="border border-gray-900 px-3 py-2.5 text-right font-extrabold tabular-nums">
                      {formatBDT(item.price * item.quantity)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Totals */}
          <div className="flex justify-end">
            <div className="w-full sm:w-72 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-gray-600 font-bold">SUBTOTAL</span>
                <span className="font-bold tabular-nums">{formatBDT(order.subtotal)}</span>
              </div>
              {order.discountAmount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span className="font-bold">
                    DISCOUNT SAVED {order.couponCode ? `(${order.couponCode})` : ''}
                  </span>
                  <span className="font-bold tabular-nums">
                    −{formatBDT(order.discountAmount)}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-gray-600 font-bold">DELIVERY</span>
                <span className="font-bold tabular-nums">
                  {order.deliveryCharge === 0 ? 'FREE' : formatBDT(order.deliveryCharge)}
                </span>
              </div>
              <div className="flex justify-between text-base font-extrabold pt-2 border-t-2 border-gray-900">
                <span>GRAND TOTAL</span>
                <span className="text-[#F26522] tabular-nums">{formatBDT(order.total)}</span>
              </div>
            </div>
          </div>

          <div className="pt-6 border-t border-gray-200 flex items-center justify-between text-[11px] font-bold text-gray-500">
            <span>THANK YOU FOR SHOPPING WITH {settings.siteName}.</span>
            <span>OWNER: {settings.ownerName}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
