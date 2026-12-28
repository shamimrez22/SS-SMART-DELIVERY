import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Globe, Send, X } from 'lucide-react';
import type { Product, SiteSettings } from '../../types';
import { getDiscountedPrice } from '../../utils/formatters';
import { isBackendUnavailable, readJsonSafe } from '../../utils/http';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface AIChatBotProps {
  products: Product[];
  settings: SiteSettings;
}

export function AIChatBot({ products, settings }: AIChatBotProps) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: 'assistant',
      content: `আসসালামু আলাইকুম! ${settings.siteName}-এ আপনাকে স্বাগতম। যেকোনো পণ্য, দাম, সাইজ বা ডেলিভারি চার্জ সম্পর্কে বাংলা, ইংরেজি বা Banglish-এ জিজ্ঞাসা করুন।`,
    },
  ]);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, open]);

  const getInstantFaqReply = (raw: string): string | null => {
    const q = raw.toLowerCase();
    if (/(delivery|delivary|shipping|charge|ডেলিভারি|চার্জ|ভাড়া)/.test(q) && /(koto|charge|কত|ফি|খরচ|price|dam)/.test(q)) {
      return `ঢাকার ভেতরে ডেলিভারি চার্জ ৳${settings.dhakaDeliveryCharge}, ঢাকার বাইরে ৳${settings.outsideDeliveryCharge}। ৳${settings.freeDeliveryThreshold} বা তার বেশি অর্ডারে ডেলিভারি সম্পূর্ণ ফ্রি!`;
    }
    if (/(order|অর্ডার)/.test(q) && /(kivabe|how|korbo|কিভাবে|করবো|নিয়ম)/.test(q)) {
      return `খুবই সহজ! পছন্দের পণ্যে গিয়ে "অর্ডার করুন" বাটনে ক্লিক করে আপনার নাম, ফোন নম্বর ও ঠিকানা দিলেই ক্যাশ অন ডেলিভারিতে অর্ডার কনফার্ম হয়ে যাবে।`;
    }
    if (/(phone|number|call|contact|whatsapp|ফোন|নম্বর|কল|যোগাযোগ)/.test(q)) {
      return `আমাদের সাথে সরাসরি কথা বলতে বা হোয়াটসঅ্যাপ করতে কল করুন: ${settings.phone}। আমরা প্রতিদিন সকাল ৮টা থেকে রাত ১০টা পর্যন্ত সার্ভিস দেই।`;
    }
    return null;
  };

  const sendMessage = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || loading) return;

    setMessages((prev) => [...prev, { role: 'user', content: text }]);
    setInput('');

    // Instant <5ms Bengali reply for common delivery / order / contact questions
    const instant = getInstantFaqReply(text);
    if (instant) {
      setMessages((prev) => [...prev, { role: 'assistant', content: instant }]);
      return;
    }

    setLoading(true);
    try {
      const compactCatalog = products.slice(0, 30).map((p) => ({
        sku: p.sku,
        name: p.name,
        price: getDiscountedPrice(p.price, p.discountPercent, p.salePrice),
        stock: p.stock,
      }));

      const res = await fetch('/api/ai-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          history: messages.slice(-4),
          storeInfo: {
            siteName: settings.siteName,
            phone: settings.phone,
            dhakaDeliveryCharge: settings.dhakaDeliveryCharge,
            outsideDeliveryCharge: settings.outsideDeliveryCharge,
            freeDeliveryThreshold: settings.freeDeliveryThreshold,
          },
          catalog: compactCatalog,
        }),
      });
      const parsed = await readJsonSafe<{ reply?: string; error?: string }>(res);
      if (isBackendUnavailable(parsed)) {
        throw new Error('লাইভ সার্ভারে সাপোর্ট চ্যাট API এখন চালু নেই। অনুগ্রহ করে সরাসরি WhatsApp বা ফোনে যোগাযোগ করুন।');
      }
      if (!parsed.ok || !parsed.data?.reply) {
        throw new Error(parsed.error || parsed.data?.error || 'এই মুহূর্তে উত্তর পাওয়া যায়নি। আবার চেষ্টা করুন।');
      }
      setMessages((prev) => [...prev, { role: 'assistant', content: parsed.data!.reply! }]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: err instanceof Error ? err.message : 'সংযোগে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।',
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    await sendMessage(input);
  };

  return (
    <div className="fixed bottom-4 right-4 z-40 no-print">
      {open ? (
        <div className="w-[calc(100vw-2rem)] sm:w-96 h-[470px] max-h-[76vh] bg-white border border-gray-200 rounded-md shadow-2xl flex flex-col overflow-hidden">
          <div className="px-4 py-3 bg-[#F26522] text-white flex items-center justify-between">
            <div>
              <div className="text-sm font-bold leading-tight">LIVE SUPPORT · {settings.siteName}</div>
              <div className="text-[11px] text-white/90 normal-case">অনলাইন শপিং অ্যাসিস্ট্যান্ট (বাংলা / English / Banglish)</div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close chat"
              className="w-7 h-7 rounded-sm hover:bg-black/15 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 bg-[#F8F9FA] normal-case">
            {messages.map((msg, idx) => (
              <div
                key={idx}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] px-3 py-2 text-xs sm:text-sm rounded-md leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-[#0B1E40] text-white'
                      : 'bg-white text-gray-800 border border-gray-200'
                  }`}
                >
                  {msg.content}
                </div>
              </div>
            ))}
            {loading && (
              <div className="text-xs text-gray-500 font-semibold">উত্তর লিখছি...</div>
            )}
            <div ref={endRef} />
          </div>

          <div className="px-2.5 py-1.5 bg-white border-t border-gray-100 flex items-center gap-1.5 overflow-x-auto no-scrollbar normal-case">
            {['ডেলিভারি চার্জ কত?', 'অর্ডার করবো কিভাবে?', 'ফোন নম্বর দিন'].map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => void sendMessage(chip)}
                className="px-2.5 py-1 rounded-full bg-orange-50 hover:bg-orange-100 border border-orange-200 text-[#C2410C] text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer"
              >
                {chip}
              </button>
            ))}
          </div>

          <form onSubmit={handleSend} className="p-2.5 bg-white border-t border-gray-200 flex gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="বাংলা, English বা Banglish-এ লিখুন..."
              className="normal-case flex-1 h-9 px-3 bg-gray-50 border border-gray-300 rounded-sm text-xs sm:text-sm focus:border-[#F26522] focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              aria-label="Send"
              className="w-9 h-9 bg-[#F26522] text-white rounded-sm flex items-center justify-center hover:bg-[#D95316] disabled:opacity-50 cursor-pointer"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#F26522] hover:bg-[#D95316] text-white font-bold text-xs tracking-wide uppercase rounded-xs shadow-lg transition-colors cursor-pointer"
        >
          <span className="w-2 h-2 rounded-full bg-white" />
          <Globe className="w-3.5 h-3.5" />
          <span>LIVE SUPPORT</span>
        </button>
      )}
    </div>
  );
}
