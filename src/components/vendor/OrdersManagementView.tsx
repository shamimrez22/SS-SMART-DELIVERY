import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  Download,
  Edit3,
  Eye,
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
import { detectDeliveryAreaFromText } from '../../utils/deliveryArea';
import {
  deleteOrderFromFirestore,
  updateOrderInFirestore,
} from '../../utils/firebase';
import {
  formatBDT,
  getDiscountedPrice,
  isSafeUrl,
  parseProductVariants,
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
  { key: 'Pending', label: 'NEW ORDERS' },
  { key: 'Processing', label: 'PROCESSING' },
  { key: 'Delivered', label: 'DELIVERED' },
  { key: 'Canceled', label: 'CANCELED' },
  { key: 'All', label: 'ALL ORDERS' },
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
  const [statusFilter, setStatusFilter] = useState<'All' | OrderStatus>('Pending');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [detailsOrder, setDetailsOrder] = useState<Order | null>(null);
  const [deletingOrder, setDeletingOrder] = useState<Order | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [hoveredQr, setHoveredQr] = useState<{
    order: Order;
    left: number;
    top: number;
  } | null>(null);
  const [qrModalOrder, setQrModalOrder] = useState<Order | null>(null);
  const [previewImage, setPreviewImage] = useState<{
    src: string;
    fallbackSrc?: string;
    name: string;
    sku: string;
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

  // Fallback image lookup so orders whose base64 photo was stripped to keep Firestore docs ~1–2 KB
  // still display the live product photo instantly by matching productId or SKU.
  const productImageLookup = useMemo(() => {
    const byId = new Map<string, string>();
    const bySku = new Map<string, string>();
    for (let i = 0; i < products.length; i += 1) {
      const p = products[i];
      const img = (p.image || '').trim();
      if (!img || !isSafeUrl(img) || img.startsWith('/src/assets/')) continue;
      if (p.id) byId.set(p.id, img);
      if (p.sku) bySku.set(p.sku.trim().toLowerCase(), img);
    }
    return { byId, bySku };
  }, [products]);

  const resolveOrderItemImages = (
    item: Order['items'][number]
  ): { src: string; fallbackSrc?: string } => {
    const liveImg =
      (item.productId ? productImageLookup.byId.get(item.productId) : undefined) ||
      (item.sku ? productImageLookup.bySku.get(item.sku.trim().toLowerCase()) : undefined) ||
      '';
    const raw = (item.image || '').trim();
    const rawUsable = Boolean(raw) && isSafeUrl(raw) && !raw.startsWith('/src/assets/');
    const src = rawUsable ? raw : liveImg;
    const fallbackSrc = liveImg && liveImg !== src ? liveImg : undefined;
    return { src, fallbackSrc };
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
    onToast?.(`${ids.length} টি অর্ডার ${nextStatus.toUpperCase()} ঘরে পাঠানো হয়েছে!`);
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
        customerName: editForm.customerName.trim() || editingOrder.customerName,
        customerPhone: editForm.customerPhone.trim() || editingOrder.customerPhone,
        city: editForm.city.trim() || editingOrder.city,
        address: editForm.address.trim() || editingOrder.address,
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
    const unitPrice = getDiscountedPrice(chosen.price, chosen.discountPercent, chosen.salePrice);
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
          variant: parseProductVariants(chosen.variants)[0],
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
    <div className="space-y-1.5">
      {/* Compact Filter Tabs & Search Toolbar */}
      <div className="bg-white border border-[#CBD5E1] rounded-xs p-2 flex flex-col xl:flex-row xl:items-center justify-between gap-2">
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

      {/* Crisp Compact Orders Table matching requested mockup layout */}
      <div className="bg-white border border-[#CBD5E1] rounded-xs overflow-x-auto">
        <table className="w-full min-w-[1220px] text-left border-collapse">
          <thead>
            <tr className="border-b-2 border-[#64748B] bg-[#F1F5F9] text-[12px] font-black tracking-wide text-[#000000]">
              <th className="py-3 pl-3 pr-1.5 w-9">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={toggleSelectAll}
                  aria-label="SELECT ALL ORDERS"
                  className="w-4 h-4 accent-[#007562] cursor-pointer"
                />
              </th>
              <th className="py-3 px-3 w-[25%]">CUSTOMER / ORDER ID</th>
              <th className="py-3 px-3 w-[30%]">PRODUCT DETAILS</th>
              <th className="py-3 px-2 w-[7.5%] text-center">CONTACT</th>
              <th className="py-3 px-2 w-[7.5%] text-center">PAYMENT</th>
              <th className="py-3 px-3 w-[12%]">AMOUNT</th>
              <th className="py-3 px-2 w-[9.5%] text-center">STATUS</th>
              <th className="py-3 px-3 w-[8.5%] text-right">ACTIONS</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#CBD5E1]">
            {ordersLoading ? (
              <tr>
                <td colSpan={8} className="py-12 text-center">
                  <div className="inline-flex items-center gap-2 text-xs font-extrabold text-[#007562] normal-case">
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>সর্বশেষ লাইভ অর্ডার লোড হচ্ছে...</span>
                  </div>
                </td>
              </tr>
            ) : visibleOrders.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-xs font-bold text-[#475569]">
                  {statusFilter === 'Pending'
                    ? 'কোনো নতুন অর্ডার বাকি নেই — সবগুলো প্রসেসিং বা ডেলিভারি ঘরে চলে গেছে।'
                    : `NO ${statusFilter.toUpperCase()} ORDERS FOUND.`}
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
                const fullAddressText = [order.address, order.city].filter(Boolean).join(', ');

                return (
                  <tr
                    key={order.id}
                    onClick={(e) => {
                      const target = e.target as HTMLElement;
                      if (target.closest('button, a, input, select, textarea, label')) return;
                      setDetailsOrder(order);
                    }}
                    className={`align-middle transition-colors cursor-pointer ${
                      checked
                        ? 'bg-[#BBF7D0]'
                        : isNewOrder
                          ? 'new-order-row-glow'
                          : isMintRow
                            ? 'bg-[#ECFDF5] hover:bg-[#D1FAE5]/75'
                            : 'bg-white hover:bg-[#F8FAFC]'
                    }`}
                  >
                    <td className="py-1.5 pl-2.5 pr-1">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleRowSelect(order.id)}
                        aria-label={`SELECT ORDER ${order.id}`}
                        className="w-3.5 h-3.5 accent-[#007562] cursor-pointer"
                      />
                    </td>

                    {/* 1. CUSTOMER INFO + INLINE COPY BUTTONS + ORDER ID & TIME */}
                    <td className="py-1.5 px-2.5 align-middle font-sans">
                      <div className="space-y-0.5 max-w-[360px]">
                        <div className="flex items-center gap-1.5 leading-snug">
                          <span className="text-[11px] font-extrabold text-[#0F172A] shrink-0">
                            NAME:
                          </span>
                          <span className="text-[13px] font-bold text-[#0F172A] truncate max-w-[230px] normal-case">
                            {order.customerName}
                          </span>
                          {isDoubleOrder && (
                            <span className="px-1 py-px text-[9.5px] font-bold bg-[#FFFBEB] text-[#B45309] border border-[#F59E0B]/70 rounded-[3px] shrink-0">
                              {phoneOrderCount}X
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              void copyText(
                                order.customerName,
                                `name-${order.id}`,
                                `নাম কপি হয়েছে: ${order.customerName}`
                              )
                            }
                            title="COPY NAME"
                            className="shrink-0 w-5.5 h-5.5 rounded-[3px] bg-white hover:bg-[#ECFDF5] border border-[#CBD5E1] hover:border-[#10B981] text-[#475569] hover:text-[#047857] flex items-center justify-center cursor-pointer transition-colors"
                          >
                            {copiedToken === `name-${order.id}` ? (
                              <Check className="w-3 h-3 text-[#059669]" strokeWidth={2.8} />
                            ) : (
                              <Copy className="w-3 h-3" strokeWidth={2.2} />
                            )}
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5 leading-snug">
                          <span className="text-[11px] font-extrabold text-[#0F172A] shrink-0">
                            MOBILE:
                          </span>
                          <span className="text-[13px] font-bold text-[#0F172A] tabular-nums truncate">
                            {order.customerPhone}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              void copyText(
                                order.customerPhone,
                                `ph-${order.id}`,
                                `মোবাইল কপি হয়েছে: ${order.customerPhone}`
                              )
                            }
                            title="COPY MOBILE NUMBER"
                            className="shrink-0 w-5.5 h-5.5 rounded-[3px] bg-white hover:bg-[#ECFDF5] border border-[#CBD5E1] hover:border-[#10B981] text-[#475569] hover:text-[#047857] flex items-center justify-center cursor-pointer transition-colors"
                          >
                            {copiedToken === `ph-${order.id}` ? (
                              <Check className="w-3 h-3 text-[#059669]" strokeWidth={2.8} />
                            ) : (
                              <Copy className="w-3 h-3" strokeWidth={2.2} />
                            )}
                          </button>
                        </div>

                        <div className="flex items-start gap-1.5 leading-snug">
                          <div
                            title={fullAddressText}
                            className="min-w-0 text-[12px] font-medium text-[#1E293B] normal-case leading-[1.28] line-clamp-2"
                          >
                            <span className="text-[11px] font-extrabold text-[#0F172A] mr-1">
                              ADDRESS:
                            </span>
                            <span>{fullAddressText}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              void copyText(
                                fullAddressText,
                                `addr-${order.id}`,
                                'ঠিকানা কপি হয়েছে'
                              )
                            }
                            title="COPY ADDRESS"
                            className="shrink-0 mt-0.5 w-5.5 h-5.5 rounded-[3px] bg-white hover:bg-[#ECFDF5] border border-[#CBD5E1] hover:border-[#10B981] text-[#475569] hover:text-[#047857] flex items-center justify-center cursor-pointer transition-colors"
                          >
                            {copiedToken === `addr-${order.id}` ? (
                              <Check className="w-3 h-3 text-[#059669]" strokeWidth={2.8} />
                            ) : (
                              <Copy className="w-3 h-3" strokeWidth={2.2} />
                            )}
                          </button>
                        </div>

                        <div className="pt-0.5 flex items-center gap-1.5 flex-wrap leading-none">
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-[3px] bg-white border border-[#94A3B8] text-[11px] font-bold text-[#0F172A] tabular-nums tracking-tight leading-none">
                            {order.id}
                          </span>
                          {isNewOrder && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[3px] bg-[#DC2626] text-white text-[9.5px] font-bold tracking-wide uppercase leading-none">
                              <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping" />
                              NEW
                            </span>
                          )}
                          <span className="text-[11px] font-bold text-[#0F172A] tabular-nums leading-none">
                            {formatOrderTimestamp(order.createdAt)}
                          </span>
                        </div>
                      </div>
                    </td>

                    {/* 2. LARGE CRISP PRODUCT PHOTO + BALANCED DETAILS */}
                    <td className="py-1.5 px-2 align-middle font-sans">
                      <div className="space-y-1.5">
                        {order.items.flatMap((item, itemIdx) => {
                          const rawQty = Math.max(1, Math.floor(Number(item.quantity) || 1));
                          const renderCount = Math.min(rawQty, 20);
                          const overflowCount = rawQty - renderCount;
                          const postId = getItemPostId(item);
                          const { src: itemImgSrc, fallbackSrc: itemImgFallback } =
                            resolveOrderItemImages(item);
                          const rows = Array.from({ length: renderCount }, (_, pieceIdx) => {
                            const skuCopyToken = `sku-${order.id}-${itemIdx}-${pieceIdx}`;
                            const sizeCopyToken = `size-${order.id}-${itemIdx}-${pieceIdx}`;
                            const qtyCopyToken = `qty-${order.id}-${itemIdx}-${pieceIdx}`;
                            const postCopyToken = `post-${order.id}-${itemIdx}-${pieceIdx}`;
                            return (
                              <div
                                key={`${item.sku}-${itemIdx}-pcs-${pieceIdx}`}
                                className="flex items-stretch gap-2.5"
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPreviewImage({
                                      src: itemImgSrc,
                                      fallbackSrc: itemImgFallback,
                                      name: item.name,
                                      sku: item.sku,
                                    })
                                  }
                                  title="বড় করে ছবি দেখতে ক্লিক করুন"
                                  className="w-[88px] h-[88px] shrink-0 border border-[#CBD5E1] hover:border-[#007562] bg-white overflow-hidden rounded-[5px] shadow-xs flex items-center justify-center cursor-zoom-in transition-all group"
                                >
                                  <SafeImage
                                    src={itemImgSrc}
                                    fallbackSrc={itemImgFallback}
                                    alt={item.name}
                                    eager={idx < 10}
                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                                  />
                                </button>
                                <div className="min-w-0 flex-1 min-h-[88px] py-0.5 flex flex-col justify-between gap-1 leading-none">
                                  <div
                                    title={item.name}
                                    className="text-[13.5px] font-bold text-[#0F172A] line-clamp-2 max-w-[260px] leading-[1.28] normal-case"
                                  >
                                    {item.name}
                                  </div>

                                  <div className="flex flex-wrap items-center gap-1.5">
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
                                      className="inline-flex items-center gap-1 px-2 py-1 bg-[#ECFDF5] hover:bg-[#D1FAE5] border border-[#10B981]/80 text-[#047857] text-[11.5px] font-bold tabular-nums rounded-[4px] cursor-pointer transition-colors max-w-[205px]"
                                    >
                                      <span className="font-semibold text-[#065F46]">SKU:</span>
                                      <span className="truncate">{item.sku}</span>
                                      {copiedToken === skuCopyToken ? (
                                        <Check
                                          className="w-3 h-3 text-[#059669] shrink-0"
                                          strokeWidth={2.8}
                                        />
                                      ) : (
                                        <Copy className="w-3 h-3 shrink-0" strokeWidth={2.2} />
                                      )}
                                    </button>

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
                                        title="COPY POST ID"
                                        className="inline-flex items-center gap-1 px-2 py-1 bg-[#EFF6FF] hover:bg-[#DBEAFE] border border-[#60A5FA]/80 text-[#1D4ED8] text-[11.5px] font-bold tabular-nums rounded-[4px] cursor-pointer transition-colors max-w-[205px]"
                                      >
                                        <span className="font-semibold text-[#1E3A8A]">POST:</span>
                                        <span className="truncate">{postId}</span>
                                        {copiedToken === postCopyToken ? (
                                          <Check
                                            className="w-3 h-3 text-[#059669] shrink-0"
                                            strokeWidth={2.8}
                                          />
                                        ) : (
                                          <Copy className="w-3 h-3 shrink-0" strokeWidth={2.2} />
                                        )}
                                      </button>
                                    )}
                                  </div>

                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {item.variant && (
                                      <div className="inline-flex items-center gap-1.5 pl-2 pr-0.5 py-0.5 bg-white border border-[#CBD5E1] rounded-[4px] text-[11.5px]">
                                        <span className="font-semibold text-[#64748B]">SIZE:</span>
                                        <span className="font-bold text-[#0F172A]">
                                          {item.variant}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            void copyText(
                                              item.variant || '',
                                              sizeCopyToken,
                                              `সাইজ কপি হয়েছে: ${item.variant}`
                                            )
                                          }
                                          title="COPY SIZE"
                                          className="w-5 h-5 rounded-[3px] bg-[#F8FAFC] hover:bg-[#ECFDF5] border border-[#E2E8F0] hover:border-[#10B981] text-[#475569] hover:text-[#047857] flex items-center justify-center cursor-pointer transition-colors"
                                        >
                                          {copiedToken === sizeCopyToken ? (
                                            <Check
                                              className="w-2.5 h-2.5 text-[#059669]"
                                              strokeWidth={2.8}
                                            />
                                          ) : (
                                            <Copy className="w-2.5 h-2.5" strokeWidth={2.2} />
                                          )}
                                        </button>
                                      </div>
                                    )}

                                    <div className="inline-flex items-center gap-1.5 pl-2 pr-0.5 py-0.5 bg-white border border-[#CBD5E1] rounded-[4px] text-[11.5px] tabular-nums">
                                      <span className="font-semibold text-[#64748B]">
                                        {rawQty > 1 ? `PCS ${pieceIdx + 1}/${rawQty}` : 'QTY:'}
                                      </span>
                                      {rawQty <= 1 && (
                                        <span className="font-bold text-[#0F172A]">{rawQty}</span>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void copyText(
                                            String(rawQty),
                                            qtyCopyToken,
                                            `QTY কপি হয়েছে: ${rawQty}`
                                          )
                                        }
                                        title="COPY QTY"
                                        className="w-5 h-5 rounded-[3px] bg-[#F8FAFC] hover:bg-[#ECFDF5] border border-[#E2E8F0] hover:border-[#10B981] text-[#475569] hover:text-[#047857] flex items-center justify-center cursor-pointer transition-colors"
                                      >
                                        {copiedToken === qtyCopyToken ? (
                                          <Check
                                            className="w-2.5 h-2.5 text-[#059669]"
                                            strokeWidth={2.8}
                                          />
                                        ) : (
                                          <Copy className="w-2.5 h-2.5" strokeWidth={2.2} />
                                        )}
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            );
                          });
                          if (overflowCount > 0) {
                            rows.push(
                              <div
                                key={`${item.sku}-${itemIdx}-overflow`}
                                className="text-[10px] font-bold text-[#B45309] bg-[#FEF3C7] border border-[#F59E0B]/70 px-1.5 py-0.5 rounded-[3px] inline-block"
                              >
                                +{overflowCount} MORE PCS ({item.sku})
                              </div>
                            );
                          }
                          return rows;
                        })}
                      </div>
                    </td>

                    {/* 3. COMPACT 2x2 CONTACT & QUICK ACTION ICON GRID */}
                    <td className="py-1.5 px-1.5 align-middle">
                      <div className="grid grid-cols-2 gap-1 w-fit mx-auto">
                        <a
                          href={`tel:${sanitizePhoneForLink(order.customerPhone)}`}
                          title="CALL CUSTOMER"
                          className="w-6.5 h-6.5 rounded-[3px] bg-[#2563EB] hover:bg-[#1D4ED8] text-white flex items-center justify-center transition-colors shadow-2xs"
                        >
                          <Phone className="w-3.5 h-3.5 fill-white" strokeWidth={2} />
                        </a>
                        <button
                          type="button"
                          onClick={() => openEditModal(order)}
                          title="EDIT CUSTOMER / NOTE"
                          className="w-6.5 h-6.5 rounded-[3px] bg-[#0D9488] hover:bg-[#0F766E] text-white flex items-center justify-center cursor-pointer transition-colors shadow-2xs"
                        >
                          <PencilLine className="w-3.5 h-3.5" strokeWidth={2.3} />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setHoveredQr(null);
                            setQrModalOrder(order);
                          }}
                          onMouseEnter={(e) => openQrPreview(order, e.currentTarget)}
                          onMouseLeave={() => setHoveredQr(null)}
                          onFocus={(e) => openQrPreview(order, e.currentTarget)}
                          onBlur={() => setHoveredQr(null)}
                          title="বড় QR Code দেখতে ক্লিক করুন (মোবাইলে স্ক্যান করলেই কল নম্বর আসবে)"
                          className="w-6.5 h-6.5 rounded-[3px] bg-[#0F172A] hover:bg-[#1E293B] text-white flex items-center justify-center cursor-pointer transition-colors shadow-2xs"
                        >
                          <QrCode className="w-3.5 h-3.5" strokeWidth={2.3} />
                        </button>
                        <a
                          href={`https://wa.me/${sanitizePhoneForWhatsApp(order.customerPhone)}?text=${encodeURIComponent(
                            `HELLO ${order.customerName}, WE ARE CONTACTING YOU REGARDING YOUR ORDER ${order.id} (TOTAL ${formatBDT(order.total)}).`
                          )}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="WHATSAPP MESSAGE"
                          className="w-6.5 h-6.5 rounded-[3px] bg-[#25D366] hover:bg-[#1EBE5D] text-white flex items-center justify-center transition-colors shadow-2xs"
                        >
                          <WhatsAppLogo className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </td>

                    {/* 4. PAYMENT BADGE */}
                    <td className="py-1.5 px-1.5 text-center align-middle font-sans">
                      <div className="inline-flex flex-col items-center gap-0.5">
                        <span className="inline-block px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wide border border-[#0F172A] bg-white rounded-[3px] text-[#0F172A] leading-none">
                          {order.paymentMethod}
                        </span>
                        <span className="text-[10px] font-semibold text-[#64748B] uppercase leading-tight">
                          {order.status}
                        </span>
                        {order.paymentSenderNumber && (
                          <span
                            className={`text-[10.5px] font-semibold tabular-nums border px-1.5 py-px rounded-[3px] leading-tight whitespace-nowrap ${
                              order.paymentMethod === 'nagad'
                                ? 'text-[#9A3412] bg-orange-50 border-[#FDBA74]'
                                : 'text-[#9D174D] bg-pink-50 border-[#F9A8D4]'
                            }`}
                          >
                            {order.paymentSenderNumber}
                          </span>
                        )}
                        {order.transactionId && (
                          <span className="text-[10.5px] font-semibold tabular-nums text-[#334155] bg-white border border-[#CBD5E1] px-1.5 py-px rounded-[3px] leading-tight whitespace-nowrap">
                            {order.transactionId}
                          </span>
                        )}
                      </div>
                    </td>

                    {/* 5. PRICE / DELIVERY / TOTAL */}
                    <td className="py-1.5 px-2 align-middle font-sans">
                      <div className="text-[12px] space-y-0.5 tabular-nums w-[124px] leading-tight">
                        <div className="flex justify-between text-[#475569] font-semibold">
                          <span>PRICE:</span>
                          <span className="font-bold text-[#0F172A]">
                            {formatBDT(order.subtotal)}
                          </span>
                        </div>
                        <div className="flex justify-between text-[#475569] font-semibold">
                          <span>DELIVERY:</span>
                          <span className="font-bold text-[#0F172A]">
                            {order.deliveryCharge === 0
                              ? 'FREE'
                              : formatBDT(order.deliveryCharge)}
                          </span>
                        </div>
                        <div className="flex justify-between pt-0.5 border-t border-[#CBD5E1] text-[14px] font-extrabold text-[#C2410C]">
                          <span>TOTAL:</span>
                          <span>{formatBDT(order.total)}</span>
                        </div>
                      </div>
                    </td>

                    {/* 6. STATUS DROPDOWN */}
                    <td className="py-1.5 px-1.5 text-center align-middle font-sans">
                      <select
                        value={order.status}
                        onChange={(e) => {
                          const nextStatus = e.target.value as OrderStatus;
                          updateOrderStatus(order.id, nextStatus, authToken);
                          const targetLabel =
                            nextStatus === 'Pending'
                              ? 'NEW ORDERS'
                              : nextStatus.toUpperCase();
                          onToast?.(`অর্ডার ${order.id} → ${targetLabel} ঘরে চলে গেছে!`);
                        }}
                        aria-label="ORDER STATUS"
                        className={`px-2 py-1 text-[11px] font-bold tracking-wide border rounded-[3px] cursor-pointer focus:outline-none ${STATUS_SELECT_STYLE[order.status]}`}
                      >
                        <option value="Pending">PENDING</option>
                        <option value="Processing">PROCESSING</option>
                        <option value="Delivered">DELIVERED</option>
                        <option value="Canceled">CANCELED</option>
                      </select>
                    </td>

                    {/* 7. ACTION BUTTONS (Invoice / Edit / Delete + Details Popup) */}
                    <td className="py-1.5 px-2 align-middle">
                      <div className="flex flex-col items-end gap-1">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => onOpenInvoice(order)}
                            title="PRINT INVOICE / PDF"
                            className="w-7 h-7 border border-[#F59E0B] bg-[#FFFBEB] hover:bg-[#F59E0B] text-[#B45309] hover:text-white rounded-[3px] flex items-center justify-center cursor-pointer transition-colors"
                          >
                            <FileText className="w-3.5 h-3.5" strokeWidth={2.2} />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(order)}
                            title="EDIT ORDER"
                            className="w-7 h-7 border border-[#3B82F6] bg-[#EFF6FF] hover:bg-[#2563EB] text-[#1D4ED8] hover:text-white rounded-[3px] flex items-center justify-center cursor-pointer transition-colors"
                          >
                            <Edit3 className="w-3.5 h-3.5" strokeWidth={2.2} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingOrder(order)}
                            title="DELETE ORDER"
                            className="w-7 h-7 border border-[#EF4444] bg-[#FEF2F2] hover:bg-[#DC2626] text-[#B91C1C] hover:text-white rounded-[3px] flex items-center justify-center cursor-pointer transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" strokeWidth={2.2} />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => setDetailsOrder(order)}
                          title="VIEW & COPY FULL ORDER DETAILS"
                          className="w-[92px] h-6 inline-flex items-center justify-center gap-1 bg-[#0B3D2E] hover:bg-[#007562] text-white text-[10.5px] font-extrabold rounded-[3px] cursor-pointer transition-colors"
                        >
                          <Eye className="w-3 h-3" strokeWidth={2.3} />
                          <span>DETAILS</span>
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
                      {p.name} — {p.sku} ({formatBDT(getDiscountedPrice(p.price, p.discountPercent, p.salePrice))})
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
                  onChange={(e) => {
                    const nextAddress = e.target.value;
                    const detected = detectDeliveryAreaFromText(nextAddress);
                    setManualForm((f) => ({
                      ...f,
                      address: nextAddress,
                      ...(detected ? { deliveryArea: detected } : {}),
                    }));
                  }}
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
      {hoveredQr && (() => {
        const cleanPhone = sanitizePhoneForLink(hoveredQr.order.customerPhone);
        const qrValue = cleanPhone
          ? `tel:${cleanPhone}`
          : hoveredQr.order.customerPhone.trim() || hoveredQr.order.id;
        return (
          <div
            className="fixed z-[90] w-[220px] bg-white border-2 border-[#0F172A] rounded-md shadow-2xl p-3 text-center pointer-events-none"
            style={{ left: hoveredQr.left, top: hoveredQr.top }}
          >
            <div className="bg-white p-1.5 rounded-xs border border-gray-200 inline-flex items-center justify-center">
              <QRCodeSVG
                value={qrValue}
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
              {hoveredQr.order.customerPhone || 'N/A'}
            </div>
            <div className="normal-case text-[10px] font-bold text-[#64748B] mt-1">
              ক্লিক করলে বড় হবে · স্ক্যান করলেই কল নম্বর আসবে
            </div>
          </div>
        );
      })()}

      {/* Full-Size Scannable Phone QR Code Modal (Click QR icon) */}
      {qrModalOrder && (() => {
        const cleanPhone = sanitizePhoneForLink(qrModalOrder.customerPhone);
        const qrValue = cleanPhone
          ? `tel:${cleanPhone}`
          : qrModalOrder.customerPhone.trim() || qrModalOrder.id;
        return (
          <div
            className="fixed inset-0 z-[95] bg-black/75 sm:backdrop-blur-[2px] flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label={`Phone QR Code for ${qrModalOrder.customerName}`}
            onClick={() => setQrModalOrder(null)}
          >
            <div
              className="w-full max-w-sm bg-white border-2 border-[#0F172A] rounded-md shadow-2xl overflow-hidden text-center"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="bg-[#0F172A] text-white px-4 py-3 flex items-center justify-between gap-2">
                <div className="text-left min-w-0">
                  <div className="text-sm font-black truncate">
                    {qrModalOrder.customerName}
                  </div>
                  <div className="text-[11px] font-semibold text-slate-300 normal-case">
                    মোবাইল ক্যামেরায় স্ক্যান করলেই নম্বর ফোনে চলে আসবে
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setQrModalOrder(null)}
                  aria-label="Close QR modal"
                  className="w-8 h-8 rounded-full bg-white/15 hover:bg-[#DC2626] text-white flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                >
                  <X className="w-4 h-4" strokeWidth={2.5} />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <div className="bg-white p-3 rounded-sm border-2 border-[#0F172A] inline-flex items-center justify-center shadow-sm">
                  <QRCodeSVG
                    value={qrValue}
                    size={240}
                    level="M"
                    bgColor="#FFFFFF"
                    fgColor="#000000"
                  />
                </div>

                <div className="space-y-1">
                  <div className="font-mono text-2xl font-black text-[#007562] tracking-wide">
                    {qrModalOrder.customerPhone || 'N/A'}
                  </div>
                  {!cleanPhone && (
                    <div className="text-[11px] font-bold text-[#B45309] normal-case">
                      সঠিক মোবাইল নম্বর দেওয়া হলে স্ক্যান করলেই সরাসরি কল আসবে
                    </div>
                  )}
                  <div className="text-xs font-mono font-bold text-gray-500">
                    ORDER ID: {qrModalOrder.id}
                  </div>
                </div>

                <div className="flex items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      void copyText(
                        qrModalOrder.customerPhone,
                        `qrmodal-${qrModalOrder.id}`,
                        `মোবাইল কপি হয়েছে: ${qrModalOrder.customerPhone}`
                      )
                    }
                    className="flex-1 h-10 bg-[#F1F5F9] hover:bg-[#E2E8F0] border border-[#64748B] text-[#0F172A] rounded-xs text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {copiedToken === `qrmodal-${qrModalOrder.id}` ? (
                      <>
                        <Check className="w-4 h-4 text-[#059669]" strokeWidth={3} />
                        <span>কপি হয়েছে</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" strokeWidth={2.3} />
                        <span>নম্বর কপি করুন</span>
                      </>
                    )}
                  </button>
                  {cleanPhone && (
                    <a
                      href={`tel:${cleanPhone}`}
                      className="flex-1 h-10 bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-xs text-xs font-black inline-flex items-center justify-center gap-1.5"
                    >
                      <Phone className="w-4 h-4 fill-white" />
                      <span>CALL NOW</span>
                    </a>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Full-Size Product Image Lightbox Preview */}
      {previewImage && (
        <div
          className="fixed inset-0 z-[95] bg-black/80 sm:backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={previewImage.name}
          onClick={() => setPreviewImage(null)}
        >
          <div
            className="relative max-w-lg w-full bg-white border-2 border-[#0F172A] rounded-md shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setPreviewImage(null)}
              aria-label="Close image preview"
              className="absolute top-3 right-3 z-10 w-9 h-9 rounded-full bg-[#0F172A]/85 hover:bg-[#DC2626] text-white flex items-center justify-center cursor-pointer shadow-md"
            >
              <X className="w-5 h-5" strokeWidth={2.5} />
            </button>
            <div className="bg-[#F8FAFC] flex items-center justify-center max-h-[72vh] overflow-hidden">
              <SafeImage
                src={previewImage.src}
                fallbackSrc={previewImage.fallbackSrc}
                alt={previewImage.name}
                eager
                className="w-full h-full max-h-[72vh] object-contain"
              />
            </div>
            <div className="px-4 py-3 border-t border-gray-200 bg-white flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-black text-[#000000] truncate">
                  {previewImage.name}
                </div>
                <div className="text-xs font-mono font-black text-[#047857] mt-0.5">
                  SKU: {previewImage.sku}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewImage(null)}
                className="px-3.5 py-1.5 bg-[#0F172A] hover:bg-[#1E293B] text-white text-xs font-black rounded-xs cursor-pointer shrink-0"
              >
                CLOSE
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Order Details & Quick Copy Popup Modal */}
      {detailsOrder && (() => {
        const dOrder = detailsOrder;
        const fullAddress = [dOrder.address, dOrder.city].filter(Boolean).join(', ');
        const cleanTel = sanitizePhoneForLink(dOrder.customerPhone);
        const waPhone = sanitizePhoneForWhatsApp(dOrder.customerPhone);
        const summaryLines = [
          `Order ID: ${dOrder.id}`,
          `Name: ${dOrder.customerName}`,
          `Mobile: ${dOrder.customerPhone}`,
          `Address: ${fullAddress}`,
          `Products: ${dOrder.items.map((it) => `${it.name}${it.variant ? ` [${it.variant}]` : ''} (SKU: ${it.sku}) x${it.quantity}`).join(' | ')}`,
          `Total: ${formatBDT(dOrder.total)}`,
          dOrder.note ? `Note: ${dOrder.note}` : '',
        ].filter(Boolean).join('\n');

        return (
          <div
            className="fixed inset-0 z-[90] bg-black/65 sm:backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label={`Order details ${dOrder.id}`}
            onClick={() => setDetailsOrder(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-xl max-h-[92vh] bg-white border-2 border-[#0B3D2E] rounded-md shadow-2xl flex flex-col overflow-hidden font-sans"
            >
              {/* Header */}
              <div className="bg-[#0B3D2E] text-white px-4 py-3 flex items-center justify-between gap-2 shrink-0">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-black tracking-wide tabular-nums">
                      {dOrder.id}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void copyText(dOrder.id, `md-id-${dOrder.id}`, `ORDER ID কপি হয়েছে: ${dOrder.id}`)
                      }
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[3px] bg-white/15 hover:bg-white/25 text-[10.5px] font-bold cursor-pointer"
                    >
                      {copiedToken === `md-id-${dOrder.id}` ? (
                        <Check className="w-3 h-3 text-[#6EE7B7]" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>{copiedToken === `md-id-${dOrder.id}` ? 'COPIED' : 'COPY ID'}</span>
                    </button>
                    <span
                      className={`px-2 py-0.5 rounded-[3px] text-[10px] font-extrabold uppercase border ${STATUS_SELECT_STYLE[dOrder.status]}`}
                    >
                      {dOrder.status}
                    </span>
                  </div>
                  <div className="text-[11px] font-semibold text-white/80 tabular-nums mt-0.5">
                    {formatOrderTimestamp(dOrder.createdAt)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailsOrder(null)}
                  aria-label="Close details"
                  className="w-8 h-8 rounded-[3px] bg-white/15 hover:bg-[#DC2626] text-white flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                >
                  <X className="w-4.5 h-4.5" strokeWidth={2.5} />
                </button>
              </div>

              {/* Scrollable Body */}
              <div className="p-4 space-y-3 overflow-y-auto overscroll-contain flex-1">
                {/* 1. Product Photo + Large Copyable SKU / POST / SIZE / QTY Cards at TOP */}
                <div className="bg-[#F8FAFC] border border-[#CBD5E1] rounded-sm p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#CBD5E1]">
                    <span className="text-[11px] font-black text-[#0F172A] tracking-wide">
                      ORDERED PRODUCTS ({dOrder.items.reduce((s, i) => s + Math.max(1, i.quantity || 1), 0)} PCS)
                    </span>
                  </div>
                  <div className="space-y-3">
                    {dOrder.items.map((item, iIdx) => {
                      const postId = getItemPostId(item);
                      const productFields = [
                        {
                          label: 'SKU',
                          value: item.sku,
                          token: `md-sku-${dOrder.id}-${iIdx}`,
                          toast: `SKU কপি হয়েছে: ${item.sku}`,
                        },
                        ...(postId
                          ? [
                              {
                                label: 'POST ID',
                                value: postId,
                                token: `md-post-${dOrder.id}-${iIdx}`,
                                toast: `POST ID কপি হয়েছে: ${postId}`,
                              },
                            ]
                          : []),
                        ...(item.variant
                          ? [
                              {
                                label: 'SIZE',
                                value: item.variant,
                                token: `md-var-${dOrder.id}-${iIdx}`,
                                toast: `সাইজ কপি হয়েছে: ${item.variant}`,
                              },
                            ]
                          : []),
                        {
                          label: 'QUANTITY',
                          value: String(item.quantity),
                          token: `md-qty-${dOrder.id}-${iIdx}`,
                          toast: `পরিমাণ কপি হয়েছে: ${item.quantity}`,
                        },
                      ];

                      const { src: detailImgSrc, fallbackSrc: detailImgFallback } =
                        resolveOrderItemImages(item);
                      return (
                        <div
                          key={`md-item-${dOrder.id}-${item.sku}-${iIdx}`}
                          className="space-y-2"
                        >
                          {/* Big Prominent Product Photo + Title */}
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewImage({
                                  src: detailImgSrc,
                                  fallbackSrc: detailImgFallback,
                                  name: item.name,
                                  sku: item.sku,
                                })
                              }
                              title="বড় করে ছবি দেখতে ক্লিক করুন"
                              className="w-24 h-24 sm:w-28 sm:h-28 shrink-0 border border-[#CBD5E1] hover:border-[#007562] rounded-[5px] overflow-hidden bg-white shadow-xs cursor-zoom-in"
                            >
                              <SafeImage
                                src={detailImgSrc}
                                fallbackSrc={detailImgFallback}
                                alt={item.name}
                                eager
                                className="w-full h-full object-cover"
                              />
                            </button>
                            <div className="min-w-0 flex-1">
                              <div className="text-[14px] sm:text-[15px] font-extrabold text-[#0F172A] leading-snug normal-case break-words">
                                {item.name}
                              </div>
                              <div className="text-xs font-bold text-[#059669] tabular-nums mt-1">
                                {formatBDT(item.price)}
                              </div>
                            </div>
                          </div>

                          {/* Large Copyable SKU / POST ID / SIZE / QUANTITY Cards (matching Name/Mobile/Address style) */}
                          <div className="space-y-1.5">
                            {productFields.map((pf) => (
                              <div
                                key={pf.token}
                                className="bg-white border border-[#CBD5E1] rounded-[3px] px-2.5 py-2 flex items-center justify-between gap-2"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="text-[10px] font-extrabold text-[#475569] leading-none mb-1">
                                    {pf.label}
                                  </div>
                                  <div className="text-[13px] font-bold text-[#0F172A] tabular-nums break-words normal-case leading-snug">
                                    {pf.value}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => void copyText(pf.value, pf.token, pf.toast)}
                                  className="shrink-0 inline-flex items-center gap-1 px-2 py-1 bg-[#ECFDF5] hover:bg-[#059669] border border-[#10B981] text-[#047857] hover:text-white rounded-[3px] text-[10.5px] font-extrabold cursor-pointer transition-colors"
                                >
                                  {copiedToken === pf.token ? (
                                    <>
                                      <Check className="w-3 h-3" strokeWidth={2.8} />
                                      <span>COPIED</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3 h-3" strokeWidth={2.3} />
                                      <span>COPY</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Customer Info Box with Easy Individual Copy Buttons */}
                <div className="bg-[#ECFDF5] border border-[#10B981]/60 rounded-sm p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#10B981]/30">
                    <span className="text-[11px] font-black text-[#065F46] tracking-wide">
                      CUSTOMER INFORMATION
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void copyText(summaryLines, `md-all-${dOrder.id}`, 'সব কাস্টমার ডাটা কপি হয়েছে!')
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#0B3D2E] hover:bg-[#007562] text-white rounded-[3px] text-[10.5px] font-extrabold cursor-pointer transition-colors"
                    >
                      {copiedToken === `md-all-${dOrder.id}` ? (
                        <>
                          <Check className="w-3 h-3 text-[#6EE7B7]" />
                          <span>COPIED ALL!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>COPY ALL DATA</span>
                        </>
                      )}
                    </button>
                  </div>

                  {[
                    {
                      label: 'NAME',
                      value: dOrder.customerName,
                      token: `md-name-${dOrder.id}`,
                      toast: `নাম কপি হয়েছে: ${dOrder.customerName}`,
                      mono: false,
                    },
                    {
                      label: 'MOBILE',
                      value: dOrder.customerPhone,
                      token: `md-ph-${dOrder.id}`,
                      toast: `মোবাইল কপি হয়েছে: ${dOrder.customerPhone}`,
                      mono: true,
                    },
                    {
                      label: 'ADDRESS',
                      value: fullAddress,
                      token: `md-addr-${dOrder.id}`,
                      toast: 'ঠিকানা কপি হয়েছে',
                      mono: false,
                    },
                    ...(dOrder.city
                      ? [
                          {
                            label: 'CITY / DISTRICT',
                            value: dOrder.city,
                            token: `md-city-${dOrder.id}`,
                            toast: `জেলা কপি হয়েছে: ${dOrder.city}`,
                            mono: false,
                          },
                        ]
                      : []),
                    ...(dOrder.note
                      ? [
                          {
                            label: 'NOTE',
                            value: dOrder.note,
                            token: `md-note-${dOrder.id}`,
                            toast: 'নোট কপি হয়েছে',
                            mono: false,
                          },
                        ]
                      : []),
                  ].map((field) => (
                    <div
                      key={field.label}
                      className="bg-white border border-[#CBD5E1] rounded-[3px] px-2.5 py-2 flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-[10px] font-extrabold text-[#475569] leading-none mb-1">
                          {field.label}
                        </div>
                        <div
                          className={`text-[13px] text-[#0F172A] break-words normal-case leading-snug ${
                            field.mono ? 'font-bold tabular-nums' : 'font-bold'
                          }`}
                        >
                          {field.value}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void copyText(field.value, field.token, field.toast)}
                        className="shrink-0 inline-flex items-center gap-1 px-2 py-1 bg-[#ECFDF5] hover:bg-[#059669] border border-[#10B981] text-[#047857] hover:text-white rounded-[3px] text-[10.5px] font-extrabold cursor-pointer transition-colors"
                      >
                        {copiedToken === field.token ? (
                          <>
                            <Check className="w-3 h-3" strokeWidth={2.8} />
                            <span>COPIED</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" strokeWidth={2.3} />
                            <span>COPY</span>
                          </>
                        )}
                      </button>
                    </div>
                  ))}

                  {/* Quick Call & WhatsApp Buttons */}
                  <div className="flex items-center gap-2 pt-0.5">
                    {cleanTel && (
                      <a
                        href={`tel:${cleanTel}`}
                        className="flex-1 h-9 bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-[3px] text-[11px] font-extrabold inline-flex items-center justify-center gap-1.5"
                      >
                        <Phone className="w-3.5 h-3.5 fill-white" />
                        <span>CALL CUSTOMER</span>
                      </a>
                    )}
                    {waPhone && (
                      <a
                        href={`https://wa.me/${waPhone}?text=${encodeURIComponent(
                          `HELLO ${dOrder.customerName}, WE ARE CONTACTING YOU REGARDING YOUR ORDER ${dOrder.id} (TOTAL ${formatBDT(dOrder.total)}).`
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 h-9 bg-[#25D366] hover:bg-[#1EBE5D] text-white rounded-[3px] text-[11px] font-extrabold inline-flex items-center justify-center gap-1.5"
                      >
                        <WhatsAppLogo className="w-3.5 h-3.5" />
                        <span>WHATSAPP</span>
                      </a>
                    )}
                  </div>
                </div>

                {/* 3. Amount Summary */}
                <div className="bg-white border border-[#CBD5E1] rounded-sm p-3 text-xs space-y-1 tabular-nums">
                  <div className="flex justify-between font-semibold text-[#475569]">
                    <span>PRICE</span>
                    <span className="font-bold text-[#0F172A]">{formatBDT(dOrder.subtotal)}</span>
                  </div>
                  {dOrder.discountAmount > 0 && (
                    <div className="flex justify-between font-semibold text-[#059669]">
                      <span>DISCOUNT</span>
                      <span className="font-bold">−{formatBDT(dOrder.discountAmount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-semibold text-[#475569]">
                    <span>DELIVERY</span>
                    <span className="font-bold text-[#0F172A]">
                      {dOrder.deliveryCharge === 0 ? 'FREE' : formatBDT(dOrder.deliveryCharge)}
                    </span>
                  </div>
                  <div className="flex justify-between pt-1.5 border-t border-[#CBD5E1] text-sm font-black text-[#C2410C]">
                    <span>TOTAL</span>
                    <span>{formatBDT(dOrder.total)}</span>
                  </div>
                </div>
              </div>

              {/* Footer Actions */}
              <div className="px-4 py-2.5 border-t border-[#CBD5E1] bg-[#F8FAFC] flex flex-wrap items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    onOpenInvoice(dOrder);
                    setDetailsOrder(null);
                  }}
                  className="px-3 py-1.5 bg-[#FFFBEB] hover:bg-[#F59E0B] border border-[#F59E0B] text-[#B45309] hover:text-white rounded-[3px] text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>INVOICE</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    openEditModal(dOrder);
                    setDetailsOrder(null);
                  }}
                  className="px-3 py-1.5 bg-[#EFF6FF] hover:bg-[#2563EB] border border-[#3B82F6] text-[#1D4ED8] hover:text-white rounded-[3px] text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>EDIT</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDetailsOrder(null)}
                  className="px-4 py-1.5 bg-[#0F172A] hover:bg-[#1E293B] text-white rounded-[3px] text-[11px] font-extrabold cursor-pointer"
                >
                  CLOSE
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
