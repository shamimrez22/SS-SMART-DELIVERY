import { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  MessageSquare,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { PaymentMessage } from '../../types';
import { formatBDT } from '../../utils/formatters';
import {
  removePaymentMessage,
  togglePaymentMessageStatus,
} from '../../utils/paymentMessagesManager';

interface PaymentMessagesViewProps {
  messages: PaymentMessage[];
  authToken?: string;
  firebaseAdminConnected?: boolean;
  onRefresh?: () => Promise<void>;
  onToast?: (msg: string) => void;
}

function formatMessageTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
    const day = String(d.getDate()).padStart(2, '0');
    const hours = d.getHours();
    const ampm = hours >= 12 ? 'PM' : 'AM';
    const h12 = String(hours % 12 || 12).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${day} ${months[d.getMonth()]}, ${d.getFullYear()} · ${h12}:${min} ${ampm}`;
  } catch {
    return iso;
  }
}

export function PaymentMessagesView({
  messages,
  authToken,
  onRefresh,
  onToast,
}: PaymentMessagesViewProps) {
  const [filter, setFilter] = useState<'All' | 'Unread' | 'Verified'>('All');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const counts = useMemo(() => {
    let unread = 0;
    let verified = 0;
    for (const m of messages) {
      if (m.status === 'Verified') verified += 1;
      else unread += 1;
    }
    return { All: messages.length, Unread: unread, Verified: verified };
  }, [messages]);

  const filtered = useMemo(() => {
    if (filter === 'All') return messages;
    return messages.filter((m) => m.status === filter);
  }, [messages, filter]);

  const copyText = async (value: string, key: string, toastLabel: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      onToast?.(toastLabel);
      setTimeout(() => setCopiedKey(null), 1400);
    } catch {
      onToast?.('কপি করা যায়নি।');
    }
  };

  const handleRefresh = async () => {
    if (!onRefresh || refreshing) return;
    setRefreshing(true);
    try {
      await onRefresh();
      onToast?.('পেমেন্ট মেসেজ রিফ্রেশ হয়েছে!');
    } catch {
      onToast?.('এখন সার্ভার ব্যস্ত আছে, একটু পরে আবার চেষ্টা করুন।');
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="space-y-1.5">
      {/* Filter Bar */}
      <div className="bg-white border border-[#CBD5E1] rounded-xs p-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          {(['All', 'Unread', 'Verified'] as const).map((tab) => {
            const active = filter === tab;
            const label =
              tab === 'All'
                ? `ALL MESSAGES (${counts.All})`
                : tab === 'Unread'
                  ? `NEW / UNREAD (${counts.Unread})`
                  : `VERIFIED (${counts.Verified})`;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-3 py-1.5 text-xs font-black rounded-xs border cursor-pointer transition-colors ${
                  tab === 'Unread' && counts.Unread > 0
                    ? active
                      ? 'bg-[#E2136E] text-white border-[#9D174D]'
                      : 'bg-pink-50 text-[#BE123C] border-[#E2136E]'
                    : active
                      ? 'bg-[#0B3D2E] text-white border-[#0B3D2E]'
                      : 'bg-white text-[#0F172A] border-[#CBD5E1] hover:border-[#007562]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {onRefresh && (
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={refreshing}
            className="h-8 px-3 border border-[#007562] bg-white hover:bg-[#007562] hover:text-white text-[#007562] rounded-xs text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>REFRESH</span>
          </button>
        )}
      </div>

      {/* Messages List */}
      {filtered.length === 0 ? (
        <div className="bg-white border border-[#CBD5E1] rounded-xs py-14 text-center space-y-2">
          <MessageSquare className="w-10 h-10 text-gray-300 mx-auto" />
          <p className="text-sm font-black text-[#334155]">
            এখনো কোনো bKash / Nagad পেমেন্ট মেসেজ নেই
          </p>
          <p className="text-xs font-semibold text-gray-500 normal-case">
            কাস্টমার অর্ডার পেজ অথবা ফুটারের bKash / Nagad বাটনে ক্লিক করে নম্বর ও TrxID দিলে এখানে সাথে সাথে দেখা যাবে।
          </p>
        </div>
      ) : (
        <div className="bg-white border border-[#CBD5E1] rounded-xs overflow-x-auto">
          <table className="w-full min-w-[820px] text-left border-collapse">
            <thead>
              <tr className="border-b-2 border-[#64748B] bg-[#F1F5F9] text-xs font-black text-[#000000]">
                <th className="py-3 px-3">METHOD / STATUS</th>
                <th className="py-3 px-3">SENDER bKash / Nagad NO</th>
                <th className="py-3 px-3">TRANSACTION ID (TrxID)</th>
                <th className="py-3 px-3">AMOUNT / DETAILS</th>
                <th className="py-3 px-3">TIME</th>
                <th className="py-3 px-3 text-right">ACTIONS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#CBD5E1]">
              {filtered.map((msg) => {
                const isUnread = msg.status !== 'Verified';
                const isNagad = msg.method === 'nagad';
                return (
                  <tr
                    key={msg.id}
                    className={`align-middle transition-colors ${
                      isUnread
                        ? isNagad
                          ? 'bg-orange-50/75 hover:bg-orange-50'
                          : 'bg-pink-50/70 hover:bg-pink-50'
                        : 'bg-white hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-3 px-3">
                      <div className="flex flex-col items-start gap-1">
                        <span
                          className={`inline-block px-2.5 py-0.5 rounded-xs text-white text-[11px] font-black uppercase ${
                            isNagad ? 'bg-[#EA580C]' : 'bg-[#E2136E]'
                          }`}
                        >
                          {msg.method}
                        </span>
                        {isUnread ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-[#FEF3C7] border border-[#F59E0B] text-[#92400E] text-[10.5px] font-black">
                            <Clock className="w-3 h-3" />
                            NEW
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-[#D1FAE5] border border-[#10B981] text-[#065F46] text-[10.5px] font-black">
                            <CheckCircle2 className="w-3 h-3" />
                            VERIFIED
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="py-3 px-3">
                      <button
                        type="button"
                        onClick={() =>
                          void copyText(
                            msg.senderNumber,
                            `num-${msg.id}`,
                            `নম্বর কপি হয়েছে: ${msg.senderNumber}`
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white hover:bg-slate-100 border border-[#64748B] rounded-xs font-mono text-sm font-black text-[#000000] cursor-pointer"
                      >
                        <span>{msg.senderNumber}</span>
                        {copiedKey === `num-${msg.id}` ? (
                          <Check className="w-3.5 h-3.5 text-[#059669]" strokeWidth={3} />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-[#334155]" />
                        )}
                      </button>
                    </td>

                    <td className="py-3 px-3">
                      <button
                        type="button"
                        onClick={() =>
                          void copyText(
                            msg.transactionId,
                            `trx-${msg.id}`,
                            `TrxID কপি হয়েছে: ${msg.transactionId}`
                          )
                        }
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 border-2 rounded-xs font-mono text-sm font-black cursor-pointer ${
                          isNagad
                            ? 'bg-[#FFF7ED] hover:bg-orange-100 border-[#EA580C] text-[#9A3412]'
                            : 'bg-[#FDF2F8] hover:bg-pink-100 border-[#E2136E] text-[#9D174D]'
                        }`}
                      >
                        <span>{msg.transactionId}</span>
                        {copiedKey === `trx-${msg.id}` ? (
                          <Check className="w-3.5 h-3.5 text-[#059669]" strokeWidth={3} />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </td>

                    <td className="py-3 px-3 space-y-1">
                      {typeof msg.amount === 'number' && (
                        <div className="text-sm font-black text-[#065F46]">
                          {formatBDT(msg.amount)}
                        </div>
                      )}
                      {msg.customerName && (
                        <div className="text-xs font-bold text-[#0F172A] normal-case">
                          নাম: {msg.customerName}
                        </div>
                      )}
                      {msg.orderId && (
                        <div className="text-xs font-mono font-bold text-[#1E40AF]">
                          ORDER: {msg.orderId}
                        </div>
                      )}
                      {msg.note && (
                        <div className="text-xs font-semibold text-[#334155] normal-case max-w-[260px]">
                          {msg.note}
                        </div>
                      )}
                      {!msg.amount && !msg.customerName && !msg.orderId && !msg.note && (
                        <span className="text-xs font-semibold text-gray-400">—</span>
                      )}
                    </td>

                    <td className="py-3 px-3 text-xs font-extrabold text-[#334155] whitespace-nowrap">
                      {formatMessageTime(msg.createdAt)}
                    </td>

                    <td className="py-3 px-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const next = isUnread ? 'Verified' : 'Unread';
                            void togglePaymentMessageStatus(msg.id, next, authToken);
                            onToast?.(
                              next === 'Verified'
                                ? 'পেমেন্ট ভেরিফায়েড হিসেবে মার্ক হয়েছে!'
                                : 'আনরিড হিসেবে মার্ক হয়েছে।'
                            );
                          }}
                          className={`px-2.5 py-1.5 rounded-xs text-xs font-black border cursor-pointer transition-colors ${
                            isUnread
                              ? 'bg-[#059669] hover:bg-[#047857] text-white border-[#047857]'
                              : 'bg-white hover:bg-slate-100 text-[#0F172A] border-[#64748B]'
                          }`}
                        >
                          {isUnread ? 'MARK VERIFIED' : 'MARK UNREAD'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void removePaymentMessage(msg.id, authToken);
                            onToast?.('পেমেন্ট মেসেজ ডিলিট হয়েছে।');
                          }}
                          title="DELETE MESSAGE"
                          className="w-8 h-8 rounded-xs border-2 border-[#EF4444] bg-[#FEF2F2] hover:bg-[#DC2626] text-[#B91C1C] hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
