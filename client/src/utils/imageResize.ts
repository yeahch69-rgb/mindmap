const RESIZABLE_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

async function compressImageIfLarge(
  file: File,
  maxDimension: number,
  sizeThresholdBytes: number,
  quality: number
): Promise<File> {
  if (!RESIZABLE_MIME_TYPES.has(file.type.toLowerCase())) {
    return file;
  }

  let bitmap: ImageBitmap | null = null;
  try {
    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(file);
    }
  } catch {
    bitmap = null;
  }

  let width = bitmap?.width || 0;
  let height = bitmap?.height || 0;
  let fallbackImg: HTMLImageElement | null = null;

  if (!bitmap) {
    const objectUrl = URL.createObjectURL(file);
    try {
      fallbackImg = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Image decode failed'));
        img.src = objectUrl;
      });
      width = fallbackImg.naturalWidth;
      height = fallbackImg.naturalHeight;
    } catch {
      return file;
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  const maxSide = Math.max(width, height);
  const needsResize = maxSide > maxDimension || file.size > sizeThresholdBytes;
  if (!needsResize || width === 0 || height === 0) {
    bitmap?.close();
    return file;
  }

  const scale = maxSide > maxDimension ? maxDimension / maxSide : 1;
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap?.close();
    return file;
  }

  ctx.drawImage((bitmap || fallbackImg)!, 0, 0, targetWidth, targetHeight);
  bitmap?.close();

  const outputMime = file.type === 'image/png' && file.size <= sizeThresholdBytes ? 'image/png' : 'image/jpeg';
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((b) => resolve(b), outputMime, outputMime === 'image/png' ? undefined : quality);
  });

  if (!blob || blob.size >= file.size) {
    return file;
  }

  const ext = outputMime === 'image/png' ? '.png' : '.jpg';
  const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
  return new File([blob], `${baseName}${ext}`, {
    type: outputMime,
    lastModified: file.lastModified,
  });
}

export async function prepareUploadFiles(
  files: File[],
  options: { maxDimension?: number; sizeThresholdBytes?: number; quality?: number } = {}
): Promise<File[]> {
  const maxDimension = options.maxDimension ?? 2048;
  const sizeThresholdBytes = options.sizeThresholdBytes ?? 2 * 1024 * 1024;
  const quality = options.quality ?? 0.88;

  return Promise.all(
    files.map((file) =>
      compressImageIfLarge(file, maxDimension, sizeThresholdBytes, quality).catch(() => file)
    )
  );
}
