import { FEEDBACK_IMAGE_CHARS, FEEDBACK_LIMITS, FEEDBACK_PNG, FEEDBACK_TYPES, type FeedbackType } from '@app/specs/feedback.spec';

/** A suggestion only. Bound by UTF-16 length like the input, without cutting a surrogate pair. */
export function feedbackTitle(type: FeedbackType, message: string): string {
  const line = message.trim().split(/[\r\n\u2028\u2029]/, 1)[0]!.replace(/\s+/g, ' ');
  const title = `[${FEEDBACK_TYPES[type].prefix}] ${line}`;
  if (title.length <= FEEDBACK_LIMITS.title) return title;
  return title.slice(0, FEEDBACK_LIMITS.title - 1).replace(/[\ud800-\udbff]$/, '').trimEnd() + '…';
}

/** Exact Markdown shown as text, copied or opened. No tab, account or other implicit context. */
export function feedbackBody(type: FeedbackType, message: string, detail: string, info: string | null): string {
  const parts = [message.trim()];
  if (detail.trim()) parts.push(`### ${FEEDBACK_TYPES[type].detail}`, detail.trim());
  if (info) parts.push('### App details', info);
  return parts.join('\n\n');
}

/** Only the pixels of a user-chosen image survive. No filename, metadata or source URL. */
export async function screenshotPreview(file: File): Promise<string | null> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > FEEDBACK_LIMITS.imageBytes) return null;
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, FEEDBACK_LIMITS.imageSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const png = canvas.toDataURL('image/png');
    return png.startsWith(FEEDBACK_PNG) && png.length <= FEEDBACK_IMAGE_CHARS ? png : null;
  } finally {
    bitmap.close();
  }
}
