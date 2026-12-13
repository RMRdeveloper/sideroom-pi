export function addedLinesMissingFrom(
  previous: string | undefined,
  next: string,
): readonly string[] {
  const remaining = countLines(previous);
  const added: string[] = [];

  for (const line of next.split('\n')) {
    const key = line.trim();
    if (key.length === 0) {
      continue;
    }
    const available = remaining.get(key) ?? 0;
    if (available > 0) {
      remaining.set(key, available - 1);
      continue;
    }
    added.push(line);
  }

  return added;
}

function countLines(content: string | undefined): Map<string, number> {
  const counts = new Map<string, number>();
  if (content === undefined) {
    return counts;
  }

  for (const line of content.split('\n')) {
    const key = line.trim();
    if (key.length === 0) {
      continue;
    }
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}
