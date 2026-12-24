import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  Download,
  Edit3,
  FileText,
  PencilLine,
  Phone,
  Plus,
  QrCode,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import type {
  DeliveryArea,
  Order,
  OrderStatus,
  PaymentMethod,
  Product,
  SiteSettings,
} from '../../types';
import {
  deleteOrderFromFirestore,
  updateOrderInFirestore,
} from '../../utils/firebase';
import {
  formatBDT,
  getDiscountedPrice,
  sanitizePhoneForLink,
  sanitizePhoneForWhatsApp,
} from '../../utils/formatters';
import {
  addOrderFromCheckout,
  bulkOrdersOnServer,
  deleteOrder,
  exportOrdersToCSV,
  saveOrders,
  syncAdminOrdersFromServer,
  updateOrder,
  updateOrderStatus,
} from '../../utils/ordersManager';
import { subscribeRealtimeEvent } from '../../utils/realtimeSync';
import { normalizePhoneDigits } from '../../utils/scaledStore';
import { PaginationBar } from '../common/PaginationBar';
import { SafeImage } from '../common/SafeImage';

interface OrdersManagementViewProps {
  authToken?: string;
  firebaseAdminConnected?: boolean;
  ordersLoading?: boolean;
  orders: Order[];
  products: Product[];
  settings: SiteSettings;
  onOpenInvoice: (order: Order) => void;
  onToast?: (message: string) => void;
}

const ORDERS_PAGE_SIZE = 25;

// Official authentic WhatsApp brand logo SVG (solid white emblem on #25D366 button)
function WhatsAppLogo({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38c1.45.79 3.08 1.21 4.79 1.21 5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.816 9.816 0 0012.04 2zm5.82 14.07c-.24.68-1.42 1.3-1.95 1.38-.5.08-1.13.11-1.82-.11-.42-.13-.96-.31-1.65-.61-2.9-1.25-4.79-4.18-4.94-4.38-.14-.19-1.18-1.57-1.18-3 0-1.43.75-2.13 1.02-2.42.27-.29.59-.36.79-.36.2 0 .39 0 .56.01.18.01.42-.07.66.5.24.58.82 2 .89 2.14.07.15.12.32.02.51-.1.19-.15.32-.29.49-.15.17-.31.38-.44.51-.15.15-.3.31-.13.6.17.29.76 1.25 1.63 2.02 1.12 1 2.06 1.31 2.35 1.45.29.15.46.12.63-.07.17-.19.73-.85.92-1.14.19-.29.39-.24.66-.15.27.1 1.71.81 2 .95.29.15.49.22.56.34.07.12.07.7-.17 1.38z" />
    </svg>
  );
}

const STATUS_TABS: { key: 'All' | OrderStatus; label: string }[] = [
  { key: 'All', label: 'ALL ORDERS' },
  { key: 'Pending', label: 'PENDING' },
  { key: 'Processing', label: 'PROCESSING' },
  { key: 'Delivered', label: 'DELIVERED' },
  { key: 'Canceled', label: 'CANCELED' },
];

const STATUS_SELECT_STYLE: Record<OrderStatus, string> = {
  Pending: 'bg-[#FEF3C7] text-[#92400E] border-[#F59E0B]',
  Processing: 'bg-[#DBEAFE] text-[#1E40AF] border-[#3B82F6]',
  Delivered: 'bg-[#D1FAE5] text-[#065F46] border-[#10B981]',
  Canceled: 'bg-[#FEE2E2] text-[#991B1B] border-[#EF4444]',
};

function formatOrderTimestamp(iso: string): string {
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

export function OrdersManagementView({
  authToken,
  firebaseAdminConnected = false,
  ordersLoading = false,
  orders,
  products,
  settings,
  onOpenInvoice,
  onToast,
}: OrdersManagementViewProps) {
  const [statusFilter, setStatusFilter] = useState<'All' | OrderStatus>('All');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [deletingOrder, setDeletingOrder] = useState<Order | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [hoveredQr, setHoveredQr] = useState<{
    order: Order;
    left: number;
    top: number;
  } | null>(null);

  const openQrPreview = (order: Order, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    const cardW = 220;
    const cardH = 268;
    const rawLeft = rect.left + rect.width / 2 - cardW / 2;
    const left = Math.max(12, Math.min(window.innerWidth - cardW - 12, rawLeft));
    const showAbove = rect.bottom + cardH + 12 > window.innerHeight && rect.top > cardH + 12;
    const top = showAbove ? rect.top - cardH - 10 : Math.min(window.innerHeight - cardH - 12, rect.bottom + 10);
    setHoveredQr({ order, left, top });
  };

  const handleManualSync = async () => {
    if (syncing) return;
    if (firebaseAdminConnected) {
      setSyncing(true);
      onToast?.('Firebase Live Cloud চালু আছে — সব ডিভাইসে অর্ডার সাথে সাথে আপডেট হচ্ছে।');
      window.setTimeout(() => setSyncing(false), 400);
      return;
    }
    if (!authToken) {
      onToast?.('সব ডিভাইসে অর্ডার সিঙ্ক করতে Admin Gmail (Firebase) দিয়ে কানেক্ট করুন।');
      return;
    }
    setSyncing(true);
    try {
      await syncAdminOrdersFromServer(authToken, true);
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    if (!authToken || firebaseAdminConnected) return;
    let active = true;
    const poll = async () => {
      if (!active) return;
      await syncAdminOrdersFromServer(authToken);
    };
    void poll();
    const unsubPing = subscribeRealtimeEvent('ordersPing', () => {
      void poll();
    });
    const handleFocus = () => {
      void poll();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void poll();
      }
    };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);
    const timer = window.setInterval(() => {
      void poll();
    }, 10000);
    return () => {
      active = false;
      unsubPing();
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(timer);
    };
  }, [authToken, firebaseAdminConnected]);

  const [editForm, setEditForm] = useState({
    customerName: '',
    customerPhone: '',
    city: '',
    address: '',
    deliveryCharge: 0,
    discountAmount: 0,
    note: '',
    status: 'Pending' as OrderStatus,
  });

  const [manualForm, setManualForm] = useState({
    customerName: '',
    customerPhone: '',
    city: 'DHAKA',
    address: '',
    deliveryArea: 'dhaka' as DeliveryArea,
    paymentMethod: 'cod' as PaymentMethod,
    productId: products[0]?.id || '',
    quantity: 1,
    discountAmount: 0,
    note: 'MANUAL PHONE / MESSENGER ORDER',
  });

  // Fast duplicate/double order detection map by normalized phone number
  const phoneOrderCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (let i = 0; i < orders.length; i += 1) {
      const digits = normalizePhoneDigits(orders[i].customerPhone);
      if (digits.length >= 8) {
        map.set(digits, (map.get(digits) || 0) + 1);
      }
    }
    return map;
  }, [orders]);

  const statusCountMap = useMemo(() => {
    const map = { All: orders.length, Pending: 0, Processing: 0, Delivered: 0, Canceled: 0 };
    for (let i = 0; i < orders.length; i += 1) {
      map[orders[i].status] = (map[orders[i].status] || 0) + 1;
    }
    return map;
  }, [orders]);

  const productPostIdLookup = useMemo(() => {
    const byId = new Map<string, string>();
    const bySku = new Map<string, string>();
    for (let i = 0; i < products.length; i += 1) {
      const p = products[i];
      const code = p.postId?.trim();
      if (!code) continue;
      if (p.id) byId.set(p.id, code);
      if (p.sku) bySku.set(p.sku.trim().toLowerCase(), code);
    }
    return { byId, bySku };
  }, [products]);

  const getItemPostId = (item: Order['items'][number]): string => {
    if (item.productId) {
      const found = productPostIdLookup.byId.get(item.productId);
      if (found) return found;
    }
    if (item.sku) {
      const found = productPostIdLookup.bySku.get(item.sku.trim().toLowerCase());
      if (found) return found;
    }
    return '';
  };

  const filteredOrders = useMemo(() => {
    const q = (searchInput.trim() || appliedSearch.trim()).toLowerCase();
    return orders.filter((order) => {
      if (statusFilter !== 'All' && order.status !== statusFilter) return false;
      if (!q) return true;
      const itemMatch = order.items.some((i) => {
        const postId = getItemPostId(i);
        return (
          i.sku.toLowerCase().includes(q) ||
          i.name.toLowerCase().includes(q) ||
          (postId && postId.toLowerCase().includes(q))
        );
      });
      return (
        order.id.toLowerCase().includes(q) ||
        order.customerName.toLowerCase().includes(q) ||
        order.customerPhone.toLowerCase().includes(q) ||
        order.address.toLowerCase().includes(q) ||
        order.city.toLowerCase().includes(q) ||
        itemMatch
      );
    });
  }, [orders, statusFilter, searchInput, appliedSearch, productPostIdLookup]);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, appliedSearch, searchInput]);

  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / ORDERS_PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const visibleOrders = useMemo(() => {
    const start = (safePage - 1) * ORDERS_PAGE_SIZE;
    return filteredOrders.slice(start, start + ORDERS_PAGE_SIZE);
  }, [filteredOrders, safePage]);

  const allVisibleSelected =
    visibleOrders.length > 0 && visibleOrders.every((o) => selectedIds.includes(o.id));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(visibleOrders.map((o) => o.id));
    }
  };

  const toggleRowSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleBulkStatus = (nextStatus: OrderStatus) => {
    if (selectedIds.length === 0) return;
    const ids = [...selectedIds];
    const set = new Set(ids);
    const now = new Date().toISOString();
    const updatedOrders = orders.map((o) =>
      set.has(o.id) ? { ...o, status: nextStatus, updatedAt: now } : o
    );
    saveOrders(updatedOrders);
    updatedOrders
      .filter((o) => set.has(o.id))
      .forEach((o) => {
        void updateOrderInFirestore(o).catch(() => {});
      });
    void bulkOrdersOnServer(ids, 'status', authToken, nextStatus);
    setSelectedIds([]);
  };

  const handleBulkDelete = () => {
    if (selectedIds.length === 0) return;
    const ids = [...selectedIds];
    const set = new Set(ids);
    saveOrders(orders.filter((o) => !set.has(o.id)));
    ids.forEach((id) => {
      void deleteOrderFromFirestore(id).catch(() => {});
    });
    void bulkOrdersOnServer(ids, 'delete', authToken);
    setSelectedIds([]);
  };

  const copyText = async (value: string, token: string, toastLabel?: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedToken(token);
      if (toastLabel) onToast?.(toastLabel);
      setTimeout(() => setCopiedToken(null), 1400);
    } catch {
      try {
        const el = document.createElement('textarea');
        el.value = value;
        el.setAttribute('readonly', '');
        el.style.position = 'fixed';
        el.style.left = '-9999px';
        document.body.appendChild(el);
        el.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(el);
        setCopiedToken(ok ? token : null);
        if (ok && toastLabel) onToast?.(toastLabel);
        if (ok) setTimeout(() => setCopiedToken(null), 1400);
      } catch {
        setCopiedToken(null);
      }
    }
  };

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    setAppliedSearch(searchInput.trim());
  };

  const openEditModal = (order: Order) => {
    setEditingOrder(order);
    setEditForm({
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      city: order.city,
      address: order.address,
      deliveryCharge: order.deliveryCharge,
      discountAmount: order.discountAmount,
      note: order.note || '',
      status: order.status,
    });
  };

  const handleSaveEdit = (e: FormEvent) => {
    e.preventDefault();
    if (!editingOrder) return;
    const delivery = Math.max(0, Number(editForm.deliveryCharge) || 0);
    const discount = Math.max(0, Number(editForm.discountAmount) || 0);
    const nextTotal = Math.max(0, editingOrder.subtotal - discount + delivery);
    updateOrder(
      editingOrder.id,
      {
        customerName: editForm.customerName.trim(),
        customerPhone: editForm.customerPhone.trim(),
        city: editForm.city.trim(),
        address: editForm.address.trim(),
        deliveryCharge: delivery,
        discountAmount: discount,
        total: nextTotal,
        note: editForm.note.trim() || undefined,
        status: editForm.status,
      },
      authToken
    );
    setEditingOrder(null);
  };

  const handleCreateManualOrder = (e: FormEvent) => {
    e.preventDefault();
    const chosen = products.find((p) => p.id === manualForm.productId) || products[0];
    if (!chosen || !manualForm.customerName.trim() || !manualForm.customerPhone.trim()) return;
    const unitPrice = getDiscountedPrice(chosen.price, chosen.discountPercent);
    const qty = Math.max(1, Number(manualForm.quantity) || 1);
    const subtotal = unitPrice * qty;
    const discountAmount = Math.max(0, Number(manualForm.discountAmount) || 0);
    const deliveryCharge =
      manualForm.deliveryArea === 'dhaka'
        ? settings.dhakaDeliveryCharge
        : settings.outsideDeliveryCharge;
    const total = Math.max(0, subtotal - discountAmount + deliveryCharge);

    addOrderFromCheckout({
      customerName: manualForm.customerName.trim(),
      customerPhone: manualForm.customerPhone.trim(),
      address: manualForm.address.trim() || manualForm.city.trim(),
      city: manualForm.city.trim() || 'DHAKA',
      deliveryArea: manualForm.deliveryArea,
      paymentMethod: manualForm.paymentMethod,
      discountAmount,
      subtotal,
      deliveryCharge,
      total,
      note: manualForm.note.trim() || undefined,
      items: [
        {
          productId: chosen.id,
          sku: chosen.sku,
          name: chosen.name,
          variant: chosen.variants?.[0],
          price: unitPrice,
          quantity: qty,
          image: chosen.image,
        },
      ],
    });
    setCreateOpen(false);
    setManualForm((prev) => ({
      ...prev,
      customerName: '',
      customerPhone: '',
      address: '',
      quantity: 1,
      discountAmount: 0,
    }));
  };

  const handleConfirmDelete = () => {
    if (!deletingOrder) return;
    deleteOrder(deletingOrder.id, authToken);
    setDeletingOrder(null);
  };

  return (
    <div className="space-y-2.5">
      {/* Live Cross-Device Sync Status Banner */}
      {firebaseAdminConnected ? (
        <div className="normal-case bg-[#ECFDF5] border border-[#10B981] text-[#065F46] rounded-xs px-3 py-1.5 text-[11px] font-bold flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-[#10B981] shrink-0" />
          <span>
            LIVE CLOUD SYNC ACTIVE — Mobile, Edge ও Chrome সব ব্রাউজারে অর্ডার সাথে সাথে আপডেট হচ্ছে।
          </span>
        </div>
      ) : authToken ? (
        <div className="normal-case bg-[#EFF6FF] border border-[#3B82F6] text-[#1E40AF] rounded-xs px-3 py-1.5 text-[11px] font-bold flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-[#3B82F6] shrink-0" />
          <span>
            SERVER LIVE SYNC ACTIVE — workers.dev সহ সকল ডিভাইসে অর্ডার সিঙ্ক করতে Admin Gmail (Firebase) দিয়ে কানেক্ট করুন।
          </span>
        </div>
      ) : (
        <div className="normal-case bg-[#FFFBEB] border border-[#F59E0B] text-[#92400E] rounded-xs px-3 py-1.5 text-[11px] font-bold flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-[#F59E0B] shrink-0" />
          <span>
            শুধু লোকাল ডাটা দেখাচ্ছে — সব ডিভাইসে রিয়েল-টাইম অর্ডার পেতে Admin Gmail দিয়ে লগইন করুন।
          </span>
        </div>
      )}

      {/* Compact Filter Tabs & Search Toolbar */}
      <div className="bg-white border border-[#CBD5E1] rounded-xs p-2.5 flex flex-col xl:flex-row xl:items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.key;
            const glowPendingTab = tab.key === 'Pending' && statusCountMap.Pending > 0;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`px-2.5 py-1.5 text-[11px] font-extrabold rounded-xs border transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
                  glowPendingTab
                    ? active
                      ? 'bg-[#D97706] text-white border-[#92400E] new-order-glow'
                      : 'bg-[#FEF3C7] text-[#92400E] border-[#F59E0B] new-order-glow'
                    : active
                      ? 'bg-[#0B3D2E] text-white border-[#0B3D2E]'
                      : 'bg-white text-[#0F172A] border-[#CBD5E1] hover:border-[#007562] hover:text-[#007562]'
                }`}
              >
                {glowPendingTab && (
                  <span className="w-2 h-2 rounded-full bg-[#DC2626] animate-ping shrink-0" />
                )}
                <span>
                  {tab.label} ({ordersLoading ? '…' : statusCountMap[tab.key]})
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <form
            onSubmit={handleSearchSubmit}
            className="flex items-center h-8 border border-[#94A3B8] rounded-xs overflow-hidden bg-white"
          >
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="SEARCH ORDER / PHONE..."
              className="w-40 sm:w-48 px-2.5 text-[11px] font-bold text-[#0F172A] placeholder:text-gray-400 focus:outline-none"
            />
            <button
              type="submit"
              className="h-full px-2.5 bg-[#E2E8F0] hover:bg-[#CBD5E1] border-l border-[#94A3B8] text-[11px] font-extrabold text-[#0F172A] cursor-pointer"
            >
              SEARCH
            </button>
          </form>

          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="h-8 px-2.5 bg-[#007562] hover:bg-[#005C4D] text-white rounded-xs text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
            <span>NEW ORDER</span>
          </button>

          <button
            type="button"
            onClick={() => exportOrdersToCSV(filteredOrders)}
            title="EXPORT CSV"
            className="h-8 px-2.5 border border-[#0F172A] rounded-xs bg-white hover:bg-[#0F172A] hover:text-white text-[#0F172A] text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
          >
            <Download className="w-3.5 h-3.5" strokeWidth={2.2} />
            <span>CSV</span>
          </button>

          <button
            type="button"
            onClick={() => void handleManualSync()}
            disabled={syncing}
            title="SYNC ORDERS FROM SERVER"
            className="h-8 px-2.5 border border-[#007562] rounded-xs bg-white hover:bg-[#007562] hover:text-white text-[#007562] disabled:opacity-60 text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} strokeWidth={2.2} />
            <span>{syncing ? 'SYNCING' : 'SYNC'}</span>
          </button>
        </div>
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="bg-[#0B3D2E] text-white rounded-xs px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="font-black">{selectedIds.length} ORDER(S) SELECTED</span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleBulkStatus('Processing')}
              className="px-2.5 py-1 bg-[#2563EB] hover:bg-[#1D4ED8] rounded-xs font-extrabold cursor-pointer"
            >
              PROCESSING
            </button>
            <button
              type="button"
              onClick={() => handleBulkStatus('Delivered')}
              className="px-2.5 py-1 bg-[#10B981] hover:bg-[#059669] rounded-xs font-extrabold cursor-pointer"
            >
              DELIVERED
            </button>
            <button
              type="button"
              onClick={() => handleBulkStatus('Canceled')}
              className="px-2.5 py-1 bg-[#F59E0B] hover:bg-[#D97706] rounded-xs font-extrabold cursor-pointer"
            >
              CANCELED
            </button>
            <button
              type="button"
              onClick={handleBulkDelete}
              className="px-2.5 py-1 bg-[#DC2626] hover:bg-[#B91C1C] rounded-xs font-extrabold cursor-pointer"
            >
              DELETE
            </button>
          </div>
        </div>
      )}

      {/* Crisp Compact Orders Table with Uniform Same-Size Item Images & Authentic Icons */}
      <div className="bg-white border border-[#CBD5E1] rounded-xs overflow-x-auto">
        <table className="w-full min-w-[960px] text-left border-collapse">
          <thead>
            <tr className="border-b border-[#94A3B8] bg-[#F1F5F9] text-[11px] font-black tracking-wide text-[#0F172A]">
              <th className="py-2.5 pl-3 pr-1.5 w-8">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={toggleSelectAll}
                  aria-label="SELECT ALL ORDERS"
                  className="w-3.5 h-3.5 accent-[#007562] cursor-pointer"
                />
              </th>
              <th className="py-2.5 px-2.5 w-[32%]">ORDER ID / DATE</th>
              <th className="py-2.5 px-2.5 w-[24%]">CUSTOMER</th>
              <th className="py-2.5 px-2 w-[10%]">PAYMENT</th>
              <th className="py-2.5 px-2.5 w-[13%]">TOTAL</th>
              <th className="py-2.5 px-2 w-[10%]">STATUS</th>
              <th className="py-2.5 px-3 w-[11%] text-right">ACTIONS</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#CBD5E1]">
            {ordersLoading ? (
              <tr>
                <td colSpan={7} className="py-12 text-center">
                  <div className="inline-flex items-center gap-2 text-xs font-extrabold text-[#007562] normal-case">
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>সর্বশেষ লাইভ অর্ডার লোড হচ্ছে...</span>
                  </div>
                </td>
              </tr>
            ) : visibleOrders.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-xs font-bold text-[#475569]">
                  NO ORDERS FOUND MATCHING THIS FILTER.
                </td>
              </tr>
            ) : (
              visibleOrders.map((order, idx) => {
                const isMintRow = idx % 2 === 0;
                const checked = selectedIds.includes(order.id);
                const isNewOrder = order.status === 'Pending';
                const phoneDigits = normalizePhoneDigits(order.customerPhone);
                const phoneOrderCount = phoneOrderCountMap.get(phoneDigits) || 1;
                const isDoubleOrder = phoneOrderCount > 1;

                return (
                  <tr
                    key={order.id}
                    className={`align-middle transition-colors ${
                      checked
                        ? 'bg-[#BBF7D0]'
                        : isNewOrder
                          ? 'new-order-row-glow'
                          : isMintRow
                            ? 'bg-[#ECFDF5] hover:bg-[#D1FAE5]/75'
                            : 'bg-white hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <td className="py-2.5 pl-3 pr-1.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleRowSelect(order.id)}
                        aria-label={`SELECT ORDER ${order.id}`}
                        className="w-3.5 h-3.5 accent-[#007562] cursor-pointer"
                      />
                    </td>

                    {/* ORDER ID / DATE + Large Uniform Item Images (repeats once per piece for multi-qty orders) */}
                    <td className="py-2.5 px-2.5">
                      <div className="space-y-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-black text-[12.5px] text-[#0F172A] font-mono">
                            {order.id}
                          </span>
                          {isNewOrder && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs bg-[#DC2626] text-white text-[9.5px] font-black tracking-wide uppercase">
                              <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping" />
                              NEW
                            </span>
                          )}
                          <span className="text-[10px] font-bold text-[#475569]">
                            {formatOrderTimestamp(order.createdAt)}
                          </span>
                        </div>

                        <div className="space-y-2">
                          {order.items.flatMap((item, itemIdx) => {
                            const rawQty = Math.max(1, Math.floor(Number(item.quantity) || 1));
                            const renderCount = Math.min(rawQty, 20);
                            const overflowCount = rawQty - renderCount;
                            const postId = getItemPostId(item);
                            const rows = Array.from({ length: renderCount }, (_, pieceIdx) => {
                              const skuCopyToken = `sku-${order.id}-${itemIdx}-${pieceIdx}`;
                              const postCopyToken = `post-${order.id}-${itemIdx}-${pieceIdx}`;
                              return (
                                <div
                                  key={`${item.sku}-${itemIdx}-pcs-${pieceIdx}`}
                                  className="flex items-center gap-3"
                                >
                                  <div className="w-20 h-20 shrink-0 border border-[#94A3B8] bg-white p-0 overflow-hidden rounded-xs shadow-2xs flex items-center justify-center">
                                    <SafeImage
                                      src={item.image}
                                      alt={item.name}
                                      className="w-full h-full object-cover"
                                    />
                                  </div>
                                  <div className="min-w-0 leading-snug">
                                    <div className="text-[11.5px] font-extrabold text-[#0F172A] truncate max-w-[260px]">
                                      {item.name}
                                    </div>
                                    <div className="flex flex-wrap items-center gap-1.5 mt-1 max-w-[260px]">
                                      {item.variant && (
                                        <span className="text-[10.5px] font-extrabold text-[#475569]">
                                          {item.variant}
                                        </span>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void copyText(
                                            item.sku,
                                            skuCopyToken,
                                            `SKU কপি হয়েছে: ${item.sku}`
                                          )
                                        }
                                        title="COPY SKU ID"
                                        className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-[#ECFDF5] hover:bg-[#D1FAE5] border border-[#6EE7B7] text-[#047857] text-[10px] font-mono font-black rounded-xs cursor-pointer transition-colors max-w-[220px]"
                                      >
                                        <span className="font-sans font-extrabold text-[#065F46]">
                                          SKU:
                                        </span>
                                        <span className="truncate">{item.sku}</span>
                                        {copiedToken === skuCopyToken ? (
                                          <Check
                                            className="w-3 h-3 text-[#059669] shrink-0"
                                            strokeWidth={3}
                                          />
                                        ) : (
                                          <Copy className="w-3 h-3 shrink-0" strokeWidth={2.2} />
                                        )}
                                      </button>
                                    </div>
                                    {postId && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void copyText(
                                            postId,
                                            postCopyToken,
                                            `POST ID কপি হয়েছে: ${postId}`
                                          )
                                        }
                                        title="COPY RESELLING / POST ID"
                                        className="inline-flex items-center gap-1 mt-1 px-1.5 py-0.5 bg-[#EFF6FF] hover:bg-[#DBEAFE] border border-[#93C5FD] text-[#1D4ED8] text-[10px] font-mono font-black rounded-xs cursor-pointer transition-colors max-w-[260px]"
                                      >
                                        <span className="font-sans font-extrabold text-[#1E3A8A]">
                                          POST ID:
                                        </span>
                                        <span className="truncate">{postId}</span>
                                        {copiedToken === postCopyToken ? (
                                          <Check
                                            className="w-3 h-3 text-[#059669] shrink-0"
                                            strokeWidth={3}
                                          />
                                        ) : (
                                          <Copy className="w-3 h-3 shrink-0" strokeWidth={2.2} />
                                        )}
                                      </button>
                                    )}
                                    {rawQty > 1 ? (
                                      <div className="inline-flex items-center gap-1 mt-1 ml-1 px-1.5 py-0.5 bg-[#FEF3C7] border border-[#F59E0B] text-[#92400E] text-[9.5px] font-black rounded-xs">
                                        PCS {pieceIdx + 1} OF {rawQty}
                                      </div>
                                    ) : (
                                      <div className="text-[10px] font-bold text-[#64748B] mt-0.5">
                                        QTY: 1
                                      </div>
                                    )}
                                  </div>
                                </div>
                              );
                            });
                            if (overflowCount > 0) {
                              rows.push(
                                <div
                                  key={`${item.sku}-${itemIdx}-overflow`}
                                  className="text-[10px] font-black text-[#B45309] bg-[#FEF3C7] border border-[#F59E0B] px-2 py-1 rounded-xs inline-block"
                                >
                                  +{overflowCount} MORE PCS ({item.sku})
                                </div>
                              );
                            }
                            return rows;
                          })}
                        </div>
                      </div>
                    </td>

                    {/* CUSTOMER with Duplicate Detection Badge & Original Solid Brand Icons */}
                    <td className="py-2.5 px-2.5">
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-black text-[12.5px] text-[#0F172A]">
                            {order.customerName}
                          </span>
                          {isDoubleOrder && (
                            <span className="px-1.5 py-0.5 text-[9px] font-black bg-[#FEF3C7] text-[#B45309] border border-[#F59E0B] rounded-xs">
                              DOUBLE ({phoneOrderCount}X)
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => copyText(order.customerName, `name-${order.id}`)}
                            title="COPY NAME"
                            className="w-5 h-5 rounded-xs bg-[#E2E8F0] hover:bg-[#CBD5E1] text-[#0F172A] flex items-center justify-center cursor-pointer"
                          >
                            {copiedToken === `name-${order.id}` ? (
                              <Check className="w-3 h-3 text-[#059669]" strokeWidth={3} />
                            ) : (
                              <Copy className="w-3 h-3" strokeWidth={2.2} />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(order)}
                            title="EDIT CUSTOMER"
                            className="w-5 h-5 rounded-xs bg-[#0D9488] hover:bg-[#0F766E] text-white flex items-center justify-center cursor-pointer"
                          >
                            <PencilLine className="w-3 h-3" strokeWidth={2.2} />
                          </button>
                        </div>

                        <div className="flex items-center gap-1 flex-wrap">
                          <span className="font-mono text-[12px] font-black text-[#0F172A] mr-0.5">
                            {order.customerPhone}
                          </span>

                          <button
                            type="button"
                            onClick={() => copyText(order.customerPhone, `ph-${order.id}`)}
                            title="COPY PHONE"
                            className="w-6.5 h-6.5 rounded-xs bg-[#475569] hover:bg-[#334155] text-white flex items-center justify-center cursor-pointer transition-colors"
                          >
                            {copiedToken === `ph-${order.id}` ? (
                              <Check className="w-3.5 h-3.5 text-[#86EFAC]" strokeWidth={3} />
                            ) : (
                              <Copy className="w-3.5 h-3.5" strokeWidth={2.2} />
                            )}
                          </button>

                          <a
                            href={`tel:${sanitizePhoneForLink(order.customerPhone)}`}
                            title="CALL CUSTOMER"
                            className="w-6.5 h-6.5 rounded-xs bg-[#2563EB] hover:bg-[#1D4ED8] text-white flex items-center justify-center transition-colors"
                          >
                            <Phone className="w-3.5 h-3.5 fill-white" strokeWidth={2} />
                          </a>

                          <button
                            type="button"
                            onClick={() => onOpenInvoice(order)}
                            onMouseEnter={(e) => openQrPreview(order, e.currentTarget)}
                            onMouseLeave={() => setHoveredQr(null)}
                            onFocus={(e) => openQrPreview(order, e.currentTarget)}
                            onBlur={() => setHoveredQr(null)}
                            title="Hover for Phone QR · Click for Invoice"
                            className="w-6.5 h-6.5 rounded-xs bg-[#0F172A] hover:bg-[#1E293B] text-white flex items-center justify-center cursor-pointer transition-colors"
                          >
                            <QrCode className="w-3.5 h-3.5" strokeWidth={2.2} />
                          </button>

                          <a
                            href={`https://wa.me/${sanitizePhoneForWhatsApp(order.customerPhone)}?text=${encodeURIComponent(
                              `HELLO ${order.customerName}, WE ARE CONTACTING YOU REGARDING YOUR ORDER ${order.id} (TOTAL ${formatBDT(order.total)}).`
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="WHATSAPP MESSAGE"
                            className="w-6.5 h-6.5 rounded-xs bg-[#25D366] hover:bg-[#1EBE5D] text-white flex items-center justify-center transition-colors"
                          >
                            <WhatsAppLogo className="w-3.5 h-3.5" />
                          </a>
                        </div>

                        <div className="flex items-center gap-1 text-[11px] font-bold text-[#334155] max-w-[260px]">
                          <span className="truncate">
                            {order.address}, {order.city}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              copyText(`${order.address}, ${order.city}`, `addr-${order.id}`)
                            }
                            title="COPY ADDRESS"
                            className="shrink-0 w-5 h-5 rounded-xs bg-[#E2E8F0] hover:bg-[#CBD5E1] text-[#0F172A] flex items-center justify-center cursor-pointer"
                          >
                            {copiedToken === `addr-${order.id}` ? (
                              <Check className="w-3 h-3 text-[#059669]" strokeWidth={3} />
                            ) : (
                              <Copy className="w-3 h-3" strokeWidth={2.2} />
                            )}
                          </button>
                        </div>
                      </div>
                    </td>

                    {/* PAYMENT */}
                    <td className="py-2.5 px-2">
                      <div className="space-y-1">
                        <span className="inline-block px-2 py-0.5 text-[10px] font-black uppercase border border-[#0F172A] bg-white rounded-xs text-[#0F172A]">
                          {order.paymentMethod}
                        </span>
                        <div className="text-[10px] font-bold text-[#475569]">{order.status}</div>
                      </div>
                    </td>

                    {/* TOTAL AMOUNT */}
                    <td className="py-2.5 px-2.5">
                      <div className="text-[11px] space-y-0.5 tabular-nums w-32">
                        <div className="flex justify-between text-[#475569] font-bold">
                          <span>PRICE:</span>
                          <span className="font-extrabold text-[#0F172A]">
                            {formatBDT(order.subtotal)}
                          </span>
                        </div>
                        <div className="flex justify-between text-[#475569] font-bold">
                          <span>DELIVERY:</span>
                          <span className="font-extrabold text-[#0F172A]">
                            {order.deliveryCharge === 0
                              ? 'FREE'
                              : formatBDT(order.deliveryCharge)}
                          </span>
                        </div>
                        <div className="flex justify-between pt-1 mt-0.5 border-t border-[#94A3B8] text-[12.5px] font-black text-[#EA580C]">
                          <span>TOTAL:</span>
                          <span>{formatBDT(order.total)}</span>
                        </div>
                      </div>
                    </td>

                    {/* STATUS Dropdown */}
                    <td className="py-2.5 px-2">
                      <select
                        value={order.status}
                        onChange={(e) =>
                          updateOrderStatus(order.id, e.target.value as OrderStatus, authToken)
                        }
                        aria-label="ORDER STATUS"
                        className={`px-2 py-1 text-[11px] font-black border rounded-xs cursor-pointer focus:outline-none ${STATUS_SELECT_STYLE[order.status]}`}
                      >
                        <option value="Pending">PENDING</option>
                        <option value="Processing">PROCESSING</option>
                        <option value="Delivered">DELIVERED</option>
                        <option value="Canceled">CANCELED</option>
                      </select>
                    </td>

                    {/* Action Buttons */}
                    <td className="py-2.5 px-3">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => onOpenInvoice(order)}
                          title="PRINT INVOICE / PDF"
                          className="w-7.5 h-7.5 border border-[#F59E0B] bg-[#FFFBEB] hover:bg-[#F59E0B] text-[#B45309] hover:text-white rounded-xs flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <FileText className="w-3.5 h-3.5" strokeWidth={2.3} />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(order)}
                          title="EDIT ORDER"
                          className="w-7.5 h-7.5 border border-[#3B82F6] bg-[#EFF6FF] hover:bg-[#2563EB] text-[#1D4ED8] hover:text-white rounded-xs flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <Edit3 className="w-3.5 h-3.5" strokeWidth={2.3} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingOrder(order)}
                          title="DELETE ORDER"
                          className="w-7.5 h-7.5 border border-[#EF4444] bg-[#FEF2F2] hover:bg-[#DC2626] text-[#B91C1C] hover:text-white rounded-xs flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" strokeWidth={2.3} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Paginated Orders Serial Bar */}
      <div className="bg-white border border-[#CBD5E1] rounded-xs px-3">
        <PaginationBar
          currentPage={safePage}
          totalItems={filteredOrders.length}
          pageSize={ORDERS_PAGE_SIZE}
          onPageChange={setCurrentPage}
        />
      </div>

      {/* Create Manual Order Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/60"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleCreateManualOrder}
            className="w-full max-w-lg bg-white border border-[#94A3B8] rounded-sm shadow-2xl p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between pb-2.5 border-b border-[#CBD5E1]">
              <h3 className="text-base font-black text-[#0F172A]">CREATE MANUAL ORDER</h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="w-7 h-7 rounded-xs border border-[#CBD5E1] hover:bg-gray-100 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-extrabold text-[#0F172A] mb-1">CUSTOMER NAME *</label>
                <input
                  type="text"
                  required
                  value={manualForm.customerName}
                  onChange={(e) => setManualForm((f) => ({ ...f, customerName: e.target.value }))}
                  className="w-full h-9 px-2.5 border border-[#94A3B8] rounded-xs font-bold text-[#0F172A]"
                />
              </div>
              <div>
                <label className="block font-extrabold text-[#0F172A] mb-1">PHONE *</label>
                <input
                  type="tel"
                  required
                  value={manualForm.customerPhone}
                  onChange={(e) => setManualForm((f) => ({ ...f, customerPhone: e.target.value }))}
                  placeholder="01XXXXXXXXX"
                  className="w-full h-9 px-2.5 border border-[#94A3B8] rounded-xs font-mono font-bold text-[#0F172A]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-extrabold text-[#0F172A] mb-1">SELECT PRODUCT</label>
                <select
                  value={manualForm.productId}
                  onChange={(e) => setManualForm((f) => ({ ...f, productId: e.target.value }))}
                  className="w-full h-9 px-2.5 border border-[#94A3B8] rounded-xs font-bold text-[#0F172A]"
                >
                  {products.slice(0, 200).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — {p.sku} ({formatBDT(getDiscountedPrice(p.price, p.discountPercent))})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-extrabold text-[#0F172A] mb-1">QUANTITY</label>
                <input
                  type="number"
                  min={1}
                  value={manualForm.quantity}
                  onChange={(e) => setManualForm((f) => ({ ...f, quantity: Number(e.target.value) }))}
                  className="w-full h-9 px-2.5 border border-[#94A3B8] rounded-xs tabular-nums font-bold"
                />
              </div>
              <div>
                <label className="block font-extrabold text-[#0F172A] mb-1">DELIVERY AREA</label>
                <select
                  value={manualForm.deliveryArea}
                  onChange={(e) =>
                    setManualForm((f) => ({ ...f, deliveryArea: e.target.value as DeliveryArea }))
                  }
                  className="w-full h-9 px-2.5 border border-[#94A3B8] rounded-xs font-bold"
                >
                  <option value="dhaka">INSIDE DHAKA ({formatBDT(settings.dhakaDeliveryCharge)})</option>
                  <option value="outside">OUTSIDE DHAKA ({formatBDT(settings.outsideDeliveryCharge)})</option>
                </select>
              </div>
              <div>
                <label className="block font-extrabold text-[#0F172A] mb-1">PAYMENT</label>
                <select
                  value={manualForm.paymentMethod}
                  onChange={(e) =>
                    setManualForm((f) => ({ ...f, paymentMethod: e.target.value as PaymentMethod }))
                  }
                  className="w-full h-9 px-2.5 border border-[#94A3B8] rounded-xs font-bold uppercase"
                >
                  <option value="cod">COD</option>
                  <option value="bkash">BKASH</option>
                  <option value="nagad">NAGAD</option>
                  <option value="card">CARD</option>
                </select>
              </div>
              <div>
                <label className="block font-extrabold text-[#0F172A] mb-1">DISCOUNT (৳)</label>
                <input
                  type="number"
                  min={0}
                  value={manualForm.discountAmount}
                  onChange={(e) =>
                    setManualForm((f) => ({ ...f, discountAmount: Number(e.target.value) }))
                  }
                  className="w-full h-9 px-2.5 border border-[#94A3B8] rounded-xs tabular-nums font-bold"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-extrabold text-[#0F172A] mb-1">DELIVERY ADDRESS *</label>
                <input
                  type="text"
                  required
                  value={manualForm.address}
                  onChange={(e) => setManualForm((f) => ({ ...f, address: e.target.value }))}
                  placeholder="HOUSE, ROAD, AREA, DISTRICT..."
                  className="w-full h-9 px-2.5 border border-[#94A3B8] rounded-xs font-bold"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-3.5 py-2 border border-[#94A3B8] rounded-xs bg-white text-xs font-extrabold text-[#0F172A] cursor-pointer"
              >
                CANCEL
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-[#007562] hover:bg-[#005C4D] text-white rounded-xs text-xs font-extrabold cursor-pointer"
              >
                CREATE ORDER
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Order Modal */}
      {editingOrder && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/60"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-lg bg-white border border-[#94A3B8] rounded-sm shadow-2xl p-5 space-y-3.5"
          >
            <div className="flex items-center justify-between pb-2.5 border-b border-[#CBD5E1]">
              <h3 className="text-base font-black text-[#0F172A]">
                EDIT ORDER: <span className="font-mono text-[#007562]">{editingOrder.id}</span>
              </h3>
              <button
                type="button"
                onClick={() => setEditingOrder(null)}
                className="w-7 h-7 rounded-xs border border-[#CBD5E1] hover:bg-gray-100 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-extrabold text-[#0F172A] mb-1">CUSTOMER NAME</label>
                <input
                  type="text"
                  required
                  value={editForm.customerName}
                  onChange={(e) => setEditForm((f) => ({ ...f, customerName: e.target.value }))}
                  className="w-full h-9 px-2.5 border border-[#94A3B8] rounded-xs font-bold"
                />
              </div>
              <div>
                <label className="block font-extrabold text-[#0F172A] mb-1">PHONE</label>
                <input
                  type="tel"
                  required
                  value={editForm.customerPhone}
                  onChange={(e) => setEditForm((f) => ({ ...f, customerPhone: e.target.value }))}
                  className="w-full h-9 px-2.5 border border-[#94A3B8] rounded-xs font-mono font-bold"
                />
              </div>
              <div>
                <label className="block font-extrabold text-[#0F172A] mb-1">CITY</label>
                <input
                  type="text"
                  value={editForm.city}
                  onChange={(e) => setEditForm((f) => ({ ...f, city: e.target.value }))}
                  className="w-full h-9 px-2.5 border border-[#94A3B8] rounded-xs font-bold"
                />
              </div>
              <div>
                <label className="block font-extrabold text-[#0F172A] mb-1">STATUS</label>
                <select
                  value={editForm.status}
                  onChange={(e) =>
                    setEditForm((f) => ({ ...f, status: e.target.value as OrderStatus }))
                  }
                  className="w-full h-9 px-2.5 border border-[#94A3B8] rounded-xs font-extrabold"
                >
                  <option value="Pending">PENDING</option>
                  <option value="Processing">PROCESSING</option>
                  <option value="Delivered">DELIVERED</option>
                  <option value="Canceled">CANCELED</option>
                </select>
              </div>
              <div>
                <label className="block font-extrabold text-[#0F172A] mb-1">DELIVERY CHARGE (৳)</label>
                <input
                  type="number"
                  min={0}
                  value={editForm.deliveryCharge}
                  onChange={(e) =>
                    setEditForm((f) => ({ ...f, deliveryCharge: Number(e.target.value) }))
                  }
                  className="w-full h-9 px-2.5 border border-[#94A3B8] rounded-xs tabular-nums font-bold"
                />
              </div>
              <div>
                <label className="block font-extrabold text-[#0F172A] mb-1">DISCOUNT (৳)</label>
                <input
                  type="number"
                  min={0}
                  value={editForm.discountAmount}
                  onChange={(e) =>
                    setEditForm((f) => ({ ...f, discountAmount: Number(e.target.value) }))
                  }
                  className="w-full h-9 px-2.5 border border-[#94A3B8] rounded-xs tabular-nums font-bold"
                />
              </div>
            </div>
            <div className="text-xs">
              <label className="block font-extrabold text-[#0F172A] mb-1">ADDRESS</label>
              <input
                type="text"
                value={editForm.address}
                onChange={(e) => setEditForm((f) => ({ ...f, address: e.target.value }))}
                className="w-full h-9 px-2.5 border border-[#94A3B8] rounded-xs font-bold"
              />
            </div>
            <div className="text-xs">
              <label className="block font-extrabold text-[#0F172A] mb-1">NOTE</label>
              <input
                type="text"
                value={editForm.note}
                onChange={(e) => setEditForm((f) => ({ ...f, note: e.target.value }))}
                className="w-full h-9 px-2.5 border border-[#94A3B8] rounded-xs font-bold"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingOrder(null)}
                className="px-3.5 py-2 border border-[#94A3B8] rounded-xs bg-white text-xs font-extrabold text-[#0F172A] cursor-pointer"
              >
                CANCEL
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-[#007562] text-white rounded-xs text-xs font-extrabold hover:bg-[#005C4D] cursor-pointer"
              >
                SAVE CHANGES
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deletingOrder && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/60"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm bg-white border border-[#94A3B8] rounded-sm shadow-2xl p-5 space-y-3 text-center">
            <h3 className="text-base font-black text-[#0F172A]">DELETE ORDER?</h3>
            <p className="text-xs font-bold text-[#334155]">
              ORDER <strong className="font-mono text-[#DC2626]">{deletingOrder.id}</strong> WILL BE PERMANENTLY REMOVED.
            </p>
            <div className="flex justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setDeletingOrder(null)}
                className="px-3.5 py-1.5 border border-[#94A3B8] rounded-xs bg-white text-xs font-extrabold cursor-pointer"
              >
                CANCEL
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-3.5 py-1.5 bg-[#DC2626] text-white rounded-xs text-xs font-extrabold hover:bg-[#B91C1C] cursor-pointer"
              >
                DELETE
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Enlarged Hover QR Code Popover — scan with mobile camera to dial customer phone */}
      {hoveredQr && sanitizePhoneForLink(hoveredQr.order.customerPhone) && (
        <div
          className="fixed z-[90] w-[220px] bg-white border-2 border-[#0F172A] rounded-md shadow-2xl p-3 text-center pointer-events-none"
          style={{ left: hoveredQr.left, top: hoveredQr.top }}
        >
          <div className="bg-white p-1.5 rounded-xs border border-gray-200 inline-flex items-center justify-center">
            <QRCodeSVG
              value={`tel:${sanitizePhoneForLink(hoveredQr.order.customerPhone)}`}
              size={168}
              level="M"
              bgColor="#FFFFFF"
              fgColor="#0F172A"
            />
          </div>
          <div className="mt-2 normal-case text-xs font-extrabold text-[#0F172A] truncate">
            {hoveredQr.order.customerName}
          </div>
          <div className="font-mono text-sm font-black text-[#007562] leading-tight mt-0.5">
            {hoveredQr.order.customerPhone}
          </div>
          <div className="normal-case text-[10px] font-bold text-[#64748B] mt-1">
            মোবাইলে স্ক্যান করলেই কল নম্বর আসবে
          </div>
        </div>
      )}
    </div>
  );
}
