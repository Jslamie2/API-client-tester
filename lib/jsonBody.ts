// Match strings first so comment markers inside strings (including URLs) survive.
const tokens = /"(?:[^"\\\r\n]|\\.)*"|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g;
const placeholders = /"(?:[^"\\\r\n]|\\.)*"|\{\{[^{}\r\n]+\}\}/g;
export class BodySyntaxError extends Error {}

function validate(source: string) {
  try {
    JSON.parse(source);
  } catch (error) {
    // Native syntax errors can contain submitted data. Only expose the location.
    const message = error instanceof Error ? error.message : "";
    const offset = message.match(/position (\d+)/)?.[1];
    const index = offset
      ? Number(offset)
      : /end of/i.test(message)
        ? source.length
        : null;
    const lines =
      index === null ? null : source.slice(0, index).split(/\r\n?|\n/);
    const where = lines
      ? " at line " +
        lines.length +
        ", column " +
        (lines[lines.length - 1].length + 1)
      : "";
    throw new BodySyntaxError(
      "Invalid JSON" +
        where +
        ". Check double quotes, commas and matching brackets.",
    );
  }
}

export function jsonTemplate(source: string) {
  let comments = false;
  let trailing = false;
  const clean = source
    .replace(/^\uFEFF/, " ")
    .replace(tokens, (part) => {
      if (part.startsWith('"')) return part;
      comments = true;
      return part.replace(/[^\r\n]/g, " ");
    })
    .replace(
      /"(?:[^"\\\r\n]|\\.)*"|,(?=\s*[}\]])/g,
      (part, index: number, text: string) => {
        if (part !== "," || /[\[{,]\s*$/.test(text.slice(0, index)))
          return part;
        trailing = true;
        return " ";
      },
    );
  if (!clean.trim())
    throw new BodySyntaxError("Enter a JSON value outside the comments.");
  // Replacing bare placeholders with padded literals keeps syntax error offsets intact.
  const probe = clean.replace(placeholders, (part) =>
    part.startsWith('"') ? part : " 0".padEnd(part.length),
  );
  validate(probe);
  return { clean, comments, trailing };
}

export function renderJson(source: string, resolve: (text: string) => string) {
  const { clean } = jsonTemplate(source);
  const body = clean
    .replace(placeholders, (part) => {
      if (part.startsWith('"')) {
        if (!part.includes("{{")) return part;
        return JSON.stringify(resolve(JSON.parse(part)));
      }
      const value = resolve(part);
      // A bare placeholder supplies one complete JSON value, never a fragment.
      try {
        JSON.parse(value);
        return value;
      } catch {
        return JSON.stringify(value);
      }
    })
    .trim();
  validate(body);
  return body;
}

// Format the template itself, keeping bare variables bare and large numbers exact.
export function formatJson(source: string, addImage = false) {
  const { clean } = jsonTemplate(source || "{}");
  const pieces =
    clean.match(
      /"(?:[^"\\\r\n]|\\.)*"|\{\{[^{}\r\n]+\}\}|[{}[\],:]|[^\s{}[\],:"]+/g,
    ) ?? [];
  if (addImage) {
    if (pieces[0] !== "{")
      throw new BodySyntaxError(
        'Use a JSON object or insert "{{image_base64}}" in the body first.',
      );
    // Insert or replace only the top-level image entry.
    let depth = 0;
    let found = false;
    for (let i = 0; i < pieces.length; i++) {
      const piece = pieces[i];
      if (piece === "{" || piece === "[") depth++;
      if (piece === "}" || piece === "]") depth--;
      if (depth === 1 && piece === '"image"' && pieces[i + 1] === ":") {
        if (!pieces[i + 2].startsWith('"'))
          throw new BodySyntaxError(
            "Insert the image placeholder in a string field.",
          );
        pieces[i + 2] = '"{{image_base64}}"';
        found = true;
        break;
      }
    }
    if (!found)
      pieces.splice(
        -1,
        0,
        ...(pieces.length > 2 ? [","] : []),
        '"image"',
        ":",
        '"{{image_base64}}"',
      );
  }
  let level = 0;
  const indent = () => "\n" + "  ".repeat(level);
  const output = pieces
    .map((part, i) => {
      if (part === "{" || part === "[") {
        level++;
        return part + (["}", "]"].includes(pieces[i + 1]) ? "" : indent());
      }
      if (part === "}" || part === "]") {
        level--;
        return (["{", "["].includes(pieces[i - 1]) ? "" : indent()) + part;
      }
      return part === "," ? "," + indent() : part === ":" ? ": " : part;
    })
    .join("");
  jsonTemplate(output);
  return output;
}
