import { useState, type FormEvent } from 'react';
import { CheckCircle2, Clock, FileText, PackageCheck, Search, XCircle } from 'lucide-react';
import type { Order } from '../../types';
import { formatBDT, formatDateBn } from '../../utils/formatters';
import { readJsonSafe } from '../../utils/http';

interface TrackingPageProps {
  orders: Order[];
  onOpenInvoice: (order: Order) => void;
}

const STEPS: { key: Order['status']; label: string }[] = [
  { key: 'Pending', label: 'ORDER RECEIVED' },
  { key: 'Processing', label: 'PREPARING' },
  { key: 'Delivered', label: 'DELIVERED' },
];

export function TrackingPage({ orders, onOpenInvoice }: TrackingPageProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Order[] | null>(null);
  const [loading, setLoading] = useState(false);

  const handleTrack = async (e: FormEvent) => {
    e.preventDefault();
    const raw = query.trim();
    const q = raw.toLowerCase();
    if (!q) return;
    setLoading(true);
    const cleanPhone = q.replace(/\D/g, '');
    const localMatched = orders.filter((o) => {
      if (o.id.toLowerCase() === q) return true;
      if (cleanPhone.length >= 10) {
        return o.customerPhone.replace(/\D/g, '').endsWith(cleanPhone.slice(-10));
      }
      return false;
    });

    const map = new Map<string, Order>();
    for (const o of localMatched) map.set(o.id, o);

    try {
      const res = await fetch('/api/orders/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: raw }),
      });
      const parsed = await readJsonSafe<{ orders?: Order[] }>(res);
      if (parsed.ok && Array.isArray(parsed.data?.orders)) {
        for (const o of parsed.data.orders) map.set(o.id, o);
      }
    } catch {
      // Offline fallback uses local matches
    } finally {
      setLoading(false);
    }

    setResults(Array.from(map.values()));
  };

  return (
    <div className="max-w-4xl mx-auto px-3 sm:px-5 lg:px-6 py-4 sm:py-6">
      <div className="text-center max-w-2xl mx-auto mb-8 space-y-2.5">
        <p className="text-xs font-extrabold text-[#F26522] tracking-wider">ORDER LOOKUP</p>
        <h1 className="text-3xl sm:text-4xl font-extrabold text-[#0B1E40]">TRACK YOUR ORDER</h1>
        <p className="text-sm text-gray-600">
          ENTER YOUR ORDER ID (E.G. <span className="font-mono font-bold text-[#0B1E40]">BT-2026-1042</span>) OR PHONE NUMBER TO CHECK LIVE STATUS.
        </p>
      </div>

      <form
        onSubmit={handleTrack}
        className="bg-white border border-gray-200 rounded-sm p-4 sm:p-5 shadow-xs flex flex-col sm:flex-row gap-3 mb-8"
      >
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            required
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ORDER ID OR PHONE NUMBER (E.G. 01712-345678)"
            className="w-full h-11 pl-10 pr-4 bg-gray-50 border-2 border-[#F26522] rounded-xs text-sm font-mono focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="h-11 px-6 bg-[#F26522] text-white rounded-xs font-extrabold text-sm hover:bg-[#D95316] disabled:opacity-60 transition-colors shrink-0 cursor-pointer"
        >
          {loading ? 'CHECKING...' : 'CHECK STATUS'}
        </button>
      </form>

      {results !== null && (
        <div className="space-y-5">
          {results.length === 0 ? (
            <div className="bg-white border border-gray-200 rounded-sm p-10 text-center space-y-2">
              <p className="text-lg font-extrabold text-[#0B1E40]">NO ORDERS FOUND</p>
              <p className="text-sm text-gray-500">
                PLEASE DOUBLE-CHECK YOUR ORDER ID OR MOBILE NUMBER.
              </p>
            </div>
          ) : (
            results.map((order) => {
              const activeIdx =
                order.status === 'Pending' ? 0 : order.status === 'Processing' ? 1 : 2;
              return (
                <div key={order.id} className="bg-white border border-gray-200 rounded-sm p-5 sm:p-7 space-y-5 shadow-xs">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-gray-100">
                    <div>
                      <div className="font-mono text-lg font-extrabold text-[#F26522]">{order.id}</div>
                      <div className="text-xs font-semibold text-gray-500 mt-0.5">
                        {order.customerName} · {formatDateBn(order.createdAt)} · {order.city}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenInvoice(order)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-gray-300 rounded-xs bg-gray-50 text-xs font-bold text-[#0B1E40] hover:bg-[#0B1E40] hover:text-white transition-colors self-start cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>VIEW INVOICE</span>
                    </button>
                  </div>

                  {order.status === 'Canceled' ? (
                    <div className="flex items-center gap-3 bg-red-50 border border-red-300 rounded-xs p-4 text-xs font-bold text-red-700">
                      <XCircle className="w-5 h-5 shrink-0" />
                      <span>THIS ORDER HAS BEEN CANCELED.</span>
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 gap-3">
                      {STEPS.map((step, idx) => {
                        const done = idx <= activeIdx;
                        const Icon = idx === 0 ? Clock : idx === 1 ? PackageCheck : CheckCircle2;
                        return (
                          <div
                            key={step.key}
                            className={`p-3 rounded-xs border text-center ${
                              done
                                ? 'border-[#007562] bg-[#007562] text-white'
                                : 'border-gray-200 bg-gray-50 text-gray-500'
                            }`}
                          >
                            <Icon className="w-5 h-5 mx-auto mb-1" />
                            <div className="text-xs font-extrabold">{step.label}</div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-gray-100 text-sm">
                    <span className="text-gray-600 font-semibold">
                      ITEMS:{' '}
                      <strong className="text-[#0B1E40]">
                        {order.items.reduce((s, i) => s + i.quantity, 0)} PCS
                      </strong>
                    </span>
                    <span className="font-extrabold text-[#F26522] tabular-nums">
                      TOTAL: {formatBDT(order.total)}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
