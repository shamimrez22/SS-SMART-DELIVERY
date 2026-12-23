export interface OptimizeOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
  /** Center-crop any aspect ratio (portrait, landscape, huge 4K) into a crisp square frame */
  fitSquare?: boolean;
  /** Background fill color when flattening transparent PNGs */
  backgroundColor?: string;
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

export async function optimizeImageFile(
  file: File,
  options: OptimizeOptions = {}
): Promise<string> {
  const maxWidth = options.maxWidth ?? 900;
  const maxHeight = options.maxHeight ?? 900;
  const quality = options.quality ?? 0.78;
  const fitSquare = options.fitSquare ?? false;
  const backgroundColor = options.backgroundColor ?? '#FFFFFF';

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

        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(reader.result as string);
          return;
        }

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        if (fitSquare) {
          const targetSize = Math.min(maxWidth, maxHeight, 900);
          canvas.width = targetSize;
          canvas.height = targetSize;
          ctx.fillStyle = backgroundColor;
          ctx.fillRect(0, 0, targetSize, targetSize);

          // Center-crop source to square so portrait/landscape photos never stretch or distort
          const side = Math.min(srcW, srcH);
          const sx = Math.round((srcW - side) / 2);
          const sy = Math.round((srcH - side) / 2);
          ctx.drawImage(img, sx, sy, side, side, 0, 0, targetSize, targetSize);
        } else {
          const ratio = Math.min(maxWidth / srcW, maxHeight / srcH, 1);
          const width = Math.max(1, Math.round(srcW * ratio));
          const height = Math.max(1, Math.round(srcH * ratio));
          canvas.width = width;
          canvas.height = height;
          ctx.fillStyle = backgroundColor;
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
        }

        const mime = supportsWebP() ? 'image/webp' : 'image/jpeg';
        const compressed = canvas.toDataURL(mime, quality);
        resolve(compressed);
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}
