import React, { useCallback, useEffect, useRef, useState } from 'react';

const LABEL: Record<string, string> = {
  pending: 'Scan the QR code with your NetEase mobile app',
  scanned: 'Scanned - confirm on your phone',
  confirmed: 'Logged in!',
  expired: 'QR code expired',
};

export function Login({
  onLoggedIn,
  pollIntervalMs = 2000,
}: {
  onLoggedIn: () => void;
  pollIntervalMs?: number;
}): React.JSX.Element {
  const [img, setImg] = useState('');
  const [status, setStatus] = useState<string>('pending');
  const [error, setError] = useState<string | null>(null);
  const [generation, setGeneration] = useState(0);
  const qrId = useRef<string>('');
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const onLoggedInRef = useRef(onLoggedIn);
  const inFlight = useRef(false);
  const done = useRef(false);

  onLoggedInRef.current = onLoggedIn;

  const start = useCallback(async () => {
    setError(null);
    const { qrId: id, qrImageDataUrl } = await window.api.getLoginQr();
    qrId.current = id;
    setImg(qrImageDataUrl);
    setStatus('pending');
    setGeneration((g) => g + 1);
  }, []);

  useEffect(() => { start(); }, [start]);

  useEffect(() => {
    timer.current = setInterval(async () => {
      if (!qrId.current || inFlight.current || done.current) return;
      inFlight.current = true;
      try {
        const res = await window.api.pollLoginStatus(qrId.current);
        setError(null);
        setStatus(res.status);
        if (res.status === 'confirmed') {
          if (timer.current) clearInterval(timer.current);
          if (!done.current) {
            done.current = true;
            onLoggedInRef.current();
          }
        }
        if (res.status === 'expired' && timer.current) clearInterval(timer.current);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        inFlight.current = false;
      }
    }, pollIntervalMs);
    return () => { if (timer.current) clearInterval(timer.current); };
  }, [generation, pollIntervalMs]);

  return (
    <div>
      <h2>Log in to NetEase</h2>
      {img && <img src={img} alt="NetEase login QR code" width={220} height={220} />}
      <p>{LABEL[status] ?? status}</p>
      {error && <p role="alert">Login check failed - retrying ({error})</p>}
      {status === 'expired' && <button onClick={start}>Refresh QR</button>}
    </div>
  );
}
