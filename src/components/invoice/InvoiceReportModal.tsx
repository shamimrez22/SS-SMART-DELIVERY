import { useEffect, useRef, useState } from 'react';
import { Download, Loader2, Printer, X } from 'lucide-react';
import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { QRCodeSVG } from 'qrcode.react';
import type { Order, SiteSettings } from '../../types';
import { formatBDT, formatDateBn, sanitizePhoneForLink } from '../../utils/formatters';
import { BrandLogo } from '../common/BrandLogo';

interface InvoiceReportModalProps {
  order: Order | null;
  settings: SiteSettings;
  onClose: () => void;
}

// Real scannable QR code (encodes customer phone tel: link for instant mobile scan)
function OrderQrMatrix({ value }: { value: string }) {
  return (
    <div
      className="border border-[#0F172A] bg-[#FFFFFF] p-1 inline-flex items-center justify-center"
      aria-label={`Order QR ${value}`}
    >
      <QRCodeSVG value={value} size={74} level="M" bgColor="#FFFFFF" fgColor="#0F172A" />
    </div>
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

function cleanupPrintMount() {
  document.body.classList.remove('bt-printing-invoice');
  const existing = document.getElementById('bt-print-mount');
  if (existing) existing.remove();
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function InvoiceReportModal({ order, settings, onClose }: InvoiceReportModalProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const busyRef = useRef(false);
  const hintTimerRef = useRef<number | null>(null);
  const [busyMode, setBusyMode] = useState<'none' | 'print' | 'download'>('none');
  const [hint, setHint] = useState<{ text: string; tone: 'success' | 'info' } | null>(null);

  useEffect(() => {
    return () => {
      cleanupPrintMount();
      if (hintTimerRef.current !== null) {
        window.clearTimeout(hintTimerRef.current);
      }
    };
  }, []);

  if (!order) return null;

  const flashHint = (text: string, tone: 'success' | 'info' = 'success', ms = 6000) => {
    setHint({ text, tone });
    if (hintTimerRef.current !== null) {
      window.clearTimeout(hintTimerRef.current);
    }
    hintTimerRef.current = window.setTimeout(() => {
      setHint(null);
      hintTimerRef.current = null;
    }, ms);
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

  const downloadInvoiceFile = async (reasonMsg?: string) => {
    try {
      const pdfBlob = await buildPdfBlobFromPreview();
      if (!pdfBlob) throw new Error('Could not capture invoice.');
      triggerBlobDownload(pdfBlob, `INVOICE-${order.id}.pdf`);
      flashHint(
        reasonMsg || `ডাউনলোড সম্পন্ন: INVOICE-${order.id}.pdf`,
        reasonMsg ? 'info' : 'success',
        reasonMsg ? 9000 : 5000,
      );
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
        flashHint(
          reasonMsg || `ডাউনলোড সম্পন্ন: INVOICE-${order.id}.png`,
          reasonMsg ? 'info' : 'success',
          reasonMsg ? 9000 : 5000,
        );
      } catch {
        flashHint('ডাউনলোড ব্যর্থ হয়েছে — অনুগ্রহ করে লাইভ লিংক থেকে প্রিন্ট করুন।', 'info', 7000);
      }
    }
  };

  const handleDownloadPdf = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyMode('download');
    try {
      await downloadInvoiceFile();
    } finally {
      busyRef.current = false;
      setBusyMode('none');
    }
  };

  const handlePrint = () => {
    if (busyRef.current || !sheetRef.current) return;
    busyRef.current = true;
    setBusyMode('print');

    const isEmbedded = (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

    // Mount a clean clone directly under <body> so @media print hides #root completely
    // and never clips the invoice inside overflow:hidden or fixed modal wrappers.
    cleanupPrintMount();
    const mount = document.createElement('div');
    mount.id = 'bt-print-mount';
    const clone = sheetRef.current.cloneNode(true) as HTMLElement;
    clone.style.margin = '0';
    clone.style.width = '100%';
    clone.style.maxWidth = '100%';
    mount.appendChild(clone);
    document.body.appendChild(mount);
    document.body.classList.add('bt-printing-invoice');

    let printDialogFired = false;
    let cleaned = false;

    const finishCleanup = () => {
      if (cleaned) return;
      cleaned = true;
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('afterprint', onAfterPrint);
      cleanupPrintMount();
    };

    const onBeforePrint = () => {
      printDialogFired = true;
    };

    const onAfterPrint = () => {
      finishCleanup();
      busyRef.current = false;
      setBusyMode('none');
    };

    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('afterprint', onAfterPrint);

    let printThrew = false;
    try {
      // Must stay synchronous inside click handler to preserve browser print gesture!
      window.focus();
      window.print();
    } catch {
      printThrew = true;
    }

    // Check shortly after: in sandboxed iframes (without allow-modals), window.print()
    // returns silently without firing 'beforeprint' or 'afterprint'.
    window.setTimeout(async () => {
      if (printDialogFired && !printThrew) {
        // Native print dialog opened; clean up after dialog closes if afterprint didn't fire
        if (!cleaned) {
          finishCleanup();
        }
        busyRef.current = false;
        setBusyMode('none');
        return;
      }

      finishCleanup();

      if (isEmbedded || printThrew) {
        await downloadInvoiceFile(
          'এই প্রিভিউ উইন্ডোতে সরাসরি Print ব্লক করা থাকে — তাই সাথে সাথে PRINT-READY PDF ডাউনলোড করে দেওয়া হয়েছে! ফাইলটি ওপেন করে প্রিন্ট করুন অথবা লাইভ লিংকে সরাসরি PRINT চাপুন।',
        );
      } else {
        flashHint('প্রিন্ট ডায়ালগ না খুললে পাশের DOWNLOAD PDF বাটনে ক্লিক করে প্রিন্ট করুন।', 'info', 7000);
      }
      busyRef.current = false;
      setBusyMode('none');
    }, 280);
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-6 bg-black/70 overflow-y-auto no-print-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="PRINTABLE INVOICE"
      onClick={onClose}
    >
      <div
        id="bt-printable-invoice"
        className="w-full max-w-2xl bg-[#FFFFFF] border border-[#D1D5DB] rounded-sm shadow-2xl my-auto overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Action Bar (hidden in print) */}
        <div className="px-4 sm:px-5 py-3 bg-[#F8F9FA] border-b border-[#E5E7EB] flex flex-wrap items-center justify-between gap-2 no-print">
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
              className="w-8 h-8 border border-[#D1D5DB] rounded-xs bg-white hover:bg-[#0B1E40] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {hint && (
          <div
            className={`px-5 py-2.5 border-b text-xs font-extrabold leading-relaxed no-print ${
              hint.tone === 'info'
                ? 'bg-[#FFFBEB] border-[#FCD34D] text-[#92400E]'
                : 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
            }`}
          >
            {hint.text}
          </div>
        )}

        {/* Exact Printable / Downloadable Invoice Sheet — Captured Pixel-Identically */}
        <div
          ref={sheetRef}
          id="bt-printable-invoice-sheet"
          className="p-6 sm:p-8 space-y-6 text-[#0F172A] bg-[#FFFFFF]"
        >
          <div className="flex items-start justify-between gap-4 pb-5 border-b-2 border-[#0F172A]">
            <div className="space-y-1.5">
              <BrandLogo
                name={settings.siteName}
                logoUrl={settings.logoUrl}
                tagline={settings.tagline}
                variant="dark"
                size="lg"
              />
              <p className="text-xs font-bold text-[#6B7280]">{settings.tagline}</p>
              <p className="text-xs font-semibold text-[#374151] pt-1">{settings.address}</p>
              <p className="text-xs font-mono font-bold text-[#374151]">
                {settings.phone} · {settings.email}
              </p>
            </div>
            <div className="flex flex-col items-end gap-2 shrink-0">
              <OrderQrMatrix
                value={
                  sanitizePhoneForLink(order.customerPhone)
                    ? `tel:${sanitizePhoneForLink(order.customerPhone)}`
                    : order.id
                }
              />
              <div className="text-right">
                <div className="text-[11px] font-bold text-[#6B7280]">INVOICE NO</div>
                <div className="font-mono text-sm font-extrabold text-[#0F172A]">{order.id}</div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 text-xs">
            <div className="space-y-1">
              <div className="font-extrabold text-[#F26522] border-b border-[#E5E7EB] pb-1 mb-1.5">
                CUSTOMER DETAILS
              </div>
              <div className="font-extrabold text-sm text-[#0F172A]">{order.customerName}</div>
              <div className="font-mono font-bold text-[#0F172A]">{order.customerPhone}</div>
              <div className="leading-relaxed font-semibold text-[#374151]">
                {order.address}, {order.city}
              </div>
              {order.note && (
                <div className="text-[#6B7280] font-semibold pt-1">NOTE: {order.note}</div>
              )}
            </div>
            <div className="space-y-1 sm:text-right">
              <div className="font-extrabold text-[#F26522] border-b border-[#E5E7EB] pb-1 mb-1.5">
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
              {order.paymentSenderNumber && (
                <div className="font-mono font-bold">
                  {order.paymentMethod === 'nagad' ? 'NAGAD NO' : 'BKASH NO'}: {order.paymentSenderNumber}
                </div>
              )}
              {order.transactionId && (
                <div className="font-mono font-bold">TRXID: {order.transactionId}</div>
              )}
            </div>
          </div>

          {/* Itemized Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse border border-[#111827]">
              <thead className="bg-[#F3F4F6]">
                <tr>
                  <th className="border border-[#111827] px-3 py-2 text-left font-extrabold">
                    PRODUCT &amp; SKU
                  </th>
                  <th className="border border-[#111827] px-3 py-2 text-center w-20 font-extrabold">
                    QTY
                  </th>
                  <th className="border border-[#111827] px-3 py-2 text-right w-24 font-extrabold">
                    PRICE
                  </th>
                  <th className="border border-[#111827] px-3 py-2 text-right w-28 font-extrabold">
                    TOTAL
                  </th>
                </tr>
              </thead>
              <tbody>
                {order.items.map((item, idx) => (
                  <tr key={`${item.sku}-${idx}`}>
                    <td className="border border-[#111827] px-3 py-2.5">
                      <div className="font-bold text-[#0F172A]">{item.name}</div>
                      <div className="text-[11px] text-[#6B7280] font-mono">
                        {item.sku}
                        {item.variant ? ` · ${item.variant}` : ''}
                      </div>
                    </td>
                    <td className="border border-[#111827] px-3 py-2.5 text-center font-mono font-bold tabular-nums">
                      {item.quantity}
                    </td>
                    <td className="border border-[#111827] px-3 py-2.5 text-right tabular-nums">
                      {formatBDT(item.price)}
                    </td>
                    <td className="border border-[#111827] px-3 py-2.5 text-right font-extrabold tabular-nums">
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
                <span className="text-[#4B5563] font-bold">SUBTOTAL</span>
                <span className="font-bold tabular-nums">{formatBDT(order.subtotal)}</span>
              </div>
              {order.discountAmount > 0 && (
                <div className="flex justify-between text-[#047857]">
                  <span className="font-bold">
                    DISCOUNT SAVED {order.couponCode ? `(${order.couponCode})` : ''}
                  </span>
                  <span className="font-bold tabular-nums">
                    −{formatBDT(order.discountAmount)}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-[#4B5563] font-bold">DELIVERY</span>
                <span className="font-bold tabular-nums">
                  {order.deliveryCharge === 0 ? 'FREE' : formatBDT(order.deliveryCharge)}
                </span>
              </div>
              <div className="flex justify-between text-base font-extrabold pt-2 border-t-2 border-[#111827]">
                <span>GRAND TOTAL</span>
                <span className="text-[#F26522] tabular-nums">{formatBDT(order.total)}</span>
              </div>
            </div>
          </div>

          <div className="pt-6 border-t border-[#E5E7EB] flex items-center justify-between text-[11px] font-bold text-[#6B7280]">
            <span>THANK YOU FOR SHOPPING WITH {settings.siteName}.</span>
            <span>OWNER: {settings.ownerName}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

