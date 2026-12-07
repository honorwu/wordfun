export type StrokeCharacterData = {
  strokes: string[];
  medians: number[][][];
  radStrokes?: number[];
};

const strokeDataCache = new Map<string, Promise<StrokeCharacterData | null>>();

export const loadStrokeData = (char: string): Promise<StrokeCharacterData | null> => {
  const cached = strokeDataCache.get(char);
  if (cached) return cached;

  const request = (async (): Promise<StrokeCharacterData | null> => {
    const response = await fetch(`/api/strokes/${encodeURIComponent(char)}`);
    if (response.status === 404) return null;
    if (!response.ok) {
      throw new Error(`笔顺加载失败（${response.status}）`);
    }
    const payload = (await response.json()) as Partial<StrokeCharacterData>;
    if (!Array.isArray(payload.strokes) || !Array.isArray(payload.medians)) {
      return null;
    }
    return {
      strokes: payload.strokes,
      medians: payload.medians,
      ...(Array.isArray(payload.radStrokes) ? { radStrokes: payload.radStrokes } : {}),
    };
  })().catch((error) => {
    strokeDataCache.delete(char);
    throw error;
  });

  strokeDataCache.set(char, request);
  return request;
};
