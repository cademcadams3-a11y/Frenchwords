/**
 * Crash reports and logs for French 1000 Speed, sent to Sentry (project french1000-speed).
 *
 * What's sent: errors with their stack traces, and a few short app logs (for example "voice
 * failed to load"). What isn't: audio, what the voice check heard, words, scores, IP addresses,
 * cookies or URL details. Errors that happen offline wait on the phone (IndexedDB) and are sent
 * once it's back online, so reporting never gets in the way of playing.
 *
 * Reports are only sent from the published site, not from local builds or tests.
 * The DSN is public by design (it only allows sending events); it comes from VITE_SENTRY_DSN.
 */
import * as Sentry from '@sentry/browser';

const dsn = import.meta.env.VITE_SENTRY_DSN as string | undefined;
const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);

export const sentryOn = !!dsn && !local;

/** Options for the offline queue (the SDK's types don't list them on transportOptions). */
const offlineQueue = { flushAtStartup: true } as Sentry.BrowserOptions['transportOptions'];

if (sentryOn) {
  Sentry.init({
    dsn,
    release: `french1000-speed@${__APP_VERSION__}`,
    environment: import.meta.env.PROD ? 'production' : 'development',
    // Hold events while offline and send them when the phone reconnects.
    transport: Sentry.makeBrowserOfflineTransport(Sentry.makeFetchTransport),
    transportOptions: offlineQueue,
    // Collect nothing that identifies the player.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    },
    // Console lines include what the voice check heard: keep them out of reports.
    integrations: (defaults) => defaults.filter((i) => i.name !== 'Console'),
  });
}

/** A short app log (no words, transcripts or scores in the attributes). */
export function logWarn(message: string, attrs: Record<string, string | number | boolean> = {}): void {
  if (sentryOn) Sentry.logger.warn(message, attrs);
}

/** Report a caught error that the game recovered from. */
export function reportError(err: unknown, where: string): void {
  if (sentryOn) Sentry.captureException(err, { tags: { where } });
}
