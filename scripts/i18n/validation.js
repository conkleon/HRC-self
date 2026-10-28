/**
 * Converts Zod validation messages to translation keys.
 *
 * Rewrites the message strings of Zod checks (`.min(1, "Name is required")`,
 * `{ message: "..." }`, `required_error`, `invalid_type_error`, and
 * `ctx.addIssue({ message })`) into keys in locales/en/validation.json. The
 * form components translate them where they are shown
 * (app/i18n/use-translate-message.ts). Messages with interpolated values
 * cannot carry them through Zod, so template strings are reported, not changed.
 *
 * Usage (from apps/webapp):
 *   node ../../scripts/i18n/validation.js app/i18n/locales <report> <file...>
 */
const fs = require("fs");
const path = require("path");
const { Project, SyntaxKind, Node } = require("ts-morph");

const [, , LOCALES_DIR, REPORT_FILE, ...FILES] = process.argv;
const project = new Project({ skipAddingFilesFromTsConfig: true });
const jsonPath = path.join(LOCALES_DIR, "en", "validation.json");
const json = fs.existsSync(jsonPath) ? JSON.parse(fs.readFileSync(jsonPath, "utf8")) : {};
const report = [];
let converted = 0;

/** Zod methods whose string arguments are messages. */
const CHECKS = new Set([
  "min", "max", "length", "email", "url", "uuid", "cuid", "regex", "refine",
  "nonempty", "int", "positive", "nonnegative", "negative", "nonpositive",
  "gt", "gte", "lt", "lte", "multipleOf", "startsWith", "endsWith", "includes",
  "datetime", "date", "finite", "safe", "trim",
]);
/** Option properties that hold messages. */
const MESSAGE_PROPS = new Set(["message", "required_error", "invalid_type_error", "description"]);

const camel = (words) =>
  words.map((w, i) => (i === 0 ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase())).join("");
const fileKeyFor = (f) => camel(path.basename(f).replace(/\.tsx?$/, "").replace(/^_+/, "").match(/[A-Za-z0-9]+/g) || ["file"]);
const slugFor = (text) => {
  const words = text.replace(/['’]/g, "").match(/[A-Za-z0-9]+/g) || [];
  let slug = camel(words.slice(0, 5)).slice(0, 40);
  if (!slug || /^[0-9]/.test(slug)) slug = `text${slug}`;
  return slug;
};
const isKey = (s) => /^[a-z][A-Za-z]*\.[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)+$/.test(s);

/** True when a call is a Zod check, a z.type() constructor, or ctx.addIssue. */
function isZodCall(call) {
  const callee = call.getExpression();
  if (Node.isPropertyAccessExpression(callee)) {
    const name = callee.getName();
    if (CHECKS.has(name)) return true;
    if (name === "addIssue") return true;
    // z.string({ required_error }), z.number({ invalid_type_error }) ...
    if (Node.isIdentifier(callee.getExpression()) && callee.getExpression().getText() === "z") return true;
  }
  return false;
}

for (const file of FILES) {
  const sf = project.addSourceFileAtPath(file);
  if (!/from "zod"/.test(sf.getFullText()) && !/addIssue/.test(sf.getFullText())) {
    project.removeSourceFile(sf);
    continue;
  }
  const fileKey = fileKeyFor(file);
  const bucket = json[fileKey] || {};
  const byText = new Map(Object.entries(bucket).map(([k, v]) => [v, k]));
  const edits = [];
  const keyFor = (text) => {
    if (byText.has(text)) return `validation.${fileKey}.${byText.get(text)}`;
    let slug = slugFor(text), s = slug, i = 2;
    while (bucket[s] !== undefined) s = `${slug}${i++}`;
    bucket[s] = text;
    byText.set(text, s);
    return `validation.${fileKey}.${s}`;
  };

  for (const lit of [
    ...sf.getDescendantsOfKind(SyntaxKind.StringLiteral),
    ...sf.getDescendantsOfKind(SyntaxKind.NoSubstitutionTemplateLiteral),
    ...sf.getDescendantsOfKind(SyntaxKind.TemplateExpression),
  ]) {
    const parent = lit.getParent();
    let call = null;
    if (Node.isCallExpression(parent) && parent.getArguments().includes(lit)) {
      // A bare message argument: never the first argument of min/max/length
      // (that is the bound) except for message-only checks.
      call = parent;
    } else if (Node.isPropertyAssignment(parent) && MESSAGE_PROPS.has(parent.getName()) && parent.getInitializer() === lit) {
      const obj = parent.getParent();
      const holder = obj && obj.getParent();
      if (holder && Node.isCallExpression(holder) && holder.getArguments().includes(obj)) call = holder;
      if (parent.getName() === "description") call = null;
    }
    if (!call || !isZodCall(call)) continue;
    // z.literal("I AGREE"), z.enum(...): a bare argument to a z.* constructor
    // is a value, never a message.
    const callee = call.getExpression();
    if (Node.isPropertyAccessExpression(callee) && callee.getExpression().getText() === "z" && call.getArguments().includes(lit)) continue;
    if (Node.isTemplateExpression(lit)) {
      report.push(`${file}:${lit.getStartLineNumber()} [template] ${lit.getText().slice(0, 100)}`);
      continue;
    }
    const text = lit.getLiteralText().replace(/\s+/g, " ").trim();
    if (!text || isKey(text) || !/[A-Za-z]{2,}/.test(text)) continue;
    // Regex patterns and enum values passed to checks are not messages.
    if (Node.isPropertyAccessExpression(call.getExpression()) && ["regex", "startsWith", "endsWith", "includes"].includes(call.getExpression().getName()) && call.getArguments()[0] === lit) continue;
    if (!/\s/.test(text) && !/^[A-Z]/.test(text)) continue;
    edits.push({ start: lit.getStart(), end: lit.getEnd(), text: `"${keyFor(text)}"` });
  }

  if (edits.length) {
    let text = sf.getFullText();
    for (const e of edits.sort((a, b) => b.start - a.start)) text = text.slice(0, e.start) + e.text + text.slice(e.end);
    fs.writeFileSync(file, text);
    json[fileKey] = bucket;
    converted += edits.length;
  }
  project.removeSourceFile(sf);
}

fs.writeFileSync(jsonPath, JSON.stringify(json, null, 2) + "\n");
fs.appendFileSync(REPORT_FILE, report.join("\n") + (report.length ? "\n" : ""));
console.log(`validation: ${converted} message(s) converted, ${report.length} left`);
