/**
 * Server-side utility to extract mentioned user IDs from Tiptap JSON content.
 */

type JSONContent = {
  type?: string;
  attrs?: Record<string, unknown>;
  text?: string;
  content?: JSONContent[];
};

/**
 * Extract all mentioned user IDs from a Tiptap JSON content string.
 * Returns an empty array if the content is not valid JSON or has no mentions.
 */
export function extractMentionedUserIds(content: string): string[] {
  if (!content.trim().startsWith("{")) return [];

  let doc: JSONContent;
  try {
    doc = JSON.parse(content);
  } catch {
    return [];
  }

  const ids = new Set<string>();
  collectMentions(doc, ids);
  return Array.from(ids);
}

/** The words of a comment or post, whether it's stored as plain text or Tiptap JSON. */
export function plainText(content: string): string {
  if (!content.trim().startsWith("{")) return content.trim();
  let doc: JSONContent;
  try {
    doc = JSON.parse(content);
  } catch {
    return content.trim();
  }
  const read = (node: JSONContent): string => {
    if (node.type === "text") return node.text ?? "";
    if (node.type === "mention") return String(node.attrs?.label ?? "");
    if (node.type === "hardBreak") return "\n";
    const inner = (node.content ?? []).map(read).join("");
    return node.type === "paragraph" ? `${inner}\n` : inner;
  };
  return read(doc).trim();
}

function collectMentions(node: JSONContent, ids: Set<string>) {
  if (!node) return;

  if (node.type === "mention") {
    const id = typeof node.attrs?.id === "string" ? node.attrs.id : null;
    if (id) ids.add(id);
  }

  if (Array.isArray(node.content)) {
    for (const child of node.content) {
      collectMentions(child, ids);
    }
  }
}
