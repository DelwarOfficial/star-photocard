export type TitleToken = Readonly<{ text: string; highlighted: boolean }>;

export function tokenizeTitle(title: string): TitleToken[][] {
  return title.split(/\r?\n/u).map((line) => tokenizeLine(line));
}

function tokenizeLine(line: string): TitleToken[] {
  const hasPair = /\*[^*]+\*/u.test(line);
  if (hasPair) {
    const parts = line.split(/(\*[^*]+\*)/u);
    return parts.filter(Boolean).map((part) => part.startsWith('*') && part.endsWith('*')
      ? { text: part.slice(1, -1), highlighted: true }
      : { text: part, highlighted: false });
  }
  const words = line.match(/\S+|\s+/gu) ?? [];
  const realWords = words.filter((word) => !/^\s+$/u.test(word));
  const start = Math.floor(realWords.length * 0.3);
  const end = Math.floor(realWords.length * 0.7);
  let index = 0;
  return words.map((word) => {
    const whitespace = /^\s+$/u.test(word);
    const highlighted = !whitespace && realWords.length > 3 && index >= start && index <= end;
    if (!whitespace) index += 1;
    return { text: word, highlighted };
  });
}
