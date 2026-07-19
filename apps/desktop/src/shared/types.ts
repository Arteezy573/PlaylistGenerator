export interface SongRow { id: string; title: string; artist: string; album?: string }
export interface ClassifiedBucket { bucket: string; songs: SongRow[] }
export interface SaveGroup { name: string; songIds: string[] }
export interface SaveResult { name: string; playlistId?: string; added: number; error?: string }
