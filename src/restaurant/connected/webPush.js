/**
 * Background Web Push was investigated and is not enabled.
 *
 * The standard path is the W3C Push API plus a service worker and VAPID
 * application-server keys. The browser then receives messages from its own
 * push service while the page is closed.
 *
 * Limits that apply here:
 * - iOS and iPadOS only deliver web push to an installed home-screen web app.
 * - Chrome and Firefox on desktop can push on localhost, which is a secure
 *   context, but still need a push server. This demo does not add one.
 * - A service worker cannot set an Authorization header on EventSource.
 *   Foreground updates use the existing authenticated /events stream, with
 *   inbox replay for reconnect. That is not background push.
 * - No paid push vendor is configured.
 */
export const WEB_PUSH_STATUS = Object.freeze({
  enabled: false,
  standard: "Push API + VAPID",
  foreground: "authenticated /events stream and inbox replay",
  reason: "Background Web Push needs an installed PWA on Apple devices and a push server this local demo does not run.",
});
