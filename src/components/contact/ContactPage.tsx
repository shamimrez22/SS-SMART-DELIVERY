import { useState, type FormEvent } from 'react';
import { CheckCircle2, Mail, MapPin, MessageCircle, Phone } from 'lucide-react';
import type { SiteSettings } from '../../types';
import { trackFbContact } from '../../utils/facebookPixel';
import { sanitizePhoneForLink, sanitizePhoneForWhatsApp } from '../../utils/formatters';
import { buildWhatsAppWelcomeMessage } from '../common/WhatsAppButton';

interface ContactPageProps {
  settings: SiteSettings;
}

export function ContactPage({ settings }: ContactPageProps) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState(false);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !message.trim()) return;
    trackFbContact('ContactForm');
    setSent(true);
    setName('');
    setPhone('');
    setMessage('');
  };

  return (
    <div className="w-full px-3 sm:px-5 lg:px-6 py-4 sm:py-6">
      <div className="mb-8 pb-4 border-b border-gray-200">
        <p className="text-xs font-extrabold text-[#F26522] mb-1">SUPPORT &amp; INQUIRIES</p>
        <h1 className="text-3xl sm:text-4xl font-extrabold text-[#0B1E40]">CONTACT US</h1>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10">
        <div className="lg:col-span-5 space-y-4">
          <p className="text-sm text-gray-600 leading-relaxed">
            REACH OUT DIRECTLY FOR PRODUCT QUESTIONS, WHOLESALE OR CORPORATE GIFT ORDERS, OR CUSTOM WEAVE REQUESTS.
          </p>

          <div className="space-y-3 pt-2">
            {sanitizePhoneForLink(settings.phone || '') && (
              <a
                href={`tel:${sanitizePhoneForLink(settings.phone)}`}
                onClick={() => trackFbContact('Phone')}
                className="flex items-start gap-3.5 bg-white border border-gray-200 rounded-sm p-4 hover:border-[#F26522] transition-colors"
              >
                <Phone className="w-5 h-5 text-[#F26522] mt-0.5 shrink-0" />
                <div>
                  <div className="text-xs font-bold text-gray-500">PHONE NUMBER</div>
                  <div className="font-mono text-sm font-extrabold text-[#0B1E40] mt-0.5">{settings.phone}</div>
                </div>
              </a>
            )}

            {sanitizePhoneForWhatsApp(settings.whatsapp || '') && (
              <a
                href={`https://wa.me/${sanitizePhoneForWhatsApp(settings.whatsapp)}?text=${encodeURIComponent(
                  buildWhatsAppWelcomeMessage(settings.siteName)
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackFbContact('WhatsApp')}
                className="flex items-start gap-3.5 bg-white border border-gray-200 rounded-sm p-4 hover:border-[#25D366] transition-colors"
              >
                <MessageCircle className="w-5 h-5 text-[#25D366] mt-0.5 shrink-0" />
                <div>
                  <div className="text-xs font-bold text-gray-500">WHATSAPP</div>
                  <div className="text-sm font-extrabold text-[#0B1E40] mt-0.5">START DIRECT CHAT</div>
                </div>
              </a>
            )}

            {(settings.email || '').trim() && (
              <a
                href={`mailto:${settings.email.trim()}`}
                onClick={() => trackFbContact('Email')}
                className="flex items-start gap-3.5 bg-white border border-gray-200 rounded-sm p-4 hover:border-[#F26522] transition-colors"
              >
                <Mail className="w-5 h-5 text-[#F26522] mt-0.5 shrink-0" />
                <div>
                  <div className="text-xs font-bold text-gray-500">EMAIL</div>
                  <div className="text-sm font-extrabold text-[#0B1E40] mt-0.5 break-all">{settings.email}</div>
                </div>
              </a>
            )}

            <div className="flex items-start gap-3.5 bg-white border border-gray-200 rounded-sm p-4">
              <MapPin className="w-5 h-5 text-[#F26522] mt-0.5 shrink-0" />
              <div>
                <div className="text-xs font-bold text-gray-500">SHOWROOM &amp; OFFICE</div>
                <div className="text-sm font-bold text-[#0B1E40] mt-0.5 leading-relaxed">
                  {settings.address}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7">
          <form
            onSubmit={handleSubmit}
            className="bg-white border border-gray-200 rounded-sm p-6 sm:p-8 space-y-5 shadow-xs"
          >
            <h2 className="text-xl font-extrabold text-[#0B1E40]">SEND A MESSAGE</h2>

            {sent && (
              <div className="flex items-center gap-2.5 bg-emerald-50 border border-emerald-400 rounded-xs p-3.5 text-xs font-bold text-emerald-800">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>YOUR MESSAGE HAS BEEN RECEIVED. WE WILL RESPOND SHORTLY.</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-[#0B1E40] mb-1">YOUR NAME *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full h-11 px-3 bg-gray-50 border border-gray-300 rounded-xs text-sm focus:border-[#F26522] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#0B1E40] mb-1">PHONE NUMBER</label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  className="w-full h-11 px-3 bg-gray-50 border border-gray-300 rounded-xs text-sm font-mono focus:border-[#F26522] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#0B1E40] mb-1">MESSAGE *</label>
              <textarea
                required
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="WRITE YOUR QUESTION OR ORDER REQUEST..."
                className="w-full px-3 py-2.5 bg-gray-50 border border-gray-300 rounded-xs text-sm focus:border-[#F26522] focus:outline-none resize-none"
              />
            </div>

            <button
              type="submit"
              className="px-6 py-3 bg-[#F26522] text-white rounded-sm font-extrabold text-sm hover:bg-[#D95316] transition-colors cursor-pointer"
            >
              SEND MESSAGE
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
