export interface OptimizeOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
  /** Maximum length of the resulting data URL so Firestore/server sync never drops large photos */
  maxDataUrlLength?: number;
  /** Center-crop any aspect ratio (portrait, landscape, huge 4K) into a crisp square frame */
  fitSquare?: boolean;
  /** Background fill color when flattening transparent PNGs */
  backgroundColor?: string;
  /** Preserve transparency (WebP/PNG alpha channel) — ideal for logos and favicons */
  preserveAlpha?: boolean;
}

let webpSupportedCache: boolean | null = null;

function supportsWebP(): boolean {
  if (webpSupportedCache !== null) return webpSupportedCache;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    webpSupportedCache = canvas.toDataURL('image/webp').startsWith('data:image/webp');
  } catch {
    webpSupportedCache = false;
  }
  return webpSupportedCache;
}

function renderAndCompress(
  img: HTMLImageElement,
  targetW: number,
  targetH: number,
  initialQuality: number,
  maxDataUrlLength: number,
  fitSquare: boolean,
  backgroundColor: string,
  preserveAlpha: boolean
): string {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  const mime = preserveAlpha
    ? supportsWebP()
      ? 'image/webp'
      : 'image/png'
    : supportsWebP()
      ? 'image/webp'
      : 'image/jpeg';

  let width = targetW;
  let height = targetH;
  let best = '';

  for (let pass = 0; pass < 4; pass += 1) {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) break;
    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (preserveAlpha) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    } else {
      ctx.fillStyle = backgroundColor;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    if (fitSquare) {
      const side = Math.min(srcW, srcH);
      const sx = Math.round((srcW - side) / 2);
      const sy = Math.round((srcH - side) / 2);
      ctx.drawImage(img, sx, sy, side, side, 0, 0, canvas.width, canvas.height);
    } else {
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    }

    let q = initialQuality;
    const steps = mime === 'image/png' ? 1 : 5;
    for (let step = 0; step < steps; step += 1) {
      const candidate = mime === 'image/png' ? canvas.toDataURL('image/png') : canvas.toDataURL(mime, q);
      best = candidate;
      if (candidate.length <= maxDataUrlLength) {
        return candidate;
      }
      q = Math.max(0.42, Number((q - 0.1).toFixed(2)));
    }

    // Still over budget — shrink dimensions by 20% and retry
    width *= 0.8;
    height *= 0.8;
  }

  return best;
}

export async function optimizeImageFile(
  file: File,
  options: OptimizeOptions = {}
): Promise<string> {
  const maxWidth = options.maxWidth ?? 900;
  const maxHeight = options.maxHeight ?? 900;
  const quality = options.quality ?? 0.78;
  const maxDataUrlLength = options.maxDataUrlLength ?? 380_000;
  const fitSquare = options.fitSquare ?? false;
  const backgroundColor = options.backgroundColor ?? '#FFFFFF';
  const preserveAlpha = options.preserveAlpha ?? false;

  if (!file.type.startsWith('image/')) {
    throw new Error('PLEASE SELECT AN IMAGE FILE (JPG, PNG, WEBP).');
  }
  if (file.size > 20 * 1024 * 1024) {
    throw new Error('IMAGE SIZE MUST BE UNDER 20 MB.');
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('COULD NOT READ IMAGE FILE.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('COULD NOT LOAD IMAGE.'));
      img.onload = () => {
        const srcW = img.naturalWidth || img.width;
        const srcH = img.naturalHeight || img.height;
        if (!srcW || !srcH) {
          resolve(reader.result as string);
          return;
        }

        const targetSize = Math.min(maxWidth, maxHeight, 900);
        const ratio = Math.min(maxWidth / srcW, maxHeight / srcH, 1);
        const targetW = fitSquare ? targetSize : Math.max(1, Math.round(srcW * ratio));
        const targetH = fitSquare ? targetSize : Math.max(1, Math.round(srcH * ratio));

        const compressed = renderAndCompress(
          img,
          targetW,
          targetH,
          quality,
          maxDataUrlLength,
          fitSquare,
          backgroundColor,
          preserveAlpha
        );
        resolve(compressed || (reader.result as string));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}
