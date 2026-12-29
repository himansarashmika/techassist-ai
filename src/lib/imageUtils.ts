export interface PreparedAttachment {
  name: string;
  mimeType: string;
  base64Data: string;
  dataUrl?: string;
}

function compressImageElement(
  img: HTMLImageElement,
  maxWidth = 1024,
  quality = 0.78
): { base64Data: string; dataUrl: string } {
  const scale = Math.min(1, maxWidth / Math.max(1, img.width));
  const width = Math.round(img.width * scale);
  const height = Math.round(img.height * scale);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize image canvas.');
  }
  ctx.drawImage(img, 0, 0, width, height);

  let q = quality;
  let dataUrl = canvas.toDataURL('image/jpeg', q);
  while (dataUrl.length > 320000 && q > 0.35) {
    q -= 0.1;
    dataUrl = canvas.toDataURL('image/jpeg', q);
  }
  const base64Data = dataUrl.split(',')[1] || '';
  return { base64Data, dataUrl };
}

export async function prepareFileAttachment(file: File): Promise<PreparedAttachment> {
  if (file.type.startsWith('image/')) {
    const rawUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Failed to read image file.'));
      reader.readAsDataURL(file);
    });

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Invalid image format.'));
      el.src = rawUrl;
    });

    const { base64Data, dataUrl } = compressImageElement(img);
    return {
      name: file.name,
      mimeType: 'image/jpeg',
      base64Data,
      dataUrl,
    };
  }

  const base64Data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      resolve(result.includes(',') ? result.split(',')[1] : result);
    };
    reader.onerror = () => reject(new Error('Failed to read uploaded file.'));
    reader.readAsDataURL(file);
  });

  return {
    name: file.name,
    mimeType: file.type || 'text/plain',
    base64Data,
  };
}
