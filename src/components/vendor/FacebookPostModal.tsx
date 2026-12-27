import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
  Share2,
  Sparkles,
  X,
} from 'lucide-react';
import type { LandingPageConfig, Product, SiteSettings } from '../../types';
import { getAdminAuthBearerToken } from '../../utils/adminAuthToken';
import { formatBDT } from '../../utils/formatters';
import { isBackendUnavailable, readJsonSafe } from '../../utils/http';
import { getLandingPageUrl } from '../../utils/scaledStore';
import { SafeImage } from '../common/SafeImage';

interface FacebookPostModalProps {
  open: boolean;
  landingPage: LandingPageConfig | null;
  product?: Product;
  settings: SiteSettings;
  authToken: string | null;
  onClose: () => void;
}

export function FacebookPostModal({
  open,
  landingPage,
  product,
  settings,
  authToken,
  onClose,
}: FacebookPostModalProps) {
  const [postText, setPostText] = useState('');
  const [headline, setHeadline] = useState('');
  const [hashtags, setHashtags] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const imageUrl = (landingPage?.mainImage || product?.image || '').trim();
  const liveUrl = landingPage ? getLandingPageUrl(landingPage.slug) : '';

  const generatePost = async () => {
    if (!landingPage) return;
    setLoading(true);
    setError('');
    try {
      const token = await getAdminAuthBearerToken(authToken);
      const res = await fetch('/api/admin/generate-facebook-post', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          product: {
            name: product?.name || landingPage.headline,
            category: landingPage.relatedCategory || product?.category || '',
            sku: product?.sku || '',
            material: product?.material || '',
            origin: product?.origin || '',
            description: product?.description || landingPage.subheadline,
            variants: product?.variants || [],
            regularPrice: landingPage.regularPrice || product?.price || 0,
            offerPrice: landingPage.offerPrice || product?.price || 0,
            badgeText: landingPage.badgeText,
            highlights: landingPage.highlights || [],
          },
          store: {
            siteName: settings.siteName,
            phone: settings.phone,
            whatsapp: settings.whatsapp,
            dhakaDeliveryCharge: settings.dhakaDeliveryCharge,
            outsideDeliveryCharge: settings.outsideDeliveryCharge,
            freeDeliveryThreshold: settings.freeDeliveryThreshold,
            liveUrl,
          },
        }),
      });
      const parsed = await readJsonSafe<{
        headline?: string;
        postText?: string;
        hashtags?: string;
        error?: string;
      }>(res);
      if (isBackendUnavailable(parsed)) {
        throw new Error('লাইভ সার্ভারে AI পোস্ট API পাওয়া যায়নি।');
      }
      if (!parsed.ok || !parsed.data) {
        throw new Error(parsed.error || parsed.data?.error || 'AI POST GENERATION FAILED.');
      }
      setHeadline(parsed.data.headline || landingPage.headline);
      setPostText(parsed.data.postText || '');
      setHashtags(parsed.data.hashtags || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate Facebook post.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && landingPage) {
      setPostText('');
      setHeadline(landingPage.headline);
      setHashtags('');
      setError('');
      setCopied(false);
      void generatePost();
    }
  }, [open, landingPage?.id]);

  if (!open || !landingPage) return null;

  const fullCaption = [postText.trim(), hashtags.trim()].filter(Boolean).join('\n\n');

  const handleCopyCaption = async () => {
    if (!fullCaption) return;
    try {
      await navigator.clipboard.writeText(fullCaption);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleCopyLink = async () => {
    if (!liveUrl) return;
    try {
      await navigator.clipboard.writeText(liveUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleDownloadImage = async () => {
    if (!imageUrl) return;
    setDownloading(true);
    try {
      const filename = `${(landingPage.slug || 'facebook-post').replace(/[^a-z0-9-]+/gi, '-')}.png`;
      if (imageUrl.startsWith('data:')) {
        const a = document.createElement('a');
        a.href = imageUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        return;
      }
      const res = await fetch(imageUrl);
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 1500);
    } catch {
      // Fallback: open direct link
      const a = document.createElement('a');
      a.href = imageUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-3 sm:p-4 bg-[#0B1E40]/70 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Facebook Post Generator"
    >
      <div className="w-full max-w-3xl bg-white border-2 border-[#1877F2] rounded-sm shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="bg-[#1877F2] text-white px-4 py-2.5 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Share2 className="w-4 h-4 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-black leading-none truncate">
                FACEBOOK POST — AUTO READY
              </h2>
              <p className="text-[10.5px] font-semibold text-white/85 truncate mt-0.5 normal-case">
                {landingPage.headline} · {formatBDT(landingPage.offerPrice)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Facebook Post modal"
            className="w-7 h-7 bg-white/15 hover:bg-white/25 rounded-xs flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-3 sm:p-4 overflow-y-auto grid grid-cols-1 md:grid-cols-12 gap-4">
          {/* Left: Product Image + Download */}
          <div className="md:col-span-5 space-y-2.5">
            <div className="aspect-square w-full border border-gray-300 rounded-xs bg-white overflow-hidden">
              {imageUrl ? (
                <SafeImage
                  src={imageUrl}
                  alt={landingPage.headline}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-xs font-bold text-gray-400">
                  NO IMAGE
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => void handleDownloadImage()}
              disabled={!imageUrl || downloading}
              className="w-full h-9 bg-[#007562] hover:bg-[#005C4D] disabled:opacity-60 text-white text-xs font-black rounded-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>{downloading ? 'DOWNLOADING...' : 'DOWNLOAD IMAGE'}</span>
            </button>

            <div className="p-2 border border-gray-200 bg-gray-50 rounded-xs space-y-1.5">
              <div className="text-[10px] font-extrabold text-gray-500">LIVE LANDING PAGE LINK</div>
              <div className="text-[10.5px] font-mono font-bold text-[#007562] break-all normal-case">
                {liveUrl}
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleCopyLink()}
                  className="flex-1 h-7 bg-white border border-gray-300 hover:border-[#007562] text-[10.5px] font-extrabold inline-flex items-center justify-center gap-1 rounded-xs cursor-pointer"
                >
                  {copiedLink ? <Check className="w-3 h-3 text-[#007562]" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedLink ? 'COPIED' : 'COPY LINK'}</span>
                </button>
                <a
                  href={liveUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-7 px-2.5 bg-white border border-gray-300 hover:border-[#1877F2] text-[10.5px] font-extrabold inline-flex items-center justify-center gap-1 rounded-xs"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>OPEN</span>
                </a>
              </div>
            </div>
          </div>

          {/* Right: Gemini AI Generated Facebook Caption */}
          <div className="md:col-span-7 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-black text-[#0B1E40]">
                <Sparkles className="w-3.5 h-3.5 text-[#1877F2]" />
                <span>READY FACEBOOK CAPTION</span>
              </div>
              <button
                type="button"
                onClick={() => void generatePost()}
                disabled={loading}
                className="h-7 px-2.5 border border-[#1877F2] text-[#1877F2] hover:bg-[#1877F2] hover:text-white text-[10.5px] font-extrabold rounded-xs inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
                <span>{loading ? 'GENERATING...' : 'REGENERATE'}</span>
              </button>
            </div>

            {error && (
              <div className="p-2.5 bg-red-50 border border-red-300 text-red-700 text-xs font-bold rounded-xs normal-case">
                {error}
              </div>
            )}

            <div className="space-y-1">
              <label className="text-[10.5px] font-extrabold text-gray-600">POST HEADLINE</label>
              <input
                type="text"
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                className="w-full h-8 px-2.5 border border-gray-300 rounded-xs text-xs font-bold normal-case focus:border-[#1877F2] focus:outline-none"
              />
            </div>

            <div className="space-y-1 flex-1 flex flex-col">
              <label className="text-[10.5px] font-extrabold text-gray-600">
                DESCRIPTION &amp; ORDER DETAILS (EDITABLE)
              </label>
              <textarea
                value={loading ? 'Generating high-converting Facebook post...' : postText}
                onChange={(e) => setPostText(e.target.value)}
                rows={10}
                disabled={loading}
                className="w-full flex-1 min-h-[210px] p-2.5 border border-gray-300 rounded-xs text-xs font-semibold leading-relaxed normal-case focus:border-[#1877F2] focus:outline-none resize-none"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10.5px] font-extrabold text-gray-600">HASHTAGS</label>
              <input
                type="text"
                value={hashtags}
                onChange={(e) => setHashtags(e.target.value)}
                placeholder="#SSSmartDelivery #CashOnDelivery #OnlineShoppingBD"
                className="w-full h-8 px-2.5 border border-gray-300 rounded-xs text-xs font-semibold text-[#1877F2] normal-case focus:border-[#1877F2] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleCopyCaption()}
                disabled={!fullCaption || loading}
                className="flex-1 h-9 bg-[#1877F2] hover:bg-[#1465D1] disabled:opacity-60 text-white text-xs font-black rounded-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copied ? 'CAPTION COPIED!' : 'COPY FULL FACEBOOK POST'}</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="h-9 px-4 border border-gray-300 bg-white hover:bg-gray-100 text-xs font-extrabold rounded-xs cursor-pointer"
              >
                CLOSE
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
