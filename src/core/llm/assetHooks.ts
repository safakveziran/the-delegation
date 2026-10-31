/**
 * Optional hook that rewrites generated asset content before it is stored.
 *
 * The browser build keeps assets as returned by the provider. The self-hosted
 * server registers a processor that saves them to disk and returns a local
 * URL, so large data URLs and API-key-bearing links never reach the clients.
 */
export type AssetType = 'image' | 'audio' | 'video';
export type AssetPostProcessor = (type: AssetType, content: string) => Promise<string>;

let processor: AssetPostProcessor | null = null;

export function setAssetPostProcessor(fn: AssetPostProcessor | null) {
  processor = fn;
}

export async function postProcessAsset(type: AssetType, content: string): Promise<string> {
  if (!processor || !content) return content;
  return processor(type, content);
}
