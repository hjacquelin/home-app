import { useEffect, useState } from 'react';
import { getActiveTopic, setTopicActive } from './api.ts';

export function ActiveTopicControl({ topicId }: { topicId: string }) {
  const [selection, setSelection] = useState<{ activeTopicId: string | null }>();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void getActiveTopic(controller.signal)
      .then(setSelection)
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, []);

  const active = selection?.activeTopicId === topicId;

  async function changeSelection() {
    setPending(true);
    setFailed(false);
    try {
      setSelection(await setTopicActive(topicId, !active));
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <button type="button" disabled={!selection || pending} onClick={changeSelection}>
        {active ? 'Clear Active' : 'Make Active'}
      </button>
      {failed && <p className="error" role="alert">Home couldn’t confirm the Active Topic.</p>}
    </>
  );
}
