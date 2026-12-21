import { parseEditorContent } from "@/lib/rich-text-utils";

export type ForumTextPart = {
  text: string;
  userId?: string;
};

type JSONContent = {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: JSONContent[];
  text?: string;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
};

const ACTIVITY_URL_PATTERN =
  /(?:https?:\/\/[^\s/]+)?\/challenges\/[a-zA-Z0-9_]+\/activities\/([a-zA-Z0-9_]+)/g;

function collectActivityIds(input: string, out: string[]) {
  ACTIVITY_URL_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ACTIVITY_URL_PATTERN.exec(input)) !== null) {
    const activityId = match[1];
    if (activityId && !out.includes(activityId)) {
      out.push(activityId);
    }
  }
}

export function parseForumContent(raw: string): {
  body: string;
  parts: ForumTextPart[];
  activityIds: string[];
} {
  const activityIds: string[] = [];
  const doc = parseEditorContent(raw);

  if (!doc || doc.type !== "doc" || !Array.isArray(doc.content)) {
    const trimmed = raw.trim();
    collectActivityIds(trimmed, activityIds);
    return {
      body: trimmed,
      parts: trimmed ? [{ text: trimmed }] : [],
      activityIds,
    };
  }

  const parts: ForumTextPart[] = [];

  function walk(node: JSONContent) {
    if (node.type === "text" && typeof node.text === "string") {
      parts.push({ text: node.text });
      collectActivityIds(node.text, activityIds);
      if (Array.isArray(node.marks)) {
        for (const mark of node.marks) {
          if (mark.type === "link" && typeof mark.attrs?.href === "string") {
            collectActivityIds(mark.attrs.href, activityIds);
          }
        }
      }
      return;
    }

    if (node.type === "hardBreak") {
      parts.push({ text: "\n" });
      return;
    }

    if (node.type === "horizontalRule") {
      parts.push({ text: "\n---\n" });
      return;
    }

    if (node.type === "mention") {
      const rawLabel =
        typeof node.attrs?.label === "string"
          ? node.attrs.label
          : typeof node.attrs?.username === "string"
            ? node.attrs.username
            : null;
      const userId =
        typeof node.attrs?.id === "string" && node.attrs.id
          ? node.attrs.id
          : undefined;
      if (rawLabel) {
        parts.push({
          text: "@" + rawLabel.replace(/^@/, ""),
          userId,
        });
      }
      return;
    }

    if (Array.isArray(node.content)) {
      const inline = ["paragraph", "heading", "codeBlock"].includes(
        node.type ?? "",
      );
      node.content.forEach((child, index) => {
        if (index > 0 && !inline) {
          parts.push({ text: "\n" });
        }
        walk(child);
      });
    }
  }

  walk(doc);

  while (parts.length > 0 && !parts[0].text.trim() && !parts[0].userId) {
    parts.shift();
  }
  while (
    parts.length > 0 &&
    !parts[parts.length - 1].text.trim() &&
    !parts[parts.length - 1].userId
  ) {
    parts.pop();
  }
  if (parts.length > 0) {
    if (!parts[0].userId) {
      parts[0] = { ...parts[0], text: parts[0].text.trimStart() };
    }
    const lastIdx = parts.length - 1;
    if (!parts[lastIdx].userId) {
      parts[lastIdx] = {
        ...parts[lastIdx],
        text: parts[lastIdx].text.trimEnd(),
      };
    }
  }

  const body = parts.map((p) => p.text).join("");
  return {
    body,
    parts: parts.filter((p) => p.text.length > 0),
    activityIds,
  };
}

export function formatForumPreview(raw: string, maxLength = 140): string {
  const { body } = parseForumContent(raw);
  const compact = body.replace(/\s+/g, " ").trim();
  if (compact.length <= maxLength) return compact;
  return compact.slice(0, maxLength - 1).trimEnd() + "…";
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function encodeForumContent(
  text: string,
  members: Array<{ id: string; username: string }>,
): string {
  const uniqueMembers = new Map<string, { id: string; username: string }>();
  for (const member of members) {
    if (!uniqueMembers.has(member.username.toLowerCase())) {
      uniqueMembers.set(member.username.toLowerCase(), member);
    }
  }

  const placedIds = new Set<string>();
  const lines = text.replace(/\r\n/g, "\n").split("\n");

  const memberList = Array.from(uniqueMembers.values()).sort(
    (a, b) => b.username.length - a.username.length,
  );

  const mentionRegex =
    memberList.length > 0
      ? new RegExp(
          `(^|[\\s(])@(${memberList.map((m) => escapeRegExp(m.username)).join("|")})(?=$|[\\s.,!?:;)])`,
          "gi",
        )
      : null;

  const paragraphs: JSONContent[] = lines.map((line) => {
    if (!line) {
      return { type: "paragraph", content: [] };
    }
    if (!mentionRegex) {
      return {
        type: "paragraph",
        content: [{ type: "text", text: line }],
      };
    }

    const nodes: JSONContent[] = [];
    mentionRegex.lastIndex = 0;
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = mentionRegex.exec(line)) !== null) {
      const prefix = match[1] ?? "";
      const matchedUsername = match[2];
      const member = uniqueMembers.get(matchedUsername.toLowerCase());
      if (!member) continue;

      const textEnd = match.index + prefix.length;
      if (textEnd > lastIndex) {
        nodes.push({ type: "text", text: line.slice(lastIndex, textEnd) });
      }
      nodes.push({
        type: "mention",
        attrs: {
          id: member.id,
          label: "@" + member.username,
          username: member.username,
        },
      });
      placedIds.add(member.id);
      lastIndex = match.index + match[0].length;
    }

    if (lastIndex < line.length) {
      nodes.push({ type: "text", text: line.slice(lastIndex) });
    }

    return { type: "paragraph", content: nodes };
  });

  // Prepend any verified mentioned users that were not explicitly typed inline
  const unplaced = memberList.filter((m) => !placedIds.has(m.id));
  if (unplaced.length > 0) {
    const prefixNodes: JSONContent[] = [];
    for (const member of unplaced) {
      prefixNodes.push({
        type: "mention",
        attrs: {
          id: member.id,
          label: "@" + member.username,
          username: member.username,
        },
      });
      prefixNodes.push({ type: "text", text: " " });
    }
    if (paragraphs.length === 0) {
      paragraphs.push({ type: "paragraph", content: prefixNodes });
    } else {
      paragraphs[0] = {
        type: "paragraph",
        content: [...prefixNodes, ...(paragraphs[0].content ?? [])],
      };
    }
  }

  return JSON.stringify({
    type: "doc",
    content: paragraphs,
  });
}
