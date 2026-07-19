import React, { useEffect, useState } from 'react';
import { Settings } from './screens/Settings.js';
import { Login } from './screens/Login.js';
import { Library } from './screens/Library.js';
import { TidyAndSave } from './screens/TidyAndSave.js';
import type { ClassifiedBucket } from '../shared/types.js';

type Phase = 'login' | 'library' | 'organize';

export function App(): React.JSX.Element {
  const [phase, setPhase] = useState<Phase>('login');
  const [showSettings, setShowSettings] = useState(false);
  const [classified, setClassified] = useState<ClassifiedBucket[]>([]);

  useEffect(() => {
    window.api.getSession().then((s) => { if (s.loggedIn) setPhase('library'); });
  }, []);

  if (showSettings) {
    return (
      <Settings
        onClose={() => setShowSettings(false)}
        onLogout={async () => { setShowSettings(false); setPhase('login'); }}
      />
    );
  }
  return (
    <div>
      <button onClick={() => setShowSettings(true)}>Settings</button>
      {phase === 'login' && <Login onLoggedIn={() => setPhase('library')} />}
      {phase === 'library' && (
        <Library onClassified={(c) => { setClassified(c); setPhase('organize'); }} />
      )}
      {phase === 'organize' && (
        <TidyAndSave classified={classified} onDone={() => setPhase('library')} />
      )}
    </div>
  );
}
