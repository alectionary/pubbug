const letters: Record<string, string> = {
  "\u0430": "a",
  "\u0435": "e",
  "\u043E": "o",
  "\u0440": "p",
  "\u0441": "c",
  "\u0445": "x",
  "\u0456": "i",
};

function typography(text: string) {
  return text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s/g, " ");
}

function printedWord(word: string) {
  return word.replace(
    /[\u0430\u0435\u043E\u0440\u0441\u0445\u0456]/u,
    (c) => letters[c] ?? c,
  );
}

export function freshEvidence(files: { text: string }[]) {
  const versions = new Map<number, string>();
  return (_key: string, value: unknown) => {
    if (
      !value ||
      typeof value !== "object" ||
      !("file" in value) ||
      !("quote" in value) ||
      typeof value.file !== "number" ||
      typeof value.quote !== "string"
    )
      return value;
    const text = files[value.file]?.text;
    const quote = value.quote.trim();
    if (!text || quote.length < 5 || text.includes(quote)) return value;
    const key = typography(quote).replace(
      /(?<![\p{L}\p{N}])[A-Za-z]*[\u0430\u0435\u043E\u0440\u0441\u0445\u0456][A-Za-z]*(?![\p{L}\p{N}])/gu,
      (word) => (word.length >= 4 ? printedWord(word) : word),
    );
    let line = versions.get(value.file);
    if (!line) {
      line = typography(text);
      versions.set(value.file, line);
    }
    const start = line.indexOf(key);
    if (start < 0 || line.lastIndexOf(key) !== start) return value;
    const end = start + key.length;
    if (/\d/.test(key[0] ?? "") && /[\d.−+-]/.test(line[start - 1] ?? ""))
      return value;
    if (
      /\d/.test(key.at(-1) ?? "") &&
      /^\d|^\.\d/.test(line.slice(end, end + 2))
    )
      return value;
    return { ...value, quote: text.slice(start, end) };
  };
}
