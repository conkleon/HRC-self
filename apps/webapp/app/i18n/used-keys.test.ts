/**
 * Every translation key the webapp source uses must exist in `locales/en`.
 * A missing key renders as the raw key on screen, and the compiler does not
 * check keys (see `i18next.d.ts`), so this test is the guard.
 *
 * It finds keys as string literals that start with an area name
 * (`"assets.form.save"`), which covers `t()`, `<Trans i18nKey>` and keys kept
 * in maps. A template key (`` `labels.bookingStatusLabels.${status}` ``) must
 * name an existing group up to the interpolation.
 */

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { en } from "./resources";

const APP = path.resolve(__dirname, "..");
const AREAS = Object.keys(en);

/** Leaf keys, and the groups that contain them, as dotted paths. */
function collect(
  node: object,
  prefix: string,
  leaves: Set<string>,
  groups: Set<string>
) {
  for (const [key, value] of Object.entries(node)) {
    const dotted = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object") {
      groups.add(dotted);
      collect(value, dotted, leaves, groups);
    } else {
      leaves.add(dotted);
    }
  }
}

const leaves = new Set<string>();
const groups = new Set<string>();
collect(en, "", leaves, groups);

/** True when the key, or one of its plural forms, is defined. */
function isDefined(key: string) {
  if (leaves.has(key)) return true;
  return ["zero", "one", "two", "few", "many", "other"].some((form) =>
    leaves.has(`${key}_${form}`)
  );
}

/** Route ids such as "settings.team.users" look like keys but name a route file. */
const ROUTES_DIR = path.join(APP, "routes", "_layout+");
const isRouteName = (value: string) =>
  fs.existsSync(path.join(ROUTES_DIR, `${value}.tsx`));

/** Comment lines hold example keys, not uses. */
const stripComments = (text: string) =>
  text
    .split("\n")
    .filter((line) => !/^\s*(\*|\/\/|\/\*)/.test(line))
    .join("\n");

/** Every .ts/.tsx file under app/, tests excluded. */
function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
      ? [full]
      : [];
  });
}

const areaPattern = AREAS.join("|");
const literalKey = new RegExp(
  `["'](?:${areaPattern})\\.[A-Za-z0-9_.]+["']`,
  "g"
);
const templateKey = new RegExp(
  "`((?:" + areaPattern + ")\\.[A-Za-z0-9_.]*)\\$\\{",
  "g"
);

describe("translation keys used in the source", () => {
  const missing: string[] = [];
  for (const file of sourceFiles(APP)) {
    const text = stripComments(fs.readFileSync(file, "utf8"));
    const where = path.relative(APP, file);
    for (const match of text.matchAll(literalKey)) {
      const key = match[0].slice(1, -1);
      // Keys always have at least area.group.name; shorter dotted strings are
      // ordinary text such as "assets.csv".
      if (key.split(".").length < 3 || key.endsWith(".")) continue;
      if (isRouteName(key)) continue;
      if (!isDefined(key)) missing.push(`${where}: ${key}`);
    }
    for (const match of text.matchAll(templateKey)) {
      const prefix = match[1].replace(/\.$/, "");
      if (!groups.has(prefix)) missing.push(`${where}: ${match[1]}\${...}`);
    }
  }

  it("are all defined in locales/en", () => {
    expect(missing).toEqual([]);
  });
});
