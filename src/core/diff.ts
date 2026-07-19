export interface PlaylistDiff {
  toAdd: string[];
  toRemove: string[];
}

export function diffPlaylist(current: string[], desired: string[]): PlaylistDiff {
  const currentSet = new Set(current);
  const desiredSet = new Set(desired);
  return {
    toAdd: desired.filter((id) => !currentSet.has(id)),
    toRemove: current.filter((id) => !desiredSet.has(id)),
  };
}
