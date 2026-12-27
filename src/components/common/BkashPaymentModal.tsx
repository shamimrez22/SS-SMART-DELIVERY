import { useState, type FormEvent } from 'react';
import { Check, CheckCircle2, Copy, Send, X } from 'lucide-react';
import { DEFAULT_SITE_SETTINGS } from '../../defaults/mockData';
import type { SiteSettings } from '../../types';
import { submitPaymentMessage } from '../../utils/paymentMessagesManager';

interface BkashPaymentModalProps {
  open: boolean;
  method?: 'bkash' | 'nagad';
  settings: SiteSettings;
  onClose: () => void;
  onSubmitted?: (method: 'bkash' | 'nagad') => void;
}

export function BkashPaymentModal({
  open,
  method = 'bkash',
  settings,
  onClose,
  onSubmitted,
}: BkashPaymentModalProps) {
  const [senderNumber, setSenderNumber] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [amount, setAmount] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [orderId, setOrderId] = useState('');
  const [note, setNote] = useState('');
  const [copiedNumber, setCopiedNumber] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [submittedRef, setSubmittedRef] = useState<{
    senderNumber: string;
    transactionId: string;
    cloudSynced: boolean;
  } | null>(null);

  if (!open) return null;

  const isNagad = method === 'nagad';
  const brandEn = isNagad ? 'Nagad' : 'bKash';
  const brandBn = isNagad ? 'নগদ' : 'বিকাশ';

  const merchantNumber = isNagad
    ? (settings.nagadNumber || '').trim() ||
      (settings.phone || '').trim() ||
      DEFAULT_SITE_SETTINGS.nagadNumber ||
      ''
    : (settings.bkashNumber || '').trim() ||
      (settings.phone || '').trim() ||
      DEFAULT_SITE_SETTINGS.bkashNumber ||
      '';

  const theme = isNagad
    ? {
        border: 'border-[#EA580C]',
        headerBg: 'bg-[#EA580C]',
        headerSub: 'text-orange-100',
        trxText: 'text-[#C2410C]',
        copyBox: 'bg-orange-50 border-[#EA580C]/40',
        copyLabel: 'text-[#9A3412]',
        copyBtn: 'hover:bg-orange-100 border-[#EA580C] text-[#C2410C]',
        inputFocus: 'focus:border-[#EA580C]',
        submitBtn: 'bg-[#EA580C] hover:bg-[#C2410C]',
        trxPlaceholder: 'যেমন: 72AB91XK',
      }
    : {
        border: 'border-[#E2136E]',
        headerBg: 'bg-[#E2136E]',
        headerSub: 'text-pink-100',
        trxText: 'text-[#E2136E]',
        copyBox: 'bg-pink-50 border-[#E2136E]/35',
        copyLabel: 'text-[#9D174D]',
        copyBtn: 'hover:bg-pink-100 border-[#E2136E] text-[#E2136E]',
        inputFocus: 'focus:border-[#E2136E]',
        submitBtn: 'bg-[#E2136E] hover:bg-[#C11564]',
        trxPlaceholder: 'যেমন: BI74K92X8P',
      };

  const handleCopyNumber = async () => {
    if (!merchantNumber) return;
    try {
      await navigator.clipboard.writeText(merchantNumber);
      setCopiedNumber(true);
      setTimeout(() => setCopiedNumber(false), 1600);
    } catch {
      setCopiedNumber(false);
    }
  };

  const handleResetAndClose = () => {
    setErrorMsg('');
    setSubmittedRef(null);
    setSenderNumber('');
    setTransactionId('');
    setAmount('');
    setCustomerName('');
    setOrderId('');
    setNote('');
    onClose();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const cleanSender = senderNumber.trim();
    const cleanTrx = transactionId.trim().toUpperCase();

    if (cleanSender.length < 10) {
      setErrorMsg(`সঠিক ${brandBn} নম্বর লিখুন (যেমন: 01XXXXXXXXX)।`);
      return;
    }
    if (cleanTrx.length < 4) {
      setErrorMsg('সঠিক ট্রানজেকশন আইডি (TrxID) লিখুন।');
      return;
    }

    const parsedAmount = amount.trim() ? Number(amount.trim()) : undefined;
    if (
      amount.trim() &&
      (typeof parsedAmount !== 'number' || !Number.isFinite(parsedAmount) || parsedAmount <= 0)
    ) {
      setErrorMsg('টাকার পরিমাণ সঠিকভাবে লিখুন।');
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitPaymentMessage({
        method,
        senderNumber: cleanSender,
        transactionId: cleanTrx,
        amount: parsedAmount,
        customerName: customerName.trim() || undefined,
        orderId: orderId.trim() || undefined,
        note: note.trim() || undefined,
      });
      setSubmittedRef({
        senderNumber: res.message.senderNumber,
        transactionId: res.message.transactionId,
        cloudSynced: res.cloudSynced,
      });
      onSubmitted?.(method);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'তথ্য পাঠানো যায়নি। আবার চেষ্টা করুন।'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/60 sm:backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={`${brandEn} Payment Verification`}
      onClick={handleResetAndClose}
    >
      <div
        className={`w-full max-w-md bg-white border-2 ${theme.border} rounded-md shadow-2xl overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Brand Header */}
        <div className={`${theme.headerBg} text-white px-5 py-3.5 flex items-center justify-between gap-3`}>
          <div>
            <h2 className="text-base sm:text-lg font-black tracking-wide leading-tight">
              {brandEn} পেমেন্ট তথ্য দিন
            </h2>
            <p className={`text-[11px] font-semibold ${theme.headerSub} mt-0.5 normal-case`}>
              সেন্ড মানি / পেমেন্ট করার পর নম্বর ও TrxID সাবমিট করুন
            </p>
          </div>
          <button
            type="button"
            onClick={handleResetAndClose}
            aria-label="Close popup"
            className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer shrink-0 transition-colors"
          >
            <X className="w-4 h-4" strokeWidth={2.5} />
          </button>
        </div>

        <div className="p-5">
          {submittedRef ? (
            <div className="text-center py-4 space-y-3">
              <div className="w-14 h-14 rounded-full bg-[#ECFDF5] border-2 border-[#10B981] text-[#059669] flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8" strokeWidth={2.4} />
              </div>
              <h3 className="text-lg font-black text-[#0F172A]">
                ধন্যবাদ! আপনার পেমেন্ট তথ্য পৌঁছে গেছে
              </h3>
              <div className="bg-[#F8FAFC] border border-gray-200 rounded-sm p-3 text-left text-xs space-y-1.5">
                <div className="flex justify-between gap-2">
                  <span className="font-bold text-gray-500">{brandEn} নম্বর:</span>
                  <span className="font-mono font-black text-[#0F172A]">
                    {submittedRef.senderNumber}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="font-bold text-gray-500">Transaction ID:</span>
                  <span className={`font-mono font-black ${theme.trxText}`}>
                    {submittedRef.transactionId}
                  </span>
                </div>
              </div>
              <p className="text-xs font-semibold text-gray-600 normal-case leading-relaxed">
                আমাদের টিম দ্রুত যাচাই করে আপনার অর্ডার কনফার্ম করবে।
              </p>
              <button
                type="button"
                onClick={handleResetAndClose}
                className="w-full h-10 bg-[#0F172A] hover:bg-[#1E293B] text-white text-sm font-black rounded-sm cursor-pointer transition-colors"
              >
                ঠিক আছে, বন্ধ করুন
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3.5">
              {/* Store Number Copy Box */}
              {merchantNumber && (
                <div className={`${theme.copyBox} border rounded-sm px-3.5 py-2.5 flex items-center justify-between gap-2`}>
                  <div className="min-w-0">
                    <div className={`text-[11px] font-bold ${theme.copyLabel} normal-case`}>
                      আমাদের {brandBn} নম্বর (Send Money / Payment):
                    </div>
                    <div className="text-base font-mono font-black text-[#0F172A] tracking-wide">
                      {merchantNumber}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyNumber()}
                    className={`shrink-0 h-8 px-2.5 bg-white border rounded-xs text-xs font-black inline-flex items-center gap-1 cursor-pointer transition-colors ${theme.copyBtn}`}
                  >
                    {copiedNumber ? (
                      <>
                        <Check className="w-3.5 h-3.5" strokeWidth={3} />
                        <span>কপি হয়েছে</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" strokeWidth={2.3} />
                        <span>কপি</span>
                      </>
                    )}
                  </button>
                </div>
              )}

              {errorMsg && (
                <div className="bg-red-50 border border-red-200 rounded-xs px-3 py-2 text-xs font-bold text-red-700 normal-case">
                  {errorMsg}
                </div>
              )}

              <div>
                <label className="block text-xs font-black text-[#0F172A] mb-1 normal-case">
                  যে {brandBn} নম্বর থেকে টাকা পাঠিয়েছেন *
                </label>
                <input
                  type="tel"
                  required
                  maxLength={40}
                  autoFocus
                  value={senderNumber}
                  onChange={(e) => setSenderNumber(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  className={`w-full h-10 px-3 border-2 border-gray-300 ${theme.inputFocus} rounded-xs text-sm font-mono font-bold text-[#0F172A] focus:outline-none`}
                />
              </div>

              <div>
                <label className="block text-xs font-black text-[#0F172A] mb-1 normal-case">
                  Transaction ID (ট্রানজেকশন আইডি) *
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={transactionId}
                  onChange={(e) => setTransactionId(e.target.value)}
                  placeholder={theme.trxPlaceholder}
                  className={`w-full h-10 px-3 border-2 border-gray-300 ${theme.inputFocus} rounded-xs text-sm font-mono font-bold text-[#0F172A] uppercase focus:outline-none`}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1 normal-case">
                    টাকার পরিমাণ (৳) (ঐচ্ছিক)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100000000}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="যেমন: 850"
                    className={`w-full h-9 px-3 border border-gray-300 ${theme.inputFocus} rounded-xs text-sm font-mono font-bold text-[#0F172A] focus:outline-none`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1 normal-case">
                    অর্ডার আইডি (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={orderId}
                    onChange={(e) => setOrderId(e.target.value)}
                    placeholder="BT-2026-..."
                    className={`w-full h-9 px-3 border border-gray-300 ${theme.inputFocus} rounded-xs text-sm font-mono font-bold text-[#0F172A] focus:outline-none`}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1 normal-case">
                  আপনার নাম (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  maxLength={140}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="আপনার নাম লিখুন"
                  className={`w-full h-9 px-3 border border-gray-300 ${theme.inputFocus} rounded-xs text-sm font-semibold text-[#0F172A] normal-case focus:outline-none`}
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1 normal-case">
                  নোট / মন্তব্য (ঐচ্ছিক)
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="কিছু জানাতে চাইলে লিখুন..."
                  className={`w-full p-2.5 border border-gray-300 ${theme.inputFocus} rounded-xs text-xs font-semibold text-[#0F172A] normal-case focus:outline-none resize-none`}
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className={`w-full h-11 ${theme.submitBtn} disabled:opacity-60 text-white text-sm font-black rounded-sm inline-flex items-center justify-center gap-2 cursor-pointer transition-colors shadow-sm`}
              >
                <Send className="w-4 h-4" strokeWidth={2.4} />
                <span>{submitting ? 'পাঠানো হচ্ছে...' : 'পেমেন্ট তথ্য সাবমিট করুন'}</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
