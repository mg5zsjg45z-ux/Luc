/**
 * Web permissions the main window's session grants; everything else (webcam,
 * microphone, geolocation, clipboard read, …) is denied.
 *
 * - `notifications`: desktop reminders.
 * - `clipboard-sanitized-write`: `navigator.clipboard.writeText()`, used e.g.
 *   by Ctrl/Cmd+C on a focused task (markdown checklist) and the worklog
 *   export. Without it every such write rejects with NotAllowedError. It only
 *   allows writing sanitized data; reading the clipboard stays denied.
 * - `fullscreen`: the "tela cheia" button of the Caderno and notes
 *   (`element.requestFullscreen()`); denied, it fails silently.
 * - `media` (audio only, top-level page only): voice dictation. Webcam and
 *   screen capture stay denied. See `isAllowedMediaRequest`.
 */
const ALLOWED_PERMISSIONS: ReadonlySet<string> = new Set([
  'notifications',
  'clipboard-sanitized-write',
  'fullscreen',
]);

export const isAllowedSessionPermission = (permission: string): boolean =>
  ALLOWED_PERMISSIONS.has(permission);

interface MediaRequestDetails {
  mediaTypes?: readonly string[];
  mediaType?: string;
  isMainFrame?: boolean;
}

/** Microphone only: audio-only requests from the app's own top-level page. */
export const isAllowedMediaRequest = (
  permission: string,
  details: MediaRequestDetails | undefined,
): boolean => {
  if (permission !== 'media' || !details || details.isMainFrame === false) return false;
  if (details.mediaTypes) {
    return (
      details.mediaTypes.length > 0 && details.mediaTypes.every((t) => t === 'audio')
    );
  }
  return details.mediaType === 'audio';
};
