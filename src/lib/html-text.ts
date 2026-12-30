import { decodeHTML } from "entities";

/**
 * Turns HTML into plain text, with each block's text on a line of its own
 */
export function htmlToText(html: string): string {
  // drop all embedded HTML scripts and styles in their entirety
  const withoutScripts: string = html.replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, " ");
  // drop inline tags, which can sit inside a sentence, without ending the line
  const withoutInline: string = withoutScripts.replace(/<\/?(?:a|b|strong|i|em|u|span)\b[^>]*>/gi, "");
  // remove all other tags from the remaining text, and separate them into lines
  const withoutTags: string = withoutInline.replace(/<[^>]+>/g, "\n");

  // normalize the remaining text
  const decoded: string = decodeHTML(withoutTags);
  const singleSpaced: string = decoded.replace(/[^\S\n]+/g, " ");
  const withoutBlankLines: string = singleSpaced.replace(/\s*\n\s*/g, "\n");

  return withoutBlankLines;
}
