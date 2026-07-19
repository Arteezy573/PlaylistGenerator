import React, { useEffect, useState } from 'react';

export function Settings(
  { onClose, onLogout }: { onClose: () => void; onLogout: () => void },
): React.JSX.Element {
  const [key, setKey] = useState('');
  const [saved, setSaved] = useState(false);
  useEffect(() => { window.api.getLastfmKey().then((k) => setKey(k ?? '')); }, []);
  return (
    <div>
      <h2>Settings</h2>
      <label>
        Last.fm API key{' '}
        <input value={key} onChange={(e) => setKey(e.target.value)} />
      </label>
      <p>Get a free key at last.fm/api/account/create</p>
      <button onClick={async () => { await window.api.setLastfmKey(key.trim()); setSaved(true); }}>
        Save
      </button>
      {saved && <span> Saved</span>}
      <button onClick={onClose}>Close</button>
      <button onClick={async () => { await window.api.logout(); onLogout(); }}>Log out</button>
    </div>
  );
}
