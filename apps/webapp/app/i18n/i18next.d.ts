/**
 * i18next is deliberately left untyped: `t()` accepts any string key.
 *
 * Typing keys against the resources (`CustomTypeOptions.resources`) checks
 * every call against a union of thousands of keys, which pushes the webapp
 * over TypeScript's instantiation ceiling; the resulting TS2321 lands on an
 * unrelated Prisma query (see `utils/permissions/role-access.ts`). Keys are
 * validated by `used-keys.test.ts` instead, which fails on any key the source
 * uses that `locales/en` does not define.
 */
import "i18next";
