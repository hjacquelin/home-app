import { getVapidHeaders } from 'web-push';
import { chromePushOrigin, type ReminderOptions } from './reminders.ts';

const connectFailures = new Set([
  'EAI_AGAIN', 'ENOTFOUND', 'ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT',
]);

function failedBeforeConnecting(error: unknown): boolean {
  if (error instanceof AggregateError) return error.errors.length > 0 && error.errors.every(failedBeforeConnecting);
  return error instanceof Error && 'code' in error && typeof error.code === 'string' &&
    connectFailures.has(error.code);
}

export function configureWebPush(env: NodeJS.ProcessEnv): ReminderOptions | undefined {
  const { HOME_VAPID_SUBJECT: subject, HOME_VAPID_PUBLIC_KEY: publicKey, HOME_VAPID_PRIVATE_KEY: privateKey } = env;
  if (!subject && !publicKey && !privateKey) return undefined;
  if (!subject || !publicKey || !privateKey) {
    throw new Error('Set HOME_VAPID_SUBJECT, HOME_VAPID_PUBLIC_KEY, and HOME_VAPID_PRIVATE_KEY together.');
  }

  const authorize = () => getVapidHeaders(chromePushOrigin, subject, publicKey, privateKey, 'aes128gcm');
  try {
    authorize();
  } catch {
    throw new Error('Check the VAPID contact and key pair configured for Home.');
  }

  return {
    publicKey,
    async send(endpoint, ttlSeconds) {
      const authorization = authorize();
      let response: Response;
      try {
        response = await fetch(endpoint, {
          method: 'POST',
          headers: { ...authorization, TTL: String(ttlSeconds), Urgency: 'high' },
          redirect: 'error',
          signal: AbortSignal.timeout(10_000),
        });
      } catch (error) {
        if (error instanceof TypeError && failedBeforeConnecting(error.cause)) return { kind: 'retry' };
        throw error;
      }

      void response.body?.cancel().catch(() => {});
      if (response.ok) return;
      if (response.status === 404 || response.status === 410) return { kind: 'expired' };
      if (response.status === 429 || response.status === 503) {
        return { kind: 'retry', after: response.headers.get('Retry-After') ?? undefined };
      }
      throw new Error('The push service returned HTTP ' + response.status);
    },
  };
}
