import React, { useState } from 'react';
import type { ClassifiedBucket, SaveResult } from '../../shared/types.js';
import {
  initTidy, renameBucket, toggleBucket, moveSong, toSaveGroups, type TidyState,
} from '../state/tidy.js';

export function TidyAndSave(
  { classified, onDone }: { classified: ClassifiedBucket[]; onDone: () => void },
): React.JSX.Element {
  const [state, setState] = useState<TidyState>(() => initTidy(classified));
  const [results, setResults] = useState<SaveResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bucketIds = state.map((b) => b.id);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      setResults(await window.api.savePlaylists(toSaveGroups(state)));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (results) {
    return (
      <div>
        <h2>Done</h2>
        <ul>
          {results.map((r) => (
            <li key={r.name}>
              {r.error ? `Failed "${r.name}": ${r.error}` : `Created "${r.name}" - ${r.added} songs`}
            </li>
          ))}
        </ul>
        <button onClick={onDone}>Back to library</button>
      </div>
    );
  }

  return (
    <div>
      <h2>Review genre groups</h2>
      {error && <p role="alert">{error}</p>}
      {state.map((b) => (
        <section key={b.id}>
          <label>
            <input type="checkbox" checked={b.included} onChange={() => setState(toggleBucket(state, b.id))} />
            <input
              aria-label={`name ${b.id}`}
              value={b.name}
              onChange={(e) => setState(renameBucket(state, b.id, e.target.value))}
            />
            ({b.songs.length})
          </label>
          <ul>
            {b.songs.map((s) => (
              <li key={s.id}>
                {s.title} - {s.artist}{' '}
                <select
                  aria-label={`move ${s.title}`}
                  value={b.id}
                  onChange={(e) => setState(moveSong(state, s.id, b.id, e.target.value))}
                >
                  {bucketIds.map((id) => <option key={id} value={id}>{id}</option>)}
                </select>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <button disabled={busy} onClick={save}>Save</button>
    </div>
  );
}
