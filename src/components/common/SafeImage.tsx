import { useEffect, useState, type ReactEventHandler } from 'react';
import { Package } from 'lucide-react';
import { isSafeUrl } from '../../utils/formatters';

interface SafeImageProps {
  src: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
  fallbackSrc?: string;
  eager?: boolean;
  priority?: 'high' | 'auto';
  onLoad?: ReactEventHandler<HTMLImageElement>;
}

export function SafeImage({
  src,
  alt,
  className = '',
  fallbackLabel,
  fallbackSrc,
  eager = false,
  priority,
  onLoad,
}: SafeImageProps) {
  const [failedPrimary, setFailedPrimary] = useState(false);
  const [failedFallback, setFailedFallback] = useState(false);

  useEffect(() => {
    setFailedPrimary(false);
    setFailedFallback(false);
  }, [src, fallbackSrc]);

  const primaryValid = isSafeUrl(src) && !failedPrimary;
  const fallbackValid = Boolean(fallbackSrc) && fallbackSrc !== src && isSafeUrl(fallbackSrc) && !failedFallback;
  const activeSrc = primaryValid ? src : fallbackValid ? fallbackSrc! : '';

  if (!activeSrc) {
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

  const effectivePriority: 'high' | 'auto' = priority ?? (eager ? 'high' : 'auto');

  return (
    <img
      src={activeSrc}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      decoding={effectivePriority === 'high' ? 'sync' : 'async'}
      fetchPriority={effectivePriority}
      referrerPolicy="no-referrer"
      onLoad={onLoad}
      onError={() => {
        if (primaryValid) {
          setFailedPrimary(true);
        } else {
          setFailedFallback(true);
        }
      }}
      className={className}
    />
  );
}
