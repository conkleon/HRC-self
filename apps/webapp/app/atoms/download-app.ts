import { atom } from "jotai";

/**
 * Whether the "Download the app" dialog is open. The sidebar button sets it
 * and the layout renders the dialog, because on phones the sidebar is a sheet
 * that unmounts when it closes and would take the dialog with it.
 */
export const downloadAppDialogOpenAtom = atom<boolean>(false);
