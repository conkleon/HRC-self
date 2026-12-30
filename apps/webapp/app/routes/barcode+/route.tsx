/**
 * Barcode Pages Layout
 *
 * The same centered page with the logo that scanned QR codes open in.
 *
 * @see {@link file://./../qr+/route.tsx}
 */
import { appendToMetaTitle } from "~/utils/append-to-meta-title";

export { default, ErrorBoundary } from "../qr+/route";

export const meta = () => [{ title: appendToMetaTitle("Barcode") }];
