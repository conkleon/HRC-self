/**
 * Turns an English plural suffix after a translated phrase into i18next
 * plural keys.
 *
 *   {t("a.b.asset", { assetCount })}{assetCount !== 1 ? "s" : ""}
 * becomes
 *   {t("a.b.asset", { assetCount, count: assetCount })}
 * with `asset_one` = "{{assetCount}} asset" and `asset_other` = "… assets".
 *
 * Only a suffix that directly follows the t() call is rewritten; anything
 * else is reported for a manual fix.
 *
 * Usage (from apps/webapp):
 *   node ../../scripts/i18n/fix-plural-suffix.js app/i18n/locales <file...>
 */
const fs = require("fs");
const path = require("path");
const { Project, SyntaxKind, Node } = require("ts-morph");

const [, , LOCALES_DIR, ...FILES] = process.argv;
const project = new Project({ skipAddingFilesFromTsConfig: true });
const english = new Map();
let fixed = 0;

/** The counted expression of `n === 1 ? "" : "s"` style conditions. */
function countOf(cond) {
  if (!Node.isConditionalExpression(cond)) return null;
  const yes = cond.getWhenTrue().getText();
  const no = cond.getWhenFalse().getText();
  const test = cond.getCondition();
  if (!Node.isBinaryExpression(test)) return null;
  const op = test.getOperatorToken().getText();
  const right = test.getRight().getText();
  if (right !== "1") return null;
  const plural = ['"s"', "'s'"];
  const empty = ['""', "''"];
  if ((op === "===" || op === "==") && empty.includes(yes) && plural.includes(no)) return test.getLeft().getText();
  if ((op === "!==" || op === "!=" || op === ">") && plural.includes(yes) && empty.includes(no)) return test.getLeft().getText();
  return null;
}

function loadArea(area) {
  if (!english.has(area)) {
    const file = path.join(LOCALES_DIR, "en", `${area}.json`);
    english.set(area, { file, data: JSON.parse(fs.readFileSync(file, "utf8")) });
  }
  return english.get(area);
}

for (const file of FILES) {
  const sf = project.addSourceFileAtPath(file);
  const edits = [];
  for (const expr of sf.getDescendantsOfKind(SyntaxKind.JsxExpression)) {
    const counted = countOf(expr.getExpression());
    if (!counted) continue;
    // The previous non-whitespace sibling must be {t("key", ...)}.
    let prev = expr.getPreviousSibling();
    while (prev && Node.isJsxText(prev) && !prev.getText().trim()) prev = prev.getPreviousSibling();
    const call = prev && Node.isJsxExpression(prev) ? prev.getExpression() : null;
    if (!call || !Node.isCallExpression(call) || call.getExpression().getText() !== "t") {
      console.log(`manual: ${file}:${expr.getStartLineNumber()}`);
      continue;
    }
    const [keyArg, opts] = call.getArguments();
    if (!keyArg || !Node.isStringLiteral(keyArg)) continue;
    const key = keyArg.getLiteralText();
    const [area, group, leaf] = key.split(".");
    const loc = loadArea(area);
    const value = loc.data[group]?.[leaf];
    if (typeof value !== "string") {
      console.log(`manual (no value): ${file}:${expr.getStartLineNumber()} ${key}`);
      continue;
    }
    delete loc.data[group][leaf];
    loc.data[group][`${leaf}_one`] = value;
    loc.data[group][`${leaf}_other`] = `${value}s`;
    const optsText = opts && Node.isObjectLiteralExpression(opts)
      ? opts.getText().replace(/,?\s*\}\s*$/, `, count: ${counted} }`)
      : `{ count: ${counted} }`;
    edits.push({ start: call.getStart(), end: call.getEnd(), text: `t("${key}", ${optsText})` });
    edits.push({ start: expr.getStart(), end: expr.getEnd(), text: "" });
  }
  if (edits.length) {
    let text = sf.getFullText();
    for (const e of edits.sort((a, b) => b.start - a.start)) text = text.slice(0, e.start) + e.text + text.slice(e.end);
    fs.writeFileSync(file, text);
    fixed += edits.length / 2;
  }
  project.removeSourceFile(sf);
}

for (const { file, data } of english.values()) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
}
console.log(`${fixed} plural suffix(es) rewritten`);
