export type Bucket =
  | 'Pop' | 'Rock' | 'Hip-Hop' | 'R&B' | 'Electronic' | 'Folk'
  | 'Jazz' | 'Classical' | 'Metal' | 'Country' | 'Soundtrack' | 'Unclassified';

export const BUCKETS: Bucket[] = [
  'Pop', 'Rock', 'Hip-Hop', 'R&B', 'Electronic', 'Folk',
  'Jazz', 'Classical', 'Metal', 'Country', 'Soundtrack', 'Unclassified',
];

export interface WeightedTag {
  tag: string;
  weight: number;
}

// Raw tag (lowercased) -> canonical bucket. Region folded into broad genres.
// Extend this map freely as classification is refined.
export const TAG_MAP: Record<string, Bucket> = {
  'pop': 'Pop', 'mandopop': 'Pop', 'cantopop': 'Pop', 'c-pop': 'Pop',
  'k-pop': 'Pop', 'j-pop': 'Pop', 'city pop': 'Pop', 'synthpop': 'Pop',
  'rock': 'Rock', 'j-rock': 'Rock', 'alternative rock': 'Rock',
  'indie rock': 'Rock', 'punk': 'Rock', 'shoegaze': 'Rock',
  'hip-hop': 'Hip-Hop', 'hip hop': 'Hip-Hop', 'rap': 'Hip-Hop', 'trap': 'Hip-Hop',
  'r&b': 'R&B', 'rnb': 'R&B', 'soul': 'R&B', 'neo-soul': 'R&B',
  'electronic': 'Electronic', 'edm': 'Electronic', 'house': 'Electronic',
  'techno': 'Electronic', 'synthwave': 'Electronic', 'ambient': 'Electronic',
  'folk': 'Folk', 'indie folk': 'Folk', 'singer-songwriter': 'Folk',
  'jazz': 'Jazz', 'bossa nova': 'Jazz',
  'classical': 'Classical', 'piano': 'Classical', 'orchestral': 'Classical',
  'metal': 'Metal', 'heavy metal': 'Metal', 'metalcore': 'Metal',
  'country': 'Country', 'folk country': 'Country',
  'soundtrack': 'Soundtrack', 'ost': 'Soundtrack', 'anime': 'Soundtrack',
  'video game music': 'Soundtrack', 'score': 'Soundtrack',
};

export function classifyTags(tags: WeightedTag[]): Bucket {
  let best: { bucket: Bucket; weight: number } | null = null;
  for (const { tag, weight } of tags) {
    const bucket = TAG_MAP[tag.trim().toLowerCase()];
    if (!bucket) continue;
    if (!best || weight > best.weight) best = { bucket, weight };
  }
  return best ? best.bucket : 'Unclassified';
}

export function hasUsableTag(tags: WeightedTag[]): boolean {
  return classifyTags(tags) !== 'Unclassified';
}
