import React, { useEffect, useMemo, useState } from 'react';
import type { SongRow, ClassifiedBucket } from '../../shared/types.js';

export function Library({ onClassified }: { onClassified: (c: ClassifiedBucket[]) => void }): React.JSX.Element {
  const [songs, setSongs] = useState<SongRow[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    window.api.getLikedSongs()
      .then(setSongs)
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  const shown = useMemo(
    () => songs.filter((s) => (s.title + s.artist).toLowerCase().includes(query.toLowerCase())),
    [songs, query],
  );

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  const organize = async () => {
    setBusy(true);
    setError(null);
    try {
      onClassified(await window.api.classify([...selected]));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <h2>Your liked songs</h2>
      {error && <p role="alert">{error}</p>}
      <input placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
      <button onClick={() => setSelected(new Set(shown.map((s) => s.id)))}>Select all</button>
      <ul>
        {shown.map((s) => (
          <li key={s.id}>
            <label>
              <input
                type="checkbox"
                aria-label={`select ${s.title}`}
                checked={selected.has(s.id)}
                onChange={() => toggle(s.id)}
              />
              <span>{s.title}</span> - {s.artist}
            </label>
          </li>
        ))}
      </ul>
      <button disabled={busy || selected.size === 0} onClick={organize}>
        Organize selected ({selected.size})
      </button>
    </div>
  );
}
