/**
 * Lists functions holding `useTranslation()` that are not components: no JSX in
 * their body, or a name ending in Schema. A hook there crashes
 * whatever calls the function outside React (an action building a schema).
 *
 * Usage (from apps/webapp): node ../../scripts/i18n/check-hooks.js <file...>
 */
const { Project, SyntaxKind, Node } = require("ts-morph");
const project = new Project({ skipAddingFilesFromTsConfig: true });
for (const file of process.argv.slice(2)) {
  const sf = project.addSourceFileAtPath(file);
  for (const call of sf.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    if (call.getExpression().getText() !== "useTranslation") continue;
    const fn = call.getFirstAncestor((a) => Node.isFunctionDeclaration(a) || Node.isArrowFunction(a) || Node.isFunctionExpression(a));
    if (!fn) continue;
    let name = Node.isFunctionDeclaration(fn) ? fn.getName() : fn.getParent()?.getName?.();
    const hasJsx = fn.getDescendantsOfKind(SyntaxKind.JsxElement).length + fn.getDescendantsOfKind(SyntaxKind.JsxSelfClosingElement).length + fn.getDescendantsOfKind(SyntaxKind.JsxFragment).length > 0;
    const isHook = /^use[A-Z]/.test(name || "");
    if ((!hasJsx && !isHook) || /Schema$/.test(name || "")) console.log(`${file}:${fn.getStartLineNumber()} ${name}`);
  }
  project.removeSourceFile(sf);
}
