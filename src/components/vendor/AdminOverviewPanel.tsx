import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Package,
  ShoppingBag,
  TrendingUp,
} from 'lucide-react';
import type { Order, Product } from '../../types';
import { formatBDT } from '../../utils/formatters';
import { WpMetaBox } from './WpMetaBox';

interface AdminOverviewPanelProps {
  orders: Order[];
  products: Product[];
  onGoToSection: (section: string) => void;
}

export function AdminOverviewPanel({
  orders,
  products,
  onGoToSection,
}: AdminOverviewPanelProps) {
  const activeOrders = orders.filter((o) => o.status !== 'Canceled');
  const totalRevenue = activeOrders.reduce((s, o) => s + o.total, 0);
  const deliveredRevenue = orders
    .filter((o) => o.status === 'Delivered')
    .reduce((s, o) => s + o.total, 0);
  const pendingCount = orders.filter((o) => o.status === 'Pending').length;
  const processingCount = orders.filter((o) => o.status === 'Processing').length;
  const deliveredCount = orders.filter((o) => o.status === 'Delivered').length;
  const canceledCount = orders.filter((o) => o.status === 'Canceled').length;

  const lowStock = products.filter((p) => p.stock <= 8);

  const paymentBreakdown = ['cod', 'bkash', 'nagad', 'card'].map((pm) => {
    const subset = activeOrders.filter((o) => o.paymentMethod === pm);
    return {
      method: pm.toUpperCase(),
      count: subset.length,
      total: subset.reduce((s, o) => s + o.total, 0),
    };
  });

  const productHits = new Map<string, { name: string; sku: string; qty: number; rev: number }>();
  activeOrders.forEach((o) => {
    o.items.forEach((item) => {
      const existing = productHits.get(item.sku) || {
        name: item.name,
        sku: item.sku,
        qty: 0,
        rev: 0,
      };
      existing.qty += item.quantity;
      existing.rev += item.price * item.quantity;
      productHits.set(item.sku, existing);
    });
  });
  const topProducts = Array.from(productHits.values())
    .sort((a, b) => b.rev - a.rev)
    .slice(0, 5);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-6 space-y-5">
          <WpMetaBox title="AT A GLANCE">
            <div className="grid grid-cols-2 gap-3.5">
              <div className="p-4 bg-[#F8FAFC] border-2 border-[#CBD5E1] rounded-xs flex items-center justify-between gap-2">
                <div>
                  <div className="text-[13px] font-extrabold text-[#334155]">GROSS REVENUE</div>
                  <div className="text-2xl font-black text-[#0F172A] tabular-nums mt-1">
                    {formatBDT(totalRevenue)}
                  </div>
                </div>
                <TrendingUp className="w-7 h-7 text-[#007562] shrink-0" strokeWidth={2.3} />
              </div>
              <button
                type="button"
                onClick={() => onGoToSection('orders')}
                className={`p-4 text-left rounded-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  pendingCount > 0
                    ? 'bg-[#FEF3C7] border-2 border-[#F59E0B] new-order-glow'
                    : 'bg-[#FFFBEB] border-2 border-[#FCD34D] hover:border-[#F59E0B]'
                }`}
              >
                <div>
                  <div className="text-[13px] font-extrabold text-[#92400E] inline-flex items-center gap-1.5">
                    {pendingCount > 0 && (
                      <span className="w-2 h-2 rounded-full bg-[#DC2626] animate-ping shrink-0" />
                    )}
                    <span>PENDING ORDERS</span>
                  </div>
                  <div className="text-2xl font-black text-[#B45309] tabular-nums mt-1">
                    {pendingCount}
                    {pendingCount > 0 && (
                      <span className="ml-2 px-1.5 py-0.5 bg-[#DC2626] text-white text-[10px] font-black rounded-xs align-middle">
                        NEW
                      </span>
                    )}
                  </div>
                </div>
                <Clock className="w-7 h-7 text-[#D97706] shrink-0" strokeWidth={2.3} />
              </button>
              <div className="p-4 bg-[#ECFDF5] border-2 border-[#6EE7B7] rounded-xs flex items-center justify-between gap-2">
                <div>
                  <div className="text-[13px] font-extrabold text-[#065F46]">DELIVERED</div>
                  <div className="text-2xl font-black text-[#047857] tabular-nums mt-1">
                    {deliveredCount}
                  </div>
                </div>
                <CheckCircle2 className="w-7 h-7 text-[#059669] shrink-0" strokeWidth={2.3} />
              </div>
              <div className="p-4 bg-[#FFF7ED] border-2 border-[#FDBA74] rounded-xs flex items-center justify-between gap-2">
                <div>
                  <div className="text-[13px] font-extrabold text-[#9A3412]">TOTAL PRODUCTS</div>
                  <div className="text-2xl font-black text-[#0F172A] tabular-nums mt-1">
                    {products.length}
                  </div>
                </div>
                <Package className="w-7 h-7 text-[#F26522] shrink-0" strokeWidth={2.3} />
              </div>
            </div>
            <div className="mt-4 pt-3.5 border-t-2 border-[#E2E8F0] flex flex-wrap justify-between gap-2 text-[13px] font-bold text-[#334155]">
              <span>PROCESSING: {processingCount} · CANCELED: {canceledCount}</span>
              <span className="text-[#007562] font-black">
                COLLECTED: {formatBDT(deliveredRevenue)}
              </span>
            </div>
          </WpMetaBox>

          <WpMetaBox
            title="PAYMENT METHOD MIX"
            headerRight={
              <button
                type="button"
                onClick={() => onGoToSection('orders')}
                className="text-[13px] font-extrabold text-[#007562] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <span>ORDERS</span>
                <ArrowRight className="w-4 h-4" strokeWidth={2.5} />
              </button>
            }
          >
            <div className="space-y-3.5">
              {paymentBreakdown.map((row) => {
                const pct = totalRevenue > 0 ? Math.round((row.total / totalRevenue) * 100) : 0;
                return (
                  <div key={row.method} className="space-y-1.5">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-extrabold text-[#0F172A]">
                        {row.method} <span className="font-bold text-[#475569]">({row.count})</span>
                      </span>
                      <span className="font-black tabular-nums text-[#0F172A]">
                        {formatBDT(row.total)} · {pct}%
                      </span>
                    </div>
                    <div className="h-3 bg-[#E2E8F0] border border-[#94A3B8] overflow-hidden rounded-xs">
                      <div
                        className="h-full bg-[#007562]"
                        style={{ width: `${Math.min(100, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </WpMetaBox>
        </div>

        <div className="lg:col-span-6 space-y-5">
          <WpMetaBox
            title="TOP ORDERED PRODUCTS"
            headerRight={<ShoppingBag className="w-5 h-5 text-[#0F172A]" strokeWidth={2.3} />}
          >
            {topProducts.length === 0 ? (
              <p className="text-sm font-bold text-[#475569]">NO SALES RECORDED YET.</p>
            ) : (
              <ul className="divide-y-2 divide-[#E2E8F0]">
                {topProducts.map((p) => (
                  <li key={p.sku} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[14px] font-extrabold text-[#0F172A] truncate">{p.name}</div>
                      <div className="text-[13px] font-mono font-bold text-[#475569]">
                        {p.sku} · QTY {p.qty}
                      </div>
                    </div>
                    <span className="text-[15px] font-black text-[#EA580C] tabular-nums shrink-0">
                      {formatBDT(p.rev)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </WpMetaBox>

          <WpMetaBox
            title="LOW STOCK ALERTS"
            headerRight={<AlertTriangle className="w-5 h-5 text-[#D97706]" strokeWidth={2.3} />}
          >
            {lowStock.length === 0 ? (
              <p className="text-sm text-emerald-700 font-extrabold">ALL PRODUCTS ARE WELL STOCKED.</p>
            ) : (
              <ul className="space-y-2.5 mb-4">
                {lowStock.slice(0, 6).map((p) => (
                  <li
                    key={p.id}
                    className="px-3.5 py-2.5 bg-[#FFFBEB] border-2 border-[#F59E0B] rounded-xs flex items-center justify-between gap-2 text-sm"
                  >
                    <span className="font-extrabold text-[#0F172A] truncate">{p.name}</span>
                    <span className="font-black text-[#B45309] tabular-nums shrink-0">
                      {p.stock} LEFT
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <button
              type="button"
              onClick={() => onGoToSection('products')}
              className="w-full py-2.5 border-2 border-[#0284C7] bg-[#F0F9FF] hover:bg-[#0284C7] hover:text-white text-sm font-extrabold text-[#0369A1] transition-colors cursor-pointer rounded-xs"
            >
              RESTOCK INVENTORY
            </button>
          </WpMetaBox>

          <WpMetaBox title="QUICK SHORTCUTS">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {[
                { label: 'ADD PRODUCT', target: 'products' },
                { label: 'MANAGE ORDERS', target: 'orders' },
                { label: 'MEGA CATEGORIES', target: 'categories' },
                { label: 'CREATE COUPON', target: 'monetize' },
                { label: 'LANDING FUNNEL', target: 'landing' },
                { label: 'STORE SETTINGS', target: 'verify' },
              ].map((btn) => (
                <button
                  key={btn.target}
                  type="button"
                  onClick={() => onGoToSection(btn.target)}
                  className="py-2.5 px-3 bg-[#F8FAFC] border-2 border-[#CBD5E1] hover:border-[#007562] hover:bg-[#ECFDF5] hover:text-[#007562] text-[13px] font-extrabold text-[#0F172A] transition-colors cursor-pointer rounded-xs"
                >
                  {btn.label}
                </button>
              ))}
            </div>
          </WpMetaBox>
        </div>
      </div>
    </div>
  );
}
