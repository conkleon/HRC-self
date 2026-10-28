/**
 * Converts toast notifications to translation keys.
 *
 * Finds every notification object (an object literal with both `title` and
 * `icon`, as passed to `sendNotification` or the client toast atom) and turns
 * its string `title` / `message` into keys in locales/en/toasts.json. Template
 * strings become placeholders, with their expressions passed as `values`. The
 * toast translates the keys where it is shown (see app/i18n/translate-message.ts).
 *
 * Usage (from apps/webapp):
 *   node ../../scripts/i18n/toasts.js app/i18n/locales <report> <file...>
 */
const fs = require("fs");
const path = require("path");
const { Project, SyntaxKind, Node } = require("ts-morph");

const [, , LOCALES_DIR, REPORT_FILE, ...FILES] = process.argv;
const project = new Project({ skipAddingFilesFromTsConfig: true });
const jsonPath = path.join(LOCALES_DIR, "en", "toasts.json");
const json = fs.existsSync(jsonPath) ? JSON.parse(fs.readFileSync(jsonPath, "utf8")) : {};
const report = [];
let converted = 0;

const camel = (words) =>
  words.map((w, i) => (i === 0 ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase())).join("");
const fileKeyFor = (f) => camel(path.basename(f).replace(/\.tsx?$/, "").replace(/^_+/, "").match(/[A-Za-z0-9]+/g) || ["file"]);
const slugFor = (text) => {
  const words = text.replace(/\{\{\w+\}\}/g, " ").replace(/['’]/g, "").match(/[A-Za-z0-9]+/g) || [];
  let slug = camel(words.slice(0, 5)).slice(0, 40);
  if (!slug || /^[0-9]/.test(slug)) slug = `text${slug}`;
  return slug;
};
const isKey = (s) => /^[a-z][A-Za-z]*\.[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)+$/.test(s);

/** A short placeholder name for an interpolated expression. */
function placeholderName(expr, used) {
  const parts = expr.getText().match(/[A-Za-z_$][\w$]*/g) || ["value"];
  let name = parts[parts.length - 1];
  if (["length", "toString", "toLowerCase", "toUpperCase", "trim", "name"].includes(name) && parts.length > 1) {
    name = name === "length" ? `${parts[parts.length - 2]}Count` : parts[parts.length - 2];
  }
  let unique = name, i = 2;
  while (used.has(unique) && used.get(unique) !== expr.getText()) unique = `${name}${i++}`;
  used.set(unique, expr.getText());
  return unique;
}

for (const file of FILES) {
  const sf = project.addSourceFileAtPath(file);
  const fileKey = fileKeyFor(file);
  const bucket = json[fileKey] || {};
  const byText = new Map(Object.entries(bucket).map(([k, v]) => [v, k]));
  const edits = [];

  const keyFor = (text) => {
    if (byText.has(text)) return `toasts.${fileKey}.${byText.get(text)}`;
    let slug = slugFor(text), s = slug, i = 2;
    while (bucket[s] !== undefined) s = `${slug}${i++}`;
    bucket[s] = text;
    byText.set(text, s);
    return `toasts.${fileKey}.${s}`;
  };

  for (const obj of sf.getDescendantsOfKind(SyntaxKind.ObjectLiteralExpression)) {
    if (!obj.getProperty("title") || !obj.getProperty("icon")) continue;
    if (obj.getProperty("values")) continue; // already converted
    const used = new Map();
    let changed = false;
    for (const name of ["title", "message"]) {
      const prop = obj.getProperty(name);
      if (!prop || !Node.isPropertyAssignment(prop)) continue;
      const init = prop.getInitializer();
      if (!init) continue;
      // A string, a template, or a ?: choosing between them (nested allowed).
      const convert = (expr) => {
        if (Node.isParenthesizedExpression(expr)) {
          const inner = convert(expr.getExpression());
          return inner === null ? null : `(${inner})`;
        }
        if (Node.isConditionalExpression(expr)) {
          const yes = convert(expr.getWhenTrue());
          const no = convert(expr.getWhenFalse());
          if (yes === null || no === null) return null;
          return `${expr.getCondition().getText()} ? ${yes} : ${no}`;
        }
        let text = null;
        if (Node.isStringLiteral(expr) || Node.isNoSubstitutionTemplateLiteral(expr)) {
          text = expr.getLiteralText();
        } else if (Node.isTemplateExpression(expr)) {
          text = expr.getHead().getLiteralText();
          for (const span of expr.getTemplateSpans()) {
            text += `{{${placeholderName(span.getExpression(), used)}}}` + span.getLiteral().getLiteralText();
          }
        } else {
          return null;
        }
        text = text.replace(/\s+/g, " ").trim();
        if (!text || isKey(text) || !/[A-Za-z]{2,}/.test(text)) return expr.getText();
        return `"${keyFor(text)}"`;
      };
      const replacement = convert(init);
      if (replacement === null) {
        report.push(`${file}:${init.getStartLineNumber()} [${name}] ${init.getText().replace(/\s+/g, " ").slice(0, 100)}`);
        continue;
      }
      if (replacement === init.getText()) continue;
      edits.push({ start: init.getStart(), end: init.getEnd(), text: replacement });
      changed = true;
    }
    if (changed && used.size) {
      const values = [...used].map(([n, expr]) => (n === expr ? n : `${n}: ${expr}`)).join(", ");
      const last = obj.getProperties()[obj.getProperties().length - 1];
      edits.push({ start: last.getEnd(), end: last.getEnd(), text: `, values: { ${values} }` });
    }
    if (changed) converted++;
  }

  if (edits.length) {
    let text = sf.getFullText();
    for (const e of edits.sort((a, b) => b.start - a.start)) text = text.slice(0, e.start) + e.text + text.slice(e.end);
    fs.writeFileSync(file, text);
    json[fileKey] = bucket;
  }
  project.removeSourceFile(sf);
}

fs.writeFileSync(jsonPath, JSON.stringify(json, null, 2) + "\n");
fs.appendFileSync(REPORT_FILE, report.join("\n") + (report.length ? "\n" : ""));
console.log(`toasts: ${converted} notification(s) converted, ${report.length} left`);
