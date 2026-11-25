import { useEffect, useState } from 'react';
import type { ReminderSettings } from '../domain/reminders.ts';
import { getReminderSettings, setReminderSubscription } from './api.ts';

function supportsPush() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

function decodeKey(publicKey: string): Uint8Array<ArrayBuffer> {
  const base64 = publicKey.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), character => character.charCodeAt(0));
}

async function subscribe(publicKey: string): Promise<PushSubscription> {
  await navigator.serviceWorker.register('/reminder-worker.js');
  const { pushManager } = await navigator.serviceWorker.ready;
  const applicationServerKey = decodeKey(publicKey);
  const existing = await pushManager.getSubscription();
  if (existing) {
    const key = existing.options.applicationServerKey;
    if (key && new Uint8Array(key).every((byte, i) => byte === applicationServerKey[i]) &&
        key.byteLength === applicationServerKey.byteLength) return existing;

    await existing.unsubscribe();
  }

  return pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
}

async function unsubscribe() {
  if (!supportsPush()) return;
  const worker = await navigator.serviceWorker.getRegistration();
  const subscription = await worker?.pushManager.getSubscription();
  await subscription?.unsubscribe();
}

export function ReminderControls() {
  const [settings, setSettings] = useState<ReminderSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    void getReminderSettings(controller.signal)
      .then(setSettings)
      .catch(() => {
        if (!controller.signal.aborted) setError('Home couldn’t load your reminder settings.');
      });
    return () => controller.abort();
  }, []);

  async function toggle() {
    if (!settings || busy) return;
    setBusy(true);
    setError('');

    try {
      if (settings.enabled) {
        await setReminderSubscription(null);
        setSettings({ ...settings, enabled: false });
        await unsubscribe().catch(() => setError('Reminders are off in Home. Chrome couldn’t remove its subscription.'));
      } else if (settings.publicKey) {
        if (await Notification.requestPermission() !== 'granted') {
          setError('Allow notifications for Home in Chrome to enable reminders.');
          return;
        }
        const subscription = await subscribe(settings.publicKey);
        await setReminderSubscription(subscription.endpoint);
        setSettings({ ...settings, enabled: true });
      }
    } catch {
      setError('Home couldn’t update reminders. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const available = settings?.enabled || (settings?.publicKey && supportsPush());
  return (
    <>
      {available && (
        <div className="actions">
          <button type="button" disabled={busy} onClick={() => { void toggle(); }}>
            {settings?.enabled ? 'Disable reminders' : 'Enable reminders'}
          </button>
        </div>
      )}
      {error && <p role="alert" className="error">{error}</p>}
    </>
  );
}
