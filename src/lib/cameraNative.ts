import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Capacitor } from '@capacitor/core';

export interface CapturedReceipt {
  base64: string;
  mimeType: string;
  previewUrl: string;
  fileHash: string;
  sizeKb: number;
}

export async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Compresses an image File/Blob to maxWidth=1200px WebP (~110KB) for near-$0 storage.
 */
export async function compressReceiptImage(file: Blob): Promise<CapturedReceipt> {
  const bitmap = await createImageBitmap(file);
  const maxWidth = 1200;
  const scale = bitmap.width > maxWidth ? maxWidth / bitmap.width : 1;
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.drawImage(bitmap, 0, 0, width, height);

  const webpBlob: Blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('WebP encoding failed'))),
      'image/webp',
      0.82
    );
  });

  const arrayBuf = await webpBlob.arrayBuffer();
  const fileHash = await computeSha256Hex(arrayBuf);
  const base64 = btoa(
    new Uint8Array(arrayBuf).reduce((acc, byte) => acc + String.fromCharCode(byte), '')
  );

  return {
    base64,
    mimeType: 'image/webp',
    previewUrl: URL.createObjectURL(webpBlob),
    fileHash,
    sizeKb: Math.round(webpBlob.size / 1024),
  };
}

/**
 * Uses Capacitor Camera on native Android, or falls back to file picker on Web.
 */
export async function captureNativeReceipt(): Promise<CapturedReceipt | null> {
  if (Capacitor.isNativePlatform()) {
    const photo = await Camera.getPhoto({
      quality: 85,
      width: 1200,
      resultType: CameraResultType.Base64,
      source: CameraSource.Camera,
    });
    if (!photo.base64String) return null;

    const binary = atob(photo.base64String);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const fileHash = await computeSha256Hex(bytes.buffer);
    const mimeType = `image/${photo.format || 'jpeg'}`;

    return {
      base64: photo.base64String,
      mimeType,
      previewUrl: `data:${mimeType};base64,${photo.base64String}`,
      fileHash,
      sizeKb: Math.round(bytes.byteLength / 1024),
    };
  }
  return null;
}
