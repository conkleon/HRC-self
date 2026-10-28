import { z } from "zod";

/**
 * Schema for creating a new filter preset.
 * Used by both client (useZorm) and server (parseData) validation.
 */
export const CreatePresetFormSchema = z.object({
  intent: z.literal("create-preset"),
  name: z
    .string()
    .min(1, "validation.schemas.nameIsRequired")
    .max(60, "validation.schemas.nameTooLong"),
  query: z.string(),
});

/**
 * Schema for renaming an existing preset.
 * Used by both client (useZorm) and server (parseData) validation.
 */
export const RenamePresetFormSchema = z.object({
  intent: z.literal("rename-preset"),
  presetId: z.string().min(1, "validation.schemas.presetIdIsRequired"),
  name: z
    .string()
    .min(1, "validation.schemas.nameIsRequired")
    .max(60, "validation.schemas.nameTooLong"),
});

/**
 * Schema for deleting a preset.
 * Used by server (parseData) validation.
 */
export const DeletePresetFormSchema = z.object({
  intent: z.literal("delete-preset"),
  presetId: z.string().min(1, "validation.schemas.presetIdIsRequired"),
});
