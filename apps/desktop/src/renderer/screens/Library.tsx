import React from 'react';
import type { ClassifiedBucket } from '../../shared/types.js';

export function Library({ onClassified }: { onClassified: (c: ClassifiedBucket[]) => void }): React.JSX.Element {
  void onClassified;
  return <div />;
}
