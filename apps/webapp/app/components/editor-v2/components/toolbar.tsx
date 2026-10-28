import type { ReactNode } from "react";

import {
  Bold,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Quote,
  RotateCcw,
  RotateCw,
  Type,
} from "lucide-react";

import { useTranslation } from "react-i18next";
import { tw } from "~/utils/tw";

import type { ToolbarBlock, ToolbarState } from "../types";

interface ToolbarButtonProps {
  label: string;
  tooltip?: string;
  icon: ReactNode;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  isToggle?: boolean;
}

export function ToolbarButton({
  label,
  tooltip,
  icon,
  onClick,
  active = false,
  disabled,
  isToggle,
}: ToolbarButtonProps) {
  return (
    <button
      type="button"
      className={tw(
        "text-muted-foreground inline-flex size-9 items-center justify-center rounded border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-200",
        active
          ? "text-foreground bg-muted"
          : "hover:text-foreground hover:bg-muted",
        disabled ? "cursor-not-allowed opacity-50" : ""
      )}
      aria-label={tooltip ?? label}
      title={tooltip ?? label}
      aria-pressed={isToggle ? active : undefined}
      data-active={active ? "true" : undefined}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => {
        if (disabled) return;
        onClick();
      }}
      disabled={disabled}
    >
      {icon}
      <span className="sr-only">{label}</span>
    </button>
  );
}

interface ParagraphSelectProps {
  value: ToolbarBlock;
  onChange: (value: ToolbarBlock) => void;
}

export function ParagraphSelect({ value, onChange }: ParagraphSelectProps) {
  const { t } = useTranslation();
  const normalized = value === "raw_block" ? "paragraph" : value;
  return (
    <label className="text-muted-foreground inline-flex h-9 items-center gap-2 rounded border bg-white px-2 text-sm">
      <Type size={18} strokeWidth={1.5} aria-hidden="true" />
      <span className="sr-only">{t("shared.toolbar.textStyle")}</span>
      <select
        className="text-foreground h-full appearance-none border-none bg-transparent pr-4 text-sm focus:outline-none focus-visible:ring-0"
        aria-label={t("shared.toolbar.textStyle")}
        title={t("shared.toolbar.textStyle")}
        value={normalized}
        onChange={(event) => onChange(event.target.value as ToolbarBlock)}
        disabled={value === "raw_block"}
      >
        <option value="paragraph">{t("shared.toolbar.paragraph")}</option>
        <option value="heading1">{t("shared.toolbar.heading1")}</option>
        <option value="heading2">{t("shared.toolbar.heading2")}</option>
        <option value="heading3">{t("shared.toolbar.heading3")}</option>
        <option value="heading4">{t("shared.toolbar.heading4")}</option>
        <option value="bullet_list">{t("shared.toolbar.bulletList")}</option>
        <option value="ordered_list">{t("shared.toolbar.numberedList")}</option>
        <option value="blockquote">{t("shared.toolbar.quote")}</option>
      </select>
    </label>
  );
}

interface EditorToolbarProps {
  state: ToolbarState;
  onUndo: () => void;
  onRedo: () => void;
  onParagraphChange: (value: ToolbarBlock) => void;
  onBold: () => void;
  onItalic: () => void;
  onToggleLink: () => void;
  onBulletList: () => void;
  onOrderedList: () => void;
  onQuote: () => void;
  onDivider?: () => void;
  hasDivider: boolean;
}

export function EditorToolbar({
  state,
  onUndo,
  onRedo,
  onParagraphChange,
  onBold,
  onItalic,
  onToggleLink,
  onBulletList,
  onOrderedList,
  onQuote,
  onDivider,
  hasDivider,
}: EditorToolbarProps) {
  const { t } = useTranslation();
  return (
    <div
      className="flex flex-wrap items-center gap-x-4 gap-y-2"
      role="toolbar"
      aria-label={t("shared.toolbar.editorFormattingToolbar")}
    >
      <div className="flex items-center gap-2">
        <ToolbarButton
          label={t("shared.toolbar.undo")}
          tooltip={t("shared.toolbar.undoZ")}
          icon={<RotateCcw size={18} strokeWidth={1.5} aria-hidden="true" />}
          onClick={onUndo}
          disabled={!state.canUndo}
        />
        <ToolbarButton
          label={t("shared.toolbar.redo")}
          tooltip={t("shared.toolbar.redoZ")}
          icon={<RotateCw size={18} strokeWidth={1.5} aria-hidden="true" />}
          onClick={onRedo}
          disabled={!state.canRedo}
        />
      </div>
      <ParagraphSelect value={state.block} onChange={onParagraphChange} />
      <div className="flex items-center gap-2">
        <ToolbarButton
          label={t("shared.toolbar.bold")}
          tooltip={t("shared.toolbar.boldB")}
          icon={<Bold size={18} strokeWidth={1.5} aria-hidden="true" />}
          onClick={onBold}
          active={state.bold}
          isToggle
        />
        <ToolbarButton
          label={t("shared.toolbar.italic")}
          tooltip={t("shared.toolbar.italicI")}
          icon={<Italic size={18} strokeWidth={1.5} aria-hidden="true" />}
          onClick={onItalic}
          active={state.italic}
          isToggle
        />
        <ToolbarButton
          label={t("shared.toolbar.link")}
          tooltip={t("shared.toolbar.linkK")}
          icon={<Link2 size={18} strokeWidth={1.5} aria-hidden="true" />}
          onClick={onToggleLink}
          active={state.link}
          isToggle
        />
      </div>
      <div className="flex items-center gap-2">
        <ToolbarButton
          label={t("shared.toolbar.bulletedList")}
          tooltip={t("shared.toolbar.bulletedList8")}
          icon={<List size={18} strokeWidth={1.5} aria-hidden="true" />}
          onClick={onBulletList}
          active={state.block === "bullet_list"}
          isToggle
        />
        <ToolbarButton
          label={t("shared.toolbar.numberedList")}
          tooltip={t("shared.toolbar.numberedList7")}
          icon={<ListOrdered size={18} strokeWidth={1.5} aria-hidden="true" />}
          onClick={onOrderedList}
          active={state.block === "ordered_list"}
          isToggle
        />
      </div>
      <div className="flex items-center gap-2">
        <ToolbarButton
          label={t("shared.toolbar.quote")}
          tooltip={t("shared.toolbar.quote9")}
          icon={<Quote size={18} strokeWidth={1.5} aria-hidden="true" />}
          onClick={onQuote}
          active={state.block === "blockquote"}
          isToggle
        />
        {hasDivider && onDivider ? (
          <ToolbarButton
            label={t("shared.toolbar.divider")}
            tooltip={t("shared.toolbar.divider2")}
            icon={<Minus size={18} strokeWidth={1.5} aria-hidden="true" />}
            onClick={onDivider}
          />
        ) : null}
      </div>
    </div>
  );
}
