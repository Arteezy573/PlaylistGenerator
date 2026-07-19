import React from 'react';

export function Login({ onLoggedIn }: { onLoggedIn: () => void }): React.JSX.Element {
  void onLoggedIn;
  return <div />;
}
