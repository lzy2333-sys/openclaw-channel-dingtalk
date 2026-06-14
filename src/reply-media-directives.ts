export interface ExtractedMediaDirectives {
  text: string | undefined;
  mediaUrls: string[];
}

const MEDIA_DIRECTIVE_RE = /^\s*MEDIA:(.+?)\s*$/;

export function extractMediaDirectives(text: string | undefined): ExtractedMediaDirectives {
  if (typeof text !== "string" || text.length === 0) {
    return {
      text,
      mediaUrls: [],
    };
  }

  const lines = text.split(/\r?\n/);
  const mediaUrls: string[] = [];
  const keptLines: string[] = [];

  for (const line of lines) {
    const match = line.match(MEDIA_DIRECTIVE_RE);
    const candidate = match?.[1]?.trim();
    if (candidate) {
      mediaUrls.push(candidate);
      continue;
    }
    keptLines.push(line);
  }

  if (mediaUrls.length === 0) {
    return {
      text,
      mediaUrls,
    };
  }

  const sanitizedText = keptLines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return {
    text: sanitizedText || undefined,
    mediaUrls,
  };
}
