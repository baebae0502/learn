/** At most this many UTF-8 bytes for the name before the extension (file systems allow 255 for the whole name). */
const NAME_BYTES = 180;
const BYTES = new TextEncoder();

/**
 * A base name every platform accepts: NFC; no `/ \ : * ? " < > |` or control characters; no leading dot (hidden on
 * macOS and Linux) and no trailing dot or space (Windows); not a Windows device name; at most NAME_BYTES bytes, cut at a
 * character boundary. Empty after all that: `fallback`.
 */
export function safeBaseName(raw: string, fallback = 'file'): string {
  let s = raw
    .normalize('NFC')
    .replace(/[/\\:*?"<>|\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+/, '')
    .replace(/[.\s]+$/, '');
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(s)) s = `_${s}`;
  const chars = Array.from(s);
  while (BYTES.encode(chars.join('')).length > NAME_BYTES) chars.pop();
  s = chars.join('').replace(/[.\s]+$/, '');
  return s || fallback;
}
