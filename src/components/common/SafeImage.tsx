import { useEffect, useState, type ReactEventHandler } from 'react';
import { Package } from 'lucide-react';
import { isSafeUrl } from '../../utils/formatters';

interface SafeImageProps {
  src: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
  eager?: boolean;
  onLoad?: ReactEventHandler<HTMLImageElement>;
}

export function SafeImage({
  src,
  alt,
  className = '',
  fallbackLabel,
  eager = false,
  onLoad,
}: SafeImageProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (failed || !isSafeUrl(src)) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#EBE6DA] text-[#5C554C] p-4 text-center ${className}`}
        role="img"
        aria-label={alt}
      >
        <Package className="w-7 h-7 mb-2 opacity-60" strokeWidth={1.5} />
        <span className="text-xs font-medium leading-snug line-clamp-2">
          {fallbackLabel || alt}
        </span>
      </div>
    );
  }

  const isDataUrl = /^data:image\//i.test((src || '').trim());

  return (
    <img
      src={src}
      alt={alt}
      loading={eager || isDataUrl ? 'eager' : 'lazy'}
      decoding={eager || isDataUrl ? 'sync' : 'async'}
      fetchPriority={eager ? 'high' : 'auto'}
      referrerPolicy="no-referrer"
      onLoad={onLoad}
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
