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

function matchesKey(key: ArrayBuffer | null, expected: Uint8Array) {
  return key && key.byteLength === expected.byteLength && new Uint8Array(key).every((byte, i) => byte === expected[i]);
}

async function subscribe(publicKey: string): Promise<PushSubscription> {
  await navigator.serviceWorker.register('/reminder-worker.js');
  const { pushManager } = await navigator.serviceWorker.ready;
  const applicationServerKey = decodeKey(publicKey);
  const existing = await pushManager.getSubscription();
  if (existing) {
    if (matchesKey(existing.options.applicationServerKey, applicationServerKey)) return existing;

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

function remindersAvailable(settings: ReminderSettings) {
  return settings.enabled || (settings.publicKey && supportsPush());
}

function ReminderButton({ enabled, busy, toggle }: { enabled: boolean; busy: boolean; toggle: () => void }) {
  return (
    <div className="actions">
      <button type="button" disabled={busy} onClick={toggle}>
        {enabled ? 'Disable reminders' : 'Enable reminders'}
      </button>
    </div>
  );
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

  async function enable(publicKey: string | null) {
    if (!publicKey) return;
    if (await Notification.requestPermission() !== 'granted') {
      setError('Allow notifications for Home in Chrome to enable reminders.');
      return;
    }
    const subscription = await subscribe(publicKey);
    await setReminderSubscription(subscription.endpoint);
    setSettings({ publicKey, enabled: true });
  }

  async function disable(current: ReminderSettings) {
    await setReminderSubscription(null);
    setSettings({ ...current, enabled: false });
    await unsubscribe().catch(() => setError('Reminders are off in Home. Chrome couldn’t remove its subscription.'));
  }

  async function toggle(settings: ReminderSettings) {
    if (busy) return;
    setBusy(true);
    setError('');

    try {
      if (settings.enabled) await disable(settings);
      else await enable(settings.publicKey);
    } catch {
      setError('Home couldn’t update reminders. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {settings && remindersAvailable(settings) && (
        <ReminderButton enabled={settings.enabled} busy={busy} toggle={() => { void toggle(settings); }} />
      )}
      {error && <p role="alert" className="error">{error}</p>}
    </>
  );
}
