export function toSpokenText(markdown: string, maxChars = 900): string {
  if (!markdown) return "";

  const text = markdown
    // Remove fenced code blocks completely or replace with natural pause
    .replace(/```[\s\S]*?```/g, " ")
    // Replace inline code backticks with inner text
    .replace(/`([^`]+)`/g, "$1")
    // Convert markdown links [label](url) -> label
    .replace(/\[([^\]]+)\]\((?:https?:\/\/|mailto:|\/)[^)]+\)/gi, "$1")
    // Remove bare URLs so TTS does not read raw query strings
    .replace(/https?:\/\/\S+/gi, "")
    // Strip markdown headings (#, ##, ###)
    .replace(/^#{1,6}\s+/gm, "")
    // Strip blockquote prefixes
    .replace(/^>\s?/gm, "")
    // Strip emphasis / strikethrough markers
    .replace(/(\*\*|__|\*|_|~~)/g, "")
    // Convert bullet list markers into smooth sentence separators
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    // Collapse newlines and multiple spaces
    .replace(/\r?\n+/g, ". ")
    .replace(/\.{2,}/g, ".")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,!?;:])/g, "$1")
    .trim();

  if (text.length <= maxChars) {
    return text;
  }

  // Trim cleanly on sentence boundary near maxChars
  const slice = text.slice(0, maxChars);
  const lastBoundary = Math.max(
    slice.lastIndexOf(". "),
    slice.lastIndexOf("! "),
    slice.lastIndexOf("? ")
  );
  if (lastBoundary > maxChars * 0.55) {
    return slice.slice(0, lastBoundary + 1).trim();
  }
  const lastSpace = slice.lastIndexOf(" ");
  return (lastSpace > 0 ? slice.slice(0, lastSpace) : slice).trim() + ".";
}
