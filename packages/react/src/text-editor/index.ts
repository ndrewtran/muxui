import React from 'react';
import type { ChangeEvent, ForwardRefExoticComponent, HTMLAttributes, KeyboardEvent as ReactKeyboardEvent, ReactNode, RefAttributes } from 'react';
import { createPortal } from 'react-dom';
import { Extension, InputRule, combineTransactionSteps, getText, getTextSerializersFromSchema, isNodeEmpty, nodeInputRule } from '@tiptap/core';
import type { ChainedCommands, Editor, EditorEvents } from '@tiptap/core';
import { closeHistory, isHistoryTransaction } from '@tiptap/pm/history';
import { Fragment, Slice } from '@tiptap/pm/model';
import type { Mark, Node as ProseMirrorNode, ResolvedPos, Schema } from '@tiptap/pm/model';
import { AllSelection, Plugin, PluginKey, Selection, TextSelection } from '@tiptap/pm/state';
import type { EditorState, SelectionBookmark, Transaction } from '@tiptap/pm/state';
import { Step } from '@tiptap/pm/transform';
import type { Mappable } from '@tiptap/pm/transform';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';
import { EditorContent, useEditor } from '@tiptap/react';
import { StarterKit } from '@tiptap/starter-kit';
import { Image, inputRegex as imageInputRegex } from '@tiptap/extension-image';
import { Placeholder } from '@tiptap/extension-placeholder';
import { TextAlign } from '@tiptap/extension-text-align';
import { FontSize, TextStyleKit } from '@tiptap/extension-text-style';
import AlignCenter from 'lucide-react/dist/esm/icons/text-align-center.mjs';
import AlignLeft from 'lucide-react/dist/esm/icons/text-align-start.mjs';
import AlignRight from 'lucide-react/dist/esm/icons/text-align-end.mjs';
import ArrowUp from 'lucide-react/dist/esm/icons/arrow-up.mjs';
import Bold from 'lucide-react/dist/esm/icons/letter-b.mjs';
import Check from 'lucide-react/dist/esm/icons/check.mjs';
import ChevronLeft from 'lucide-react/dist/esm/icons/chevron-left.mjs';
import ChevronRight from 'lucide-react/dist/esm/icons/chevron-right.mjs';
import ImageIcon from 'lucide-react/dist/esm/icons/image.mjs';
import Italic from 'lucide-react/dist/esm/icons/italic.mjs';
import LinkIcon from 'lucide-react/dist/esm/icons/link.mjs';
import List from 'lucide-react/dist/esm/icons/list.mjs';
import RotateCw from 'lucide-react/dist/esm/icons/rotate-cw.mjs';
import Sparkles from 'lucide-react/dist/esm/icons/sparkles.mjs';
import Strikethrough from 'lucide-react/dist/esm/icons/strikethrough.mjs';
import Type from 'lucide-react/dist/esm/icons/type.mjs';
import Underline from 'lucide-react/dist/esm/icons/underline.mjs';
import X from 'lucide-react/dist/esm/icons/x.mjs';
import { Dialog as AriaDialog, DialogTrigger, Label as AriaLabel, VisuallyHidden, parseColor } from 'react-aria-components';
import { AriaColorField, AriaInput, AriaPopover } from '../substrate.ts';
import type { Color, DialogTriggerProps } from 'react-aria-components';
import { Button } from '../button.ts';
import { observeReducedMotion } from '../motion.mjs';
import type { ButtonProps } from '../button.ts';
import { IconButton } from '../supplemental/icon-button.ts';
import { normalizeAddress } from './text-editor-address.ts';
import { useMuxLabels } from '../mux-labels.ts';

// Every icon is a per-icon Lucide module, which default-exports one component of this type.
type LucideIcon = typeof Bold;

export type TextEditorFontFamily = 'Inter' | 'Comic Sans MS, Comic Sans' | 'serif' | 'monospace' | 'cursive';
export type TextEditorFontSize = '12px' | '14px' | '16px' | '18px' | '20px' | '24px' | '28px' | '32px';
export type TextEditorAlignment = 'left' | 'center' | 'right' | 'justify';
export type TextEditorMark =
  | { type: 'bold' | 'italic' | 'underline' | 'strike' | 'code' }
  | { type: 'link'; attrs: { href: string } }
  | { type: 'textStyle'; attrs: { color?: string; fontFamily?: TextEditorFontFamily; fontSize?: TextEditorFontSize } };
export type TextEditorTextNode = { type: 'text'; text: string; marks?: TextEditorMark[] };
export type TextEditorPlainTextNode = { type: 'text'; text: string };
export type TextEditorHardBreakNode = { type: 'hardBreak' };
export type TextEditorInlineNode = TextEditorTextNode | TextEditorHardBreakNode;
export type TextEditorParagraphNode = { type: 'paragraph'; attrs?: { textAlign?: TextEditorAlignment }; content?: TextEditorInlineNode[] };
export type TextEditorHeadingNode = { type: 'heading'; attrs: { level: 1 | 2 | 3 | 4 | 5 | 6; textAlign?: TextEditorAlignment }; content?: TextEditorInlineNode[] };
export type TextEditorListItemNode = { type: 'listItem'; content: [TextEditorParagraphNode, ...TextEditorBlockNode[]] };
export type TextEditorBulletListNode = { type: 'bulletList'; content: [TextEditorListItemNode, ...TextEditorListItemNode[]] };
export type TextEditorOrderedListType = '1' | 'a' | 'A' | 'i' | 'I';
export type TextEditorOrderedListNode = { type: 'orderedList'; attrs?: { start?: number; type?: TextEditorOrderedListType }; content: [TextEditorListItemNode, ...TextEditorListItemNode[]] };
export type TextEditorListNode = TextEditorBulletListNode | TextEditorOrderedListNode;
export type TextEditorBlockquoteNode = { type: 'blockquote'; content: [TextEditorBlockNode, ...TextEditorBlockNode[]] };
export type TextEditorCodeBlockNode = { type: 'codeBlock'; attrs?: { language?: string }; content?: TextEditorPlainTextNode[] };
export type TextEditorImageNode = { type: 'image'; attrs: { src: string; alt?: string } };
export type TextEditorHorizontalRuleNode = { type: 'horizontalRule' };
export type TextEditorBlockNode = TextEditorParagraphNode | TextEditorHeadingNode | TextEditorListNode | TextEditorBlockquoteNode | TextEditorCodeBlockNode | TextEditorImageNode | TextEditorHorizontalRuleNode;
export type TextEditorNode = TextEditorInlineNode | TextEditorBlockNode | TextEditorListItemNode;
export type TextEditorDocument = { type: 'doc'; content: [TextEditorBlockNode, ...TextEditorBlockNode[]] };
/**
 * A command for `execute`. `heading` and `paragraph` set the block and leave one that already is it alone; `text` inserts plain
 * text as typing does; `link` with `text` inserts or replaces the link's text, and at a caret in a link `link` and `unlink`
 * act on the whole link.
 */
export type TextEditorCommand =
  | { type: 'bold' | 'italic' | 'underline' | 'strike' | 'code' | 'bulletList' | 'orderedList' | 'blockquote' | 'codeBlock' | 'paragraph' | 'horizontalRule' | 'unlink' | 'generate' }
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6 }
  | { type: 'text'; text: string }
  | { type: 'align'; value: TextEditorAlignment }
  | { type: 'color'; value: string }
  | { type: 'fontFamily'; value: TextEditorFontFamily }
  | { type: 'fontSize'; value: TextEditorFontSize }
  | { type: 'link'; href: string; text?: string }
  | { type: 'image'; src: string; alt?: string };
export type TextEditorHandle = {
  /**
   * Focuses the editable content with its selection. By default focus follows a frame later and scrolls the selection into
   * view; `preventScroll` focuses at once and scrolls nothing.
   */
  focus(options?: { preventScroll?: boolean }): void;
  execute(command: TextEditorCommand): boolean;
};
/** The formatting at the selection, as `onFormattingChange` reports it. It holds plain values only. */
export type TextEditorFormatting = {
  /** True for a caret, false while text or a block is selected. */
  readonly empty: boolean;
  /** Each mark is true when all the selected text carries it, or at a caret when the next typed text would. */
  readonly marks: { readonly bold: boolean; readonly italic: boolean; readonly underline: boolean; readonly strike: boolean; readonly code: boolean };
  /** The address of the link at a caret, the one the next typed text would take, or of the one link all the selected text is in; otherwise null. */
  readonly link: string | null;
  /** The kind of text block that holds the selection, or null when it spans more than one kind or holds no text block. */
  readonly block: 'paragraph' | 'heading' | 'codeBlock' | null;
  /** The level of the headings the selection is in, when they share one; otherwise null. */
  readonly headingLevel: 1 | 2 | 3 | 4 | 5 | 6 | null;
  /** The nearest list that holds the whole selection, or null. */
  readonly list: 'bulletList' | 'orderedList' | null;
  /** True when a quote holds the whole selection. */
  readonly quote: boolean;
};
export type TextEditorActionCallbacks = { setLink(href: string): boolean; unsetLink(): boolean };
/** An action in the bar under a text selection. The caller supplies any icon. */
export type TextEditorSelectionAction = {
  id: string;
  label: string;
  icon?: ReactNode;
  /** Text shown while the request runs. Defaults to the `textEditorEditPending` label (Editing…). */
  pendingLabel?: string;
  /** Shown only after the `textEditorMoreActions` control (More actions) expands the bar. */
  overflow?: boolean;
};
export type TextEditorSelectionRequest =
  | { type: 'action'; id: string }
  | { type: 'instruction'; text: string };
/**
 * The controller for one selection request. Edits apply to the selected range
 * as it was when the request started, and every method returns without effect
 * once the request is stale.
 */
export type TextEditorSelectionActions = {
  /** The selected text and content when the request started. */
  readonly selection: { readonly text: string; readonly document: TextEditorDocument };
  /** Aborts on Escape or Cancel, an edit or formatting change of the selected range, a new request, `close()`, and unmount. */
  readonly signal: AbortSignal;
  /**
   * Replaces the selection and starts the Keep, Discard, and Try again review.
   * A string is plain text that takes the formatting at the start of the selection and turns line breaks into
   * hard breaks; a document keeps its own formatting. Only the first successful edit of a request applies.
   * Returns false when the request is stale or aborted, the editor is disabled or read-only, `limit` would be
   * exceeded, or the content is invalid.
   */
  replace(content: string | TextEditorDocument): boolean;
  /**
   * Like `replace`, but leaves the selection in place. A string is inserted right after the selection with the
   * formatting at the start of the selection; a document is inserted as blocks after the block that holds the end
   * of the selection.
   */
  insertAfter(content: string | TextEditorDocument): boolean;
  /** Ends the request and hides the bar until the selection changes, keeping any applied edit. */
  close(): void;
};
/**
 * A Markdown value for `markdown`: the text and its callback, with `fromMarkdown` and `toMarkdown` from
 * `@muxui/react/text-editor/markdown`, which this entry never loads itself.
 */
export type TextEditorMarkdown = {
  /** `fromMarkdown` from `@muxui/react/text-editor/markdown`, which reads the Markdown into the editor. */
  fromMarkdown: (markdown: string) => TextEditorDocument;
  /** `toMarkdown` from `@muxui/react/text-editor/markdown`, which writes the editor's content as Markdown. */
  toMarkdown: (document: TextEditorDocument) => string;
  /** The Markdown, when the application controls it. */
  value?: string;
  /** The first Markdown, when the editor manages its own. */
  defaultValue?: string;
  /** Called with the Markdown after an edit that changes it. It does not run at mount, for an edit the Markdown cannot show, such as an empty paragraph, or when `value` changes from outside. */
  onChange?: (markdown: string) => void;
};

/**
 * The props Mux UI defines for TextEditor; the catalog's web.react API is derived from this
 * type (Decision 0031). It is a type literal, as the props were before the move.
 */
type TextEditorOwnProps = {
  /** The document, when the application controls it. The editor normalizes it, and an edit reports through `onChange`. */
  value?: TextEditorDocument;
  /** The first document, when the editor manages its own. It is normalized: a value that is not a document, or has nothing left after normalizing, becomes one empty paragraph. */
  defaultValue?: TextEditorDocument;
  /** Called with the normalized document after an edit the editor accepts. It does not run at mount, when `disabled` or `readOnly` changes, or when `value` changes from outside. */
  onChange?: (value: TextEditorDocument) => void;
  /** The visible label, which names the editable content. */
  label?: ReactNode;
  /** Help text below the content, which describes it. */
  description?: ReactNode;
  /** The error text below the content. Setting it also marks the content invalid and names the text as its error message. */
  errorMessage?: ReactNode;
  /** Disables the editor and its toolbar. */
  disabled?: boolean;
  /** Keeps the content readable but not editable. */
  readOnly?: boolean;
  /** Marks the content required. */
  required?: boolean;
  /** Marks the content invalid. */
  invalid?: boolean;
  /** The text shown while the document is empty. */
  placeholder?: string;
  /** The most characters of plain text the document may hold; a fraction is rounded down, and a negative, infinite, or omitted limit means no limit. An edit past it is refused and not reported. */
  limit?: number;
  /** `simple` or `advanced` shows that toolbar, `floating` shows the simple one as a floating bar, and `false` shows none. */
  toolbar?: false | 'simple' | 'advanced' | 'floating';
  /** Floats the toolbar over the content. */
  floating?: boolean;
  /** Shows a formatting menu while text is selected. */
  bubbleMenu?: boolean;
  /** Called instead of the link prompt, with the actions that apply the address. */
  onLinkRequest?: (actions: TextEditorActionCallbacks) => void;
  /** Called instead of the image prompt, with the action that inserts the image. */
  onImageRequest?: (actions: { insertImage(src: string, alt?: string): boolean }) => void;
  /** Called instead of applying a picked color, with the action that applies it. */
  onColorRequest?: (actions: { setColor(value: string): boolean }) => void;
  /** Called by the Generate with AI action. Returning `false` reports that nothing happened. */
  onGenerate?: () => void;
  /** Actions in the selection bar. Enabled with `onSelectionRequest`. */
  selectionActions?: readonly TextEditorSelectionAction[];
  /** Shows the field named by the `textEditorDescribeEdits` label (Describe edits) in the selection bar. Defaults to true. */
  selectionInstruction?: boolean;
  /**
   * Called when an action or instruction is sent. A returned promise shows the pending state; a rejection shows
   * a failure message with Try again and Dismiss.
   */
  onSelectionRequest?: (request: TextEditorSelectionRequest, actions: TextEditorSelectionActions) => void | Promise<unknown>;
  /** Focuses the editable content once it is in the page, without scrolling, when the editor is editable. Only the first mount reads it. */
  autoFocus?: boolean;
  /** Called once the editable content is in the page and can take focus. It renders on the client after mount, so this runs after hydration. */
  onReady?: () => void;
  /** Called with the formatting at the selection when the editor is ready, then whenever a selection move or an edit changes it. */
  onFormattingChange?: (formatting: TextEditorFormatting) => void;
  /** The least height of the content, in lines of its text. A fraction is rounded down, and a value below 1 means the default height. */
  minRows?: number;
  /** The greatest height of the content, in lines of its text, beyond which it scrolls. It is rounded as minRows is and never less than minRows. */
  maxRows?: number;
  /**
   * `rich` holds all the editor's formatting. `markdown` limits it to what Markdown holds: no underline, color, font or
   * alignment. They are not in its document, so a paste loses them, their commands return false, and no tool or shortcut
   * offers them; the toolbar shows Strikethrough in place of Underline. Only the first mount reads it.
   */
  preset?: 'rich' | 'markdown';
  /**
   * Makes the value Markdown text, read and reported through this object in place of `value`, `defaultValue` and `onChange`,
   * with the `markdown` preset. Pasted plain text is read as Markdown. Only the first mount reads whether it is set.
   */
  markdown?: TextEditorMarkdown;
};

export type TextEditorProps = Omit<HTMLAttributes<HTMLDivElement>, 'value' | 'defaultValue' | 'onChange' | 'autoFocus'> & TextEditorOwnProps;

const SAFE_COLORS = new Set([
  '#000000', '#374151', '#6b7280', '#d1d5db', '#ffffff', '#ef4444', '#f97316',
  '#eab308', '#22c55e', '#14b8a6', '#3b82f6', '#8b5cf6', '#ec4899', '#f43f5e',
  '#0ea5e9', '#84cc16',
]);
const FONT_FAMILIES = new Set(['Inter', 'Comic Sans MS, Comic Sans', 'serif', 'monospace', 'cursive']);
// Each font size with the fixed, on-grid line height its mark writes beside it, so a large mark never overlaps the line above.
const FONT_SIZE_LINE_HEIGHTS: ReadonlyMap<string, string> = new Map([
  ['12px', '16px'], ['14px', '20px'], ['16px', '24px'], ['18px', '28px'], ['20px', '28px'], ['24px', '32px'], ['28px', '36px'], ['32px', '40px'],
]);
const FONT_SIZES: ReadonlySet<string> = new Set(/*#__PURE__*/ FONT_SIZE_LINE_HEIGHTS.keys());
// Tiptap's font size, rendered with its paired line height. Tiptap's line-height extension is off, so the written line
// height never parses back into the document.
const pairedFontSize = /*#__PURE__*/ FontSize.extend({
  addGlobalAttributes() {
    return (this.parent?.() ?? []).map((group) => {
      const fontSize = group.attributes.fontSize;
      if (!fontSize) return group;
      const renderHTML = (attributes: Record<string, unknown>) => {
        const lineHeight = FONT_SIZE_LINE_HEIGHTS.get(String(attributes.fontSize));
        return lineHeight ? { style: `font-size: ${String(attributes.fontSize)}; line-height: ${lineHeight}` } : fontSize.renderHTML?.(attributes) ?? {};
      };
      return { ...group, attributes: { ...group.attributes, fontSize: { ...fontSize, renderHTML } } };
    });
  },
});
// Membership tests for values from outside the grammar, so the sets hold unknowns.
const ALIGNMENTS: ReadonlySet<unknown> = new Set(['left', 'center', 'right', 'justify']);
const ORDERED_LIST_TYPES: ReadonlySet<unknown> = new Set(['1', 'a', 'A', 'i', 'I']);
const emptyDocument: TextEditorDocument = Object.freeze<TextEditorDocument>({ type: 'doc', content: [{ type: 'paragraph' }] });
const markTypes: ReadonlySet<unknown> = new Set(['bold', 'italic', 'underline', 'strike', 'code', 'link', 'textStyle']);
const blockNodeTypes: ReadonlySet<unknown> = new Set([
  'paragraph', 'heading', 'bulletList', 'orderedList', 'listItem', 'blockquote', 'codeBlock', 'image', 'horizontalRule',
]);
const cx = (...values: unknown[]) => values.filter(Boolean).join(' ');

/** A count for minRows or maxRows: a whole number of at least 1, or undefined for no count. */
function rowCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 1 ? Math.floor(value) : undefined;
}

/**
 * A value offered as a document, node, mark, or attributes. It may be anything, so every function that takes one tests the
 * value and each property it reads before relying on it; the type is the bag of unknowns those reads compile against.
 */
type Bag = { readonly [key: string]: unknown };
type Candidate = (Bag & { readonly attrs?: Bag | null }) | null | undefined;

function hasOnlyKeys(value: object, keys: ReadonlySet<string>): boolean {
  return Object.keys(value).every((key) => keys.has(key));
}

/**
 * Whether an address found in typed or pasted text becomes a link, by the rule the link command applies to the address the
 * link gets: the text as found, or, without a scheme, the text after http://, or after mailto: for an email address. Without
 * a scheme the host also needs a dot and is not a bare IPv4 address, as the editor's own rule asks.
 */
function autoLinkable(value: string): boolean {
  if (/^[a-z][a-z0-9+.-]*:/iu.test(value)) return normalizeAddress(value, 'link') !== null;
  const email = /^[^\s/:@]+@[^\s/@]+$/u.test(value);
  const host = (email ? value.slice(value.indexOf('@') + 1) : value).split(/[/?#:]/u)[0] ?? '';
  return normalizeAddress(email ? `mailto:${value}` : `http://${value}`, 'link') !== null && host.includes('.') && !/^\d{1,3}(?:\.\d{1,3}){3}$/u.test(host);
}

function safeColor(value: unknown): value is string {
  return typeof value === 'string' && (SAFE_COLORS.has(value.toLowerCase()) || /^#[0-9a-f]{6}$/iu.test(value));
}

function safeTextStyle(attrs: Bag | null | undefined, strict = false): NonNullable<Extract<TextEditorMark, { type: 'textStyle' }>['attrs']> | undefined {
  if (!attrs || typeof attrs !== 'object' || Array.isArray(attrs)) return undefined;
  if (strict && ['color', 'fontFamily', 'fontSize'].some((key) => Object.hasOwn(attrs, key) && (attrs[key] === null || attrs[key] === undefined))) return undefined;
  const result: NonNullable<Extract<TextEditorMark, { type: 'textStyle' }>['attrs']> = {};
  if (attrs.color !== undefined && attrs.color !== null) {
    if (!safeColor(attrs.color)) return undefined;
    result.color = attrs.color.toLowerCase();
  }
  if (attrs.fontFamily !== undefined && attrs.fontFamily !== null) {
    if (typeof attrs.fontFamily !== 'string' || !FONT_FAMILIES.has(attrs.fontFamily)) return undefined;
    result.fontFamily = attrs.fontFamily as TextEditorFontFamily;
  }
  if (attrs.fontSize !== undefined && attrs.fontSize !== null) {
    if (typeof attrs.fontSize !== 'string' || !FONT_SIZES.has(attrs.fontSize)) return undefined;
    result.fontSize = attrs.fontSize as TextEditorFontSize;
  }
  return Object.keys(result).length ? result : undefined;
}

function safeMarks(value: unknown, strict = false): TextEditorMark[] | null | undefined {
  if (!Array.isArray(value)) return undefined;
  const result: TextEditorMark[] = [];
  for (const mark of value) {
    if (!mark || typeof mark !== 'object' || Array.isArray(mark) || !markTypes.has(mark.type) || (strict && !hasOnlyKeys(mark, new Set(['type', 'attrs'])))) {
      if (strict) return null;
      continue;
    }
    if (mark.type === 'link') {
      if (!mark.attrs || typeof mark.attrs !== 'object' || Array.isArray(mark.attrs)
        || (strict && !hasOnlyKeys(mark.attrs, new Set(['href'])))
        || (!strict && !hasOnlyKeys(mark.attrs, new Set(['href', 'target', 'rel', 'class', 'title'])))) {
        if (strict) return null;
        continue;
      }
      const href = normalizeAddress(mark.attrs?.href, 'link');
      if (!href) {
        if (strict) return null;
        continue;
      }
      result.push({ type: 'link', attrs: { href } });
    } else if (mark.type === 'textStyle') {
      if (!mark.attrs || typeof mark.attrs !== 'object' || Array.isArray(mark.attrs) || (strict && !hasOnlyKeys(mark.attrs, new Set(['color', 'fontFamily', 'fontSize'])))) {
        if (strict) return null;
        continue;
      }
      const attrs = safeTextStyle(mark.attrs, strict);
      if (!attrs) {
        if (strict) return null;
        continue;
      }
      result.push({ type: 'textStyle', attrs });
    } else {
      if (mark.attrs !== undefined && (strict || mark.attrs !== null)) {
        if (strict) return null;
        continue;
      }
      result.push({ type: mark.type });
    }
  }
  return result.length ? result : undefined;
}

// Text is never empty, as the editor's schema holds no empty text, so a document with empty text fails the check and
// cleaning drops it.
function safeTextNode(value: Candidate, depth: number, strict: boolean, marksAllowed = true): TextEditorTextNode | TextEditorPlainTextNode | null {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.type !== 'text' || typeof value.text !== 'string' || value.text === '' || (strict && !hasOnlyKeys(value, new Set(['type', 'text', 'marks'])))) return null;
  if (!marksAllowed && value.marks !== undefined) return strict ? null : { type: 'text', text: value.text };
  if (value.marks !== undefined && !Array.isArray(value.marks)) return null;
  const marks = safeMarks(value.marks, strict);
  if (marks === null) return null;
  return marks ? { type: 'text', text: value.text, marks } : { type: 'text', text: value.text };
}

function safeInlineNode(value: Candidate, depth: number, strict: boolean): TextEditorInlineNode | null {
  if (value?.type === 'hardBreak') {
    if (strict && !hasOnlyKeys(value, new Set(['type']))) return null;
    return { type: 'hardBreak' };
  }
  return safeTextNode(value, depth, strict);
}

type SafeContext = 'block' | 'inline' | 'code' | 'listItem';
type SafeChild = TextEditorBlockNode | TextEditorInlineNode | TextEditorPlainTextNode | TextEditorListItemNode;

function safeContent(value: unknown, context: 'inline', depth: number, strict: boolean): TextEditorInlineNode[] | null;
function safeContent(value: unknown, context: 'code', depth: number, strict: boolean): TextEditorPlainTextNode[] | null;
function safeContent(value: unknown, context: 'listItem', depth: number, strict: boolean): TextEditorListItemNode[] | null;
function safeContent(value: unknown, context: 'block', depth: number, strict: boolean): TextEditorBlockNode[] | null;
function safeContent(value: unknown, context: SafeContext, depth: number, strict: boolean): SafeChild[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return null;
  // Text, in a paragraph, heading or code block alike, is a leaf: only blocks count towards the nesting limit.
  const content = value.map((child) => context === 'listItem'
    ? safeListItem(child, depth + 1, strict)
    : context === 'inline'
      ? safeInlineNode(child, depth + 1, strict)
      : context === 'code'
        ? safeTextNode(child, depth + 1, strict, false)
        : safeNode(child, context, depth + 1, strict));
  if (strict && content.some((child) => child === null)) return null;
  return content.filter(Boolean) as SafeChild[];
}

function safeNode(value: Candidate, context: 'block' = 'block', depth = 0, strict = false): TextEditorBlockNode | null {
  if (!value || typeof value !== 'object' || Array.isArray(value) || depth > 32) return null;
  if (!blockNodeTypes.has(value.type) || value.type === 'listItem') return null;
  if (value.type === 'image') {
    if ((strict && !hasOnlyKeys(value, new Set(['type', 'attrs']))) || !value.attrs || typeof value.attrs !== 'object' || Array.isArray(value.attrs)
      || (strict && !hasOnlyKeys(value.attrs, new Set(['src', 'alt'])))
      || (!strict && !hasOnlyKeys(value.attrs, new Set(['src', 'alt', 'title', 'width', 'height'])))
      || (value.attrs.alt !== undefined && (value.attrs.alt === null ? strict : typeof value.attrs.alt !== 'string'))) return null;
    const src = normalizeAddress(value.attrs?.src, 'image');
    const alt = typeof value.attrs?.alt === 'string' ? value.attrs.alt.slice(0, 1_000) : undefined;
    if (src) return { type: 'image', attrs: { src, ...(alt !== undefined ? { alt } : {}) } };
    // Cleaned, an image whose address the rule refuses leaves its description, as a pasted one does.
    return strict || !alt ? null : { type: 'paragraph', content: [{ type: 'text', text: alt }] };
  }
  if (strict && !hasOnlyKeys(value, new Set(['type', 'attrs', 'content']))) return null;
  if (value.type === 'heading') {
    if (!value.attrs || typeof value.attrs !== 'object' || Array.isArray(value.attrs) || !hasOnlyKeys(value.attrs, new Set(['level', 'textAlign']))) return null;
    if (strict && typeof value.attrs.level !== 'number') return null;
    const level = Number(value.attrs.level);
    if (!Number.isInteger(level) || level < 1 || level > 6 || (value.attrs.textAlign !== undefined && (value.attrs.textAlign === null ? strict : !ALIGNMENTS.has(value.attrs.textAlign)))) return null;
    const content = safeContent(value.content, 'inline', depth, strict);
    if (content === null) return null;
    const attrs: TextEditorHeadingNode['attrs'] = { level: (Number.isInteger(level) && level >= 1 && level <= 6 ? level : 1) as TextEditorHeadingNode['attrs']['level'] };
    if (ALIGNMENTS.has(value.attrs?.textAlign)) attrs.textAlign = value.attrs.textAlign as TextEditorAlignment;
    return { type: 'heading', attrs, ...(content.length ? { content } : {}) };
  }
  if (value.type === 'paragraph') {
    if (value.attrs !== undefined && (value.attrs === null || typeof value.attrs !== 'object' || Array.isArray(value.attrs) || !hasOnlyKeys(value.attrs, new Set(['textAlign'])) || (value.attrs.textAlign !== undefined && (value.attrs.textAlign === null ? strict : !ALIGNMENTS.has(value.attrs.textAlign))))) return null;
    const content = safeContent(value.content, 'inline', depth, strict);
    if (content === null) return null;
    return { type: 'paragraph', ...(ALIGNMENTS.has(value.attrs?.textAlign) ? { attrs: { textAlign: value.attrs!.textAlign as TextEditorAlignment } } : {}), ...(content.length ? { content } : {}) };
  }
  if (value.type === 'codeBlock') {
    if (value.attrs !== undefined && (
      value.attrs === null || typeof value.attrs !== 'object' || Array.isArray(value.attrs) || !hasOnlyKeys(value.attrs, new Set(['language'])) ||
      (value.attrs.language !== undefined && (value.attrs.language === null ? strict : typeof value.attrs.language !== 'string'))
    )) return null;
    const content = safeContent(value.content, 'code', depth, strict);
    return content === null ? null : {
      type: 'codeBlock',
      ...(typeof value.attrs?.language === 'string' ? { attrs: { language: value.attrs.language } } : {}),
      ...(content.length ? { content } : {}),
    };
  }
  // A rule holds nothing: strict validation refuses children, which normalization drops.
  if (value.type === 'horizontalRule') return value.attrs === undefined && !(strict && value.content !== undefined) ? { type: 'horizontalRule' } : null;
  if (value.type === 'bulletList' || value.type === 'orderedList') {
    const allowedAttrs = value.type === 'orderedList' ? new Set(['start', 'type']) : new Set<string>();
    if (value.attrs !== undefined && (
      value.attrs === null || typeof value.attrs !== 'object' || Array.isArray(value.attrs)
      || !hasOnlyKeys(value.attrs, allowedAttrs)
      || (value.type === 'bulletList' && Object.keys(value.attrs).length > 0)
      || (value.type === 'orderedList' && value.attrs.start !== undefined && (!Number.isInteger(value.attrs.start) || (value.attrs.start as number) < 1))
      || (value.type === 'orderedList' && value.attrs.type !== undefined && (value.attrs.type === null ? strict : typeof value.attrs.type !== 'string' || (strict && !ORDERED_LIST_TYPES.has(value.attrs.type))))
    )) return null;
    const content = safeContent(value.content, 'listItem', depth, strict);
    return content === null || content.length === 0 ? null : {
      type: value.type,
      ...(value.type === 'orderedList' && (Number.isInteger(value.attrs?.start) || ORDERED_LIST_TYPES.has(value.attrs?.type)) ? {
        attrs: {
          ...(Number.isInteger(value.attrs?.start) ? { start: value.attrs!.start as number } : {}),
          ...(ORDERED_LIST_TYPES.has(value.attrs?.type) ? { type: value.attrs!.type as TextEditorOrderedListType } : {}),
        },
      } : {}),
      content: content as TextEditorBulletListNode['content'],
    };
  }
  if (value.type === 'blockquote') {
    if (value.attrs !== undefined) return null;
    const content = safeContent(value.content, 'block', depth, strict);
    return content === null || content.length === 0 ? null : { type: 'blockquote', content: content as TextEditorBlockquoteNode['content'] };
  }
  return null;
}

function safeListItem(value: Candidate, depth: number, strict: boolean): TextEditorListItemNode | null {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.type !== 'listItem' || (strict && !hasOnlyKeys(value, new Set(['type', 'content']))) || !Array.isArray(value.content) || value.content.length === 0) return null;
  const [first, ...rest] = value.content;
  if (first?.type !== 'paragraph') return null;
  const paragraph = safeNode(first, 'block', depth + 1, strict);
  if (!paragraph || paragraph.type !== 'paragraph') return null;
  const trailing = rest.map((child) => safeNode(child, 'block', depth + 1, strict));
  if (strict && trailing.some((child) => child === null)) return null;
  return { type: 'listItem', content: [paragraph, ...trailing.filter(Boolean) as TextEditorBlockNode[]] };
}

/** True for Mux's finite portable editor document grammar. */
export function isTextEditorDocument(value: unknown): value is TextEditorDocument {
  const document = value as Candidate;
  if (!document || typeof document !== 'object' || Array.isArray(document) || document.type !== 'doc' || !hasOnlyKeys(document, new Set(['type', 'content'])) || !Array.isArray(document.content) || document.content.length === 0) return false;
  return document.content.every((node) => safeNode(node, 'block', 0, true) !== null);
}

export function normalizeTextEditorDocument(value: unknown): TextEditorDocument {
  const document = value as Candidate;
  if (!document || document.type !== 'doc' || !Array.isArray(document.content)) return emptyDocument;
  const content = document.content.map((node) => safeNode(node, 'block')).filter(Boolean);
  return { type: 'doc', content: content.length ? content as TextEditorDocument['content'] : [{ type: 'paragraph' }] };
}

/**
 * The address as the link or image command stores it, or null when that command would refuse it: the same rule the document
 * grammar applies. A link takes an absolute http, https, or mailto URL and an image an absolute http or https URL, with no
 * user name or password, no surrounding space, and no control character. The result is the URL's normalized form, such as
 * `https://example.com/` for `https://example.com`.
 */
export function normalizeTextEditorUrl(value: string, kind: 'link' | 'image'): string | null {
  return normalizeAddress(value, kind);
}

const mapItems = <T, U>([first, ...rest]: readonly [T, ...T[]], map: (item: T) => U): [U, ...U[]] => [map(first), ...rest.map(map)];

/**
 * A normalized document as the Markdown preset holds it: underline, color, fonts and alignment taken off, and a numbered
 * list's letter or roman numbering with them.
 */
function markdownDocument(document: TextEditorDocument): TextEditorDocument {
  const inline = (content: readonly TextEditorInlineNode[]) => content.map((node): TextEditorInlineNode => {
    if (node.type !== 'text') return node;
    const marks = (node.marks ?? []).filter((mark) => mark.type !== 'underline' && mark.type !== 'textStyle');
    return marks.length ? { type: 'text', text: node.text, marks } : { type: 'text', text: node.text };
  });
  const item = ({ content: [first, ...rest] }: TextEditorListItemNode): TextEditorListItemNode => ({ type: 'listItem', content: [paragraph(first), ...rest.map(block)] });
  const paragraph = (node: TextEditorParagraphNode): TextEditorParagraphNode => (node.content ? { type: 'paragraph', content: inline(node.content) } : { type: 'paragraph' });
  const block = (node: TextEditorBlockNode): TextEditorBlockNode => {
    switch (node.type) {
      case 'paragraph': return paragraph(node);
      case 'heading': return { type: 'heading', attrs: { level: node.attrs.level }, ...(node.content ? { content: inline(node.content) } : {}) };
      case 'blockquote': return { type: 'blockquote', content: mapItems(node.content, block) };
      case 'bulletList': return { type: 'bulletList', content: mapItems(node.content, item) };
      case 'orderedList': return { type: 'orderedList', ...(node.attrs?.start !== undefined ? { attrs: { start: node.attrs.start } } : {}), content: mapItems(node.content, item) };
      default: return node;
    }
  };
  return { type: 'doc', content: mapItems(document.content, block) };
}

/** The content with each numbered list's numbering type cleared, or the same content when none has one. */
function withoutListTypes(content: Fragment): Fragment {
  const nodes: ProseMirrorNode[] = [];
  let changed = false;
  content.forEach((node) => {
    const inner = withoutListTypes(node.content);
    const typed = node.type.name === 'orderedList' && node.attrs.type !== null && node.attrs.type !== undefined;
    const kept = inner === node.content && !typed ? node : node.type.create(typed ? { ...node.attrs, type: null } : node.attrs, inner, node.marks);
    if (kept !== node) changed = true;
    nodes.push(kept);
  });
  return changed ? Fragment.fromArray(nodes) : content;
}

/**
 * The Markdown preset's own rules. The underline and alignment shortcuts are taken and do nothing, so the browser underlines
 * nothing and the keys reach no browser command, as they reach none in the rich preset. A pasted numbered list loses its
 * letter or roman numbering. With the converters of the Markdown value mode, pasted plain text is read as Markdown, and text
 * pasted as plain text (with Shift) stays a paragraph per line, as ProseMirror reads it.
 */
function markdownRules(converters: { readonly current: TextEditorMarkdown | undefined } | null) {
  return Extension.create({
    name: 'muxuiMarkdown',
    addKeyboardShortcuts() {
      const taken = () => true;
      return { 'Mod-u': taken, 'Mod-Shift-l': taken, 'Mod-Shift-e': taken, 'Mod-Shift-r': taken, 'Mod-Shift-j': taken };
    },
    addProseMirrorPlugins() {
      return [new Plugin({
        key: new PluginKey('muxuiMarkdown'),
        props: {
          transformPasted: (slice) => {
            const content = withoutListTypes(slice.content);
            return content === slice.content ? slice : new Slice(content, slice.openStart, slice.openEnd);
          },
          ...(converters ? {
            // A paste applies as ProseMirror applies it, marked so the link extension links no bare address it holds: Markdown
            // reads one as literal text, also where it replaces selected text.
            handlePaste: (view: EditorView, _event: ClipboardEvent, slice: Slice) => {
              if (slice.content.size === 0) return false;
              const single = slice.openStart === 0 && slice.openEnd === 0 && slice.content.childCount === 1 ? slice.content.firstChild : null;
              const tr = single ? view.state.tr.replaceSelectionWith(single, false) : view.state.tr.replaceSelection(slice);
              view.dispatch(tr.scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste').setMeta('preventAutolink', true));
              return true;
            },
            clipboardTextParser: (text: string, $context: ResolvedPos, plain: boolean, view: { readonly state: EditorState }) => {
              const { schema } = view.state;
              const markdown = converters.current;
              if (!plain && markdown) return Slice.maxOpen(schema.nodeFromJSON(markdownDocument(normalizeTextEditorDocument(markdown.fromMarkdown(text)))).content);
              const marks = $context.marks();
              return Slice.maxOpen(Fragment.fromArray(text.split(/(?:\r\n?|\n)+/u).map((line) => schema.nodes.paragraph.create(null, line ? schema.text(line, marks) : null))));
            },
          } : {}),
        },
      })];
    },
  });
}

// ProseMirror types attribute values as strings but hands them to setAttribute, which also takes the booleans the ARIA props can carry.
type EditorAttributes = { [name: string]: string };

/** The callbacks a command or request can reach: the props' own, read through a ref so the latest props apply. */
type EditorCallbacks = {
  onGenerate?: () => unknown;
  onLinkRequest?: (actions: TextEditorActionCallbacks) => unknown;
  onImageRequest?: (actions: { insertImage(src: string, alt?: string): boolean }) => unknown;
  onColorRequest?: (actions: { setColor(value: string): boolean }) => unknown;
};

/** What a transaction and an editor state share, so the caret helpers read either. */
type SelectionState = { readonly doc: ProseMirrorNode; readonly selection: Selection; readonly storedMarks: readonly Mark[] | null };

/** The text range that carries one link mark, with the mark. */
type LinkRange = TextRange & { mark: Mark };

const hrefOf = (mark: Mark | undefined): string | null => (typeof mark?.attrs.href === 'string' ? mark.attrs.href : null);

/**
 * The marks the next typed text takes at a caret: those held for it, or else the caret's, without a link that starts at the
 * caret. ProseMirror gives a caret at the start of a block the marks of the text after it, so a link that starts a paragraph
 * would otherwise reach back to its start, which is outside a link everywhere else. linkTypingBoundary holds the same marks
 * for typing there.
 */
function typingMarks({ selection, storedMarks }: SelectionState): readonly Mark[] {
  if (storedMarks) return storedMarks;
  const { $from } = selection;
  const link = $from.doc.type.schema.marks.link;
  return $from.parentOffset === 0 && link ? link.removeFromSet($from.marks()) : $from.marks();
}

/** The link at a caret: the one the next typed text would take, so the link is inclusive at its end but not at its start. */
function caretLinkMark(state: SelectionState): Mark | undefined {
  const type = state.doc.type.schema.marks.link;
  return type && state.selection.empty ? type.isInSet(typingMarks(state)) : undefined;
}

/** The text in the textblock of `$pos` that carries `mark` without a gap and reaches `$pos`, or null. */
function markRange($pos: ResolvedPos, mark: Mark): TextRange | null {
  const { parent } = $pos;
  let start: number | null = null;
  let position = $pos.start();
  for (let index = 0; index < parent.childCount; index += 1) {
    const child = parent.child(index);
    const end = position + child.nodeSize;
    if (mark.isInSet(child.marks)) {
      start ??= position;
      const next = index + 1 < parent.childCount ? parent.child(index + 1) : null;
      if (!next || !mark.isInSet(next.marks)) {
        if (start <= $pos.pos && $pos.pos <= end) return { from: start, to: end };
        start = null;
      }
    } else {
      start = null;
    }
    position = end;
  }
  return null;
}

/** The whole link a caret is in, past its start, or null at a caret outside one, for a link held only for typing, and for a range. */
function caretLink(state: SelectionState): LinkRange | null {
  const mark = caretLinkMark(state);
  const range = mark ? markRange(state.selection.$from, mark) : null;
  return mark && range && range.from < state.selection.from ? { ...range, mark } : null;
}

/** The address of the link at a caret, or of the one link all the selected text is in; otherwise null. */
function selectionLink(state: SelectionState): string | null {
  const type = state.doc.type.schema.marks.link;
  if (!type) return null;
  const { selection } = state;
  if (selection.empty) return hrefOf(caretLinkMark(state));
  let href: string | null | undefined;
  state.doc.nodesBetween(selection.from, selection.to, (node) => {
    if (!node.isText) return true;
    const value = hrefOf(type.isInSet(node.marks));
    href = href === undefined || href === value ? value : null;
    return false;
  });
  return href ?? null;
}

/** Sets the whole link around a caret to a new address, keeping the caret where it is. */
function relink(tr: Transaction, link: LinkRange, href: string): boolean {
  // A step drops the marks held for typing, such as a bold switched on at the caret, so they are held again, with the new address.
  const held = tr.storedMarks;
  const mark = link.mark.type.create({ ...link.mark.attrs, href });
  tr.addMark(link.from, link.to, mark);
  if (held) tr.setStoredMarks(link.mark.isInSet(held) ? mark.addToSet(held) : held);
  return true;
}

/**
 * The caret the link command leaves after a label it inserted, with the marks it holds there for typing, which leave out the
 * label's link. Undo history keeps a selection's bookmark from the start of each change, and from an undo or redo while the
 * selection has not moved since the change before it, and resolves it in the document it restores, so an undo or redo that
 * brings this caret back brings back its marks too, which linkTypingBoundary holds again; it holds them for the plain caret
 * history keeps in the other cases too. Any edit maps it to a plain caret, and its bookmark keeps the marks only where they
 * were held.
 */
class HeldMarksSelection extends TextSelection {
  readonly held: readonly Mark[];

  constructor($pos: ResolvedPos, held: readonly Mark[]) {
    super($pos);
    this.held = held;
  }

  override getBookmark(): HeldMarksBookmark {
    return new HeldMarksBookmark(this.head, this.held);
  }
}

/**
 * The bookmark of a HeldMarksSelection, shaped as the text bookmark it stands in for, with the caret's held marks, or null
 * once they are dropped. History maps it through the steps it keeps out of undo, such as text replaced by the same text, and
 * through what an undo takes back only in part. The marks hold only while those steps leave the caret untouched: both its
 * sides map back to where it was saved, and nothing is deleted across it. Anything else drops them, and the caret comes back
 * plain, as any caret there, which never splits a link. A plain caret after a label joined to a link types into that link,
 * so a letter of the label deleted and put back at the caret also drops them, where keeping them would be right.
 */
class HeldMarksBookmark implements SelectionBookmark {
  readonly anchor: number;
  readonly head: number;
  readonly held: readonly Mark[] | null;

  constructor(pos: number, held: readonly Mark[] | null) {
    this.anchor = pos;
    this.head = pos;
    this.held = held;
  }

  map(mapping: Mappable): HeldMarksBookmark {
    const left = mapping.mapResult(this.head, -1);
    const right = mapping.mapResult(this.head, 1);
    const untouched = left.pos === this.head && right.pos === this.head && !left.deletedAcross && !right.deletedAcross;
    return new HeldMarksBookmark(right.pos, untouched ? this.held : null);
  }

  resolve(doc: ProseMirrorNode): Selection {
    const $pos = doc.resolve(this.head);
    if (!$pos.parent.inlineContent) return Selection.near($pos);
    return this.held ? new HeldMarksSelection($pos, this.held) : new ReleasedCaretSelection($pos);
  }
}

/** The plain caret a HeldMarksBookmark comes back as once it drops its marks, so linkTypingBoundary holds none there either. */
class ReleasedCaretSelection extends TextSelection {}

/**
 * Puts `text`, linked to `href`, in place of the selected text, of the whole link at a caret in one, or at a caret, with the
 * marks typed text would take there. The caret follows it, and the next typed text is not linked. Line breaks become spaces.
 * Returns false where a link cannot go: in a code block, or in inline code, which excludes every other mark.
 */
function insertLink(tr: Transaction, href: string, text: string, link: LinkRange | null): boolean {
  const { schema } = tr.doc.type;
  const type = schema.marks.link;
  if (!type) return false;
  // Select All selects the document rather than text in it, so it is emptied first, as typing over it does, which leaves
  // one empty paragraph for the link.
  if (!link && tr.selection instanceof AllSelection) tr.deleteSelection();
  const { selection } = tr;
  const from = link ? link.from : selection.from;
  const to = link ? link.to : selection.to;
  const $from = tr.doc.resolve(from);
  // Marks held at a caret, such as a bold switched on there, go on the label, also on one in place of a whole link.
  const inherited = (link ? tr.storedMarks : null) ?? (from === to ? typingMarks(tr) : $from.marksAcross(tr.doc.resolve(to))) ?? [];
  if (!$from.parent.inlineContent || !$from.parent.type.allowsMarkType(type) || inherited.some((mark) => mark.type !== type && mark.type.excludes(type))) return false;
  const mark = type.create({ ...(link?.mark ?? type.isInSet(inherited))?.attrs, href });
  const marks = mark.addToSet(inherited.filter((other) => $from.parent.type.allowsMarkType(other.type)));
  const steps = tr.steps.length;
  tr.replaceWith(from, to, schema.text(text.replace(/\r\n|\r|\n/gu, ' '), marks));
  // The link mark is inclusive, so without these held marks the text typed straight after the new link would extend it.
  const held = mark.removeFromSet(marks);
  tr.setSelection(new HeldMarksSelection(tr.doc.resolve(tr.mapping.slice(steps).map(to, 1)), held));
  tr.setStoredMarks(held);
  tr.scrollIntoView();
  return true;
}

/** Removes the whole link around a caret, and the link the next typed text would take. */
function unlinkCaret(tr: Transaction, link: LinkRange | null): boolean {
  const type = tr.doc.type.schema.marks.link;
  if (!type) return false;
  // The step drops the marks held for typing, so the others are held again.
  const held = tr.storedMarks;
  if (link) tr.removeMark(link.from, link.to, type);
  if (held) tr.setStoredMarks(type.removeFromSet(held));
  else tr.removeStoredMark(type);
  return true;
}

/**
 * Replaces the selection with plain text the way typing does. It takes the marks typed text would take, and a line break
 * becomes a hard break, except in a code block, which holds line breaks as text and no marks.
 */
function insertPlainText(tr: Transaction, text: string): boolean {
  const { selection } = tr;
  const { $from } = selection;
  // Typing keeps the caret in view, and so does this, inside the content's own scroll too.
  tr.scrollIntoView();
  if ($from.parent.type.spec.code) {
    tr.replaceSelectionWith(tr.doc.type.schema.text(text.replace(/\r\n?/gu, '\n')), false);
    return true;
  }
  const marks = (selection.empty ? typingMarks(tr) : tr.storedMarks ?? $from.marksAcross(selection.$to) ?? []).filter((mark) => $from.parent.type.allowsMarkType(mark.type));
  const nodes = plainTextNodes(tr.doc.type.schema, text, marks);
  tr.replaceSelection(new Slice(Fragment.from(nodes), 0, 0));
  // A hard break carries no marks, so after a trailing line break they are held for the next typed text.
  if (nodes.at(-1)?.type.name === 'hardBreak') tr.setStoredMarks(marks);
  return true;
}

/**
 * The text blocks a selection holds: the caret's, or each one whose text a range covers, and an empty one where the range
 * starts in it, so a range that only reaches the start of the next block, as a triple click selects, holds the one it covers.
 */
function selectedTextblocks({ selection, doc }: EditorState): { node: ProseMirrorNode; pos: number }[] {
  const blocks: { node: ProseMirrorNode; pos: number }[] = [];
  if (selection.empty) {
    if (selection.$from.parent.isTextblock) blocks.push({ node: selection.$from.parent, pos: selection.$from.before() });
    return blocks;
  }
  const { from, to } = selection;
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isTextblock) return true;
    const start = pos + 1;
    const end = pos + node.nodeSize - 1;
    if (start === end ? from <= start && start < to : Math.max(from, start) < Math.min(to, end)) blocks.push({ node, pos });
    return false;
  });
  return blocks;
}

/**
 * Whether every selected text block already is a heading of `level`, or a paragraph for null. A heading or paragraph command
 * there is a complete no-op, so the blocks keep their attributes, such as alignment, and nothing focuses, changes, or adds
 * an undo step; the editor's own commands there would lift a list item's paragraph out of its list.
 */
function blocksAre(state: EditorState, level: unknown): boolean {
  const blocks = selectedTextblocks(state);
  return blocks.length > 0 && blocks.every(({ node }) => (level === null ? node.type.name === 'paragraph' : node.type.name === 'heading' && node.attrs.level === level));
}

/** The mark each mark command sets, so a command is refused where its mark cannot go. */
const COMMAND_MARKS: Partial<Record<TextEditorCommand['type'], string>> = {
  bold: 'bold', italic: 'italic', underline: 'underline', strike: 'strike', code: 'code', link: 'link', color: 'textStyle', fontFamily: 'textStyle', fontSize: 'textStyle',
};

/**
 * Whether a mark can go on the selection: at a caret whose block takes it and whose marks for typing do not exclude it, or
 * on some selected text whose block takes it and whose marks do not exclude it. A code block takes no mark, and inline code
 * excludes every other.
 */
function markApplies(state: EditorState, name: string): boolean {
  const type = state.schema.marks[name];
  if (!type) return false;
  const takes = (parent: ProseMirrorNode, marks: readonly Mark[]) => parent.inlineContent && parent.type.allowsMarkType(type) && !marks.some((mark) => mark.type !== type && mark.type.excludes(type));
  const { selection, doc } = state;
  if (selection.empty) return takes(selection.$from.parent, typingMarks(state));
  let applies = false;
  for (const { $from, $to } of selection.ranges) {
    doc.nodesBetween($from.pos, $to.pos, (node, _pos, parent) => {
      if (!applies && node.isInline && parent !== null && takes(parent, node.marks)) applies = true;
      return !applies;
    });
  }
  return applies;
}

/**
 * Takes a mark off the selection where `on`, and otherwise puts it on. At a caret it holds the marks for the next typed
 * text, starting from those typing would take, so none holds a link that starts there.
 */
function switchMark(tr: Transaction, name: string, on: boolean): boolean {
  const type = tr.doc.type.schema.marks[name];
  if (!type) return false;
  const { selection } = tr;
  if (selection.empty) {
    const marks = typingMarks(tr);
    tr.setStoredMarks(on ? type.removeFromSet(marks) : type.create().addToSet(marks));
    return true;
  }
  for (const { $from, $to } of selection.ranges) {
    if (on) tr.removeMark($from.pos, $to.pos, type);
    else tr.addMark($from.pos, $to.pos, type.create());
  }
  return true;
}

function run(editor: Editor | null, action: TextEditorCommand, callbacks: EditorCallbacks = {}): boolean {
  if (!editor || editor.isDestroyed || !action || typeof action.type !== 'string') return false;
  if (action.type === 'generate') return typeof callbacks.onGenerate === 'function' && callbacks.onGenerate() !== false;
  if (!editor.isEditable) return false;
  const mark = COMMAND_MARKS[action.type];
  // A mark that cannot go on the selection is refused before anything is dispatched; one that is on can always come off.
  if (mark !== undefined && !(action.type === 'link' && action.text !== undefined) && !editor.isActive(mark) && !markApplies(editor.state, mark)) return false;
  // Alignment is no mark, so the Markdown preset, which leaves it out, refuses it here, before the chain books a focus.
  if (action.type === 'align' && !editor.extensionManager.extensions.some(({ name }) => name === 'textAlign')) return false;
  // Settled before the chain, whose focus books a focus a frame later as soon as it is chained, even if the chain never runs.
  if ((action.type === 'paragraph' || action.type === 'heading') && blocksAre(editor.state, action.type === 'heading' ? action.level : null)) return true;
  // The character limit refuses a transaction before it reaches the state, so a command that leaves the state as it was did
  // not apply. One that changes the document is one undo step of its own: it opens a history event of its own and closes it
  // after, so the typing that follows is another. One that leaves the document as it was, also through steps that change
  // nothing, such as an alignment a block already has, stays out of history, so it never splits the typing around it, an
  // input method's composition included.
  const before = editor.state;
  const runs = (commands: ChainedCommands) => {
    const result = commands.command(({ tr }) => {
      if (tr.doc.eq(tr.before)) tr.setMeta('addToHistory', false);
      else closeHistory(tr);
      return true;
    }).run();
    if (!result || editor.state === before) return false;
    if (!editor.state.doc.eq(before.doc) && !editor.isDestroyed) editor.view.dispatch(closeHistory(editor.state.tr));
    return true;
  };
  const chain = editor.chain().focus();
  const switched = action.type === 'bold' || action.type === 'italic' || action.type === 'underline' || action.type === 'strike' || action.type === 'code' ? action.type : null;
  if (switched !== null) {
    // Over a range a mark switches as its shortcut and the toolbar take it, which count inline code as having every mark. At
    // a caret it switches by the marks typing would take, refused where it cannot go, such as in a code block.
    const { state } = editor;
    const on = state.selection.empty ? readMarks(state)[switched] : editor.isActive(switched);
    return (on || markApplies(state, switched)) && runs(chain.command(({ tr }) => switchMark(tr, switched, on)));
  }
  if (action.type === 'bulletList') return runs(chain.toggleBulletList());
  if (action.type === 'orderedList') return runs(chain.toggleOrderedList());
  if (action.type === 'blockquote') return runs(chain.toggleBlockquote());
  if (action.type === 'codeBlock') return runs(chain.toggleCodeBlock());
  // Set rather than toggled, as the heading shortcut would turn a heading of the same level back into a paragraph.
  if (action.type === 'paragraph') return typeof chain.setParagraph === 'function' && runs(chain.setParagraph());
  if (action.type === 'heading') {
    const { level } = action;
    return Number.isInteger(level) && level >= 1 && level <= 6 && typeof chain.setHeading === 'function' && runs(chain.setHeading({ level }));
  }
  if (action.type === 'horizontalRule' && typeof chain.setHorizontalRule === 'function') return runs(chain.setHorizontalRule());
  if (action.type === 'text') {
    const { text } = action;
    return typeof text === 'string' && text !== '' && runs(chain.command(({ tr }) => insertPlainText(tr, text)));
  }
  if (action.type === 'align' && ALIGNMENTS.has(action.value)) return runs(chain.setTextAlign(action.value));
  if (action.type === 'color' && safeColor(action.value) && typeof chain.setColor === 'function') return runs(chain.setColor(action.value));
  if (action.type === 'fontFamily' && FONT_FAMILIES.has(action.value) && typeof chain.setFontFamily === 'function') return runs(chain.setFontFamily(action.value));
  if (action.type === 'fontSize' && FONT_SIZES.has(action.value) && typeof chain.setFontSize === 'function') return runs(chain.setFontSize(action.value));
  if (action.type === 'link' && typeof chain.setLink === 'function') {
    const href = normalizeAddress(action.href, 'link');
    const { text } = action;
    if (!href || (text !== undefined && (typeof text !== 'string' || text === ''))) return false;
    const link = caretLink(editor.state);
    // Without text, a selection or a caret outside a link keeps the editor's own link command.
    if (text === undefined && !link) return runs(chain.setLink({ href }));
    return runs(chain.command(({ tr }) => (text === undefined ? relink(tr, link!, href) : insertLink(tr, href, text, link))).setMeta('preventAutolink', true));
  }
  if (action.type === 'unlink' && typeof chain.unsetLink === 'function') {
    if (!editor.state.selection.empty) return runs(chain.unsetLink());
    const link = caretLink(editor.state);
    return runs(chain.command(({ tr }) => unlinkCaret(tr, link)).setMeta('preventAutolink', true));
  }
  if (action.type === 'image') {
    const src = normalizeAddress(action.src, 'image');
    return src ? runs(chain.setImage({ src, ...(typeof action.alt === 'string' ? { alt: action.alt.slice(0, 1_000) } : {}) })) : false;
  }
  return false;
}

/** Focuses the editable content at once with its selection. ProseMirror's own focus scrolls nothing. */
function focusWithoutScroll(editor: Editor) {
  if (!editor.isDestroyed && editor.isEditable) editor.view.focus();
}

const sameFormatting = (a: TextEditorFormatting, b: TextEditorFormatting) => a.empty === b.empty && a.link === b.link && a.block === b.block
  && a.headingLevel === b.headingLevel && a.list === b.list && a.quote === b.quote
  && a.marks.bold === b.marks.bold && a.marks.italic === b.marks.italic && a.marks.underline === b.marks.underline
  && a.marks.strike === b.marks.strike && a.marks.code === b.marks.code;

/** The marks the next typed text takes at a caret. A block that takes no mark, such as a code block, takes none, whatever a shortcut held. */
function caretMarks(state: SelectionState): readonly Mark[] {
  const { parent } = state.selection.$from;
  return typingMarks(state).filter((mark) => parent.type.allowsMarkType(mark.type));
}

/**
 * Whether a toolbar tool shows its mark pressed: at a caret where the formatting report shows it, so never in a block that
 * takes no mark, and over a range as the tool's command switches it.
 */
function markShown(editor: Editor, name: string): boolean {
  if (!editor.state.selection.empty) return editor.isActive(name);
  return caretMarks(editor.state).some((mark) => mark.type.name === name);
}

/** Each mark at the selection: on at a caret where the next typed text takes it, and over a range where all the selected text has it. */
function readMarks(state: SelectionState): TextEditorFormatting['marks'] {
  const { selection, doc } = state;
  let has: (name: string) => boolean;
  if (selection.empty) {
    const marks = caretMarks(state);
    has = (name) => marks.some((mark) => mark.type.name === name);
  } else {
    const texts: ProseMirrorNode[] = [];
    for (const { $from, $to } of selection.ranges) {
      doc.nodesBetween($from.pos, $to.pos, (node) => {
        if (node.isText) texts.push(node);
        return !node.isText;
      });
    }
    has = (name) => texts.length > 0 && texts.every((node) => node.marks.some((mark) => mark.type.name === name));
  }
  return Object.freeze({ bold: has('bold'), italic: has('italic'), underline: has('underline'), strike: has('strike'), code: has('code') });
}

/**
 * The formatting at the selection. The block, list, and quote come from the text blocks the selection holds, so a range that
 * only reaches the edge of the next block, as a triple click selects, still reads as the block it covers.
 */
function readFormatting(editor: Editor): TextEditorFormatting {
  const { state } = editor;
  const { selection, doc } = state;
  const blocks = selectedTextblocks(state);
  const kinds = new Set(blocks.map(({ node }) => node.type.name));
  const kind = kinds.size === 1 ? [...kinds][0] : null;
  const block = kind === 'paragraph' || kind === 'heading' || kind === 'codeBlock' ? kind : null;
  const levels = new Set(blocks.map(({ node }) => node.attrs.level));
  const [level] = levels;
  const headingLevel = block === 'heading' && levels.size === 1 && typeof level === 'number' && level >= 1 && level <= 6 ? level as NonNullable<TextEditorFormatting['headingLevel']> : null;
  // The nodes that hold every counted block, from the nearest out.
  const $first = doc.resolve(blocks[0]?.pos ?? selection.from);
  let list: TextEditorFormatting['list'] = null;
  let quote = false;
  for (let depth = $first.sharedDepth(blocks.at(-1)?.pos ?? selection.to); depth > 0; depth -= 1) {
    const { name } = $first.node(depth).type;
    if (list === null && (name === 'bulletList' || name === 'orderedList')) list = name;
    if (name === 'blockquote') quote = true;
  }
  return Object.freeze({
    empty: selection.empty,
    marks: readMarks(state),
    link: selectionLink(state),
    block,
    headingLevel,
    list,
    quote,
  });
}

/**
 * Reads `read(editor)` and renders again when a transaction changes the result. The editor's React binding does not
 * render on transactions, so each control that shows the selection's formatting subscribes for itself; a primitive
 * result lets an unchanged one skip the render.
 */
function useEditorValue<Value extends boolean | string>(editor: Editor | null, read: (editor: Editor) => Value, fallback: Value): Value {
  const subscribe = React.useCallback((notify: () => void) => {
    editor?.on('transaction', notify);
    return () => { editor?.off('transaction', notify); };
  }, [editor]);
  return React.useSyncExternalStore(subscribe, () => (editor ? read(editor) : fallback), () => fallback);
}

/** The selection's font family or size when it is one the toolbar lists, else the toolbar's default. */
function textStyleValue(editor: Editor, name: 'fontFamily' | 'fontSize', values: ReadonlySet<string>, fallback: string): string {
  const value: unknown = editor.getAttributes('textStyle')[name];
  return typeof value === 'string' && values.has(value) ? value : fallback;
}

type ActionProps = { editor: Editor | null; disabled: boolean; action: TextEditorCommand; label: string; icon?: LucideIcon; callbacks: EditorCallbacks };

function Action({ editor, disabled, action, label, icon: Icon, callbacks }: ActionProps) {
  const active = useEditorValue(editor, (current) => (action.type === 'align'
    ? current.isActive({ textAlign: action.value })
    : action.type === 'fontFamily'
      ? current.getAttributes('textStyle').fontFamily === action.value
      : action.type === 'fontSize'
        ? current.getAttributes('textStyle').fontSize === action.value
        : COMMAND_MARKS[action.type] === action.type ? markShown(current, action.type) : current.isActive(action.type)), false);
  // Generate with AI is an action, so it carries no pressed state; every other tool toggles formatting.
  const toggle = action.type !== 'generate';
  const buttonProps = {
    className: cx('muxui-text-editor__btn', active && 'muxui-text-editor__btn--active'),
    'data-muxui-state-disabled': disabled ? 'true' : undefined,
    disabled,
    'aria-label': label,
    'aria-pressed': toggle ? active : undefined,
    onActivate: () => run(editor, action, callbacks),
  };
  return Icon
    ? React.createElement(IconButton, buttonProps, React.createElement(Icon, { className: 'muxui-text-editor__icon', size: 16, 'aria-hidden': 'true', focusable: 'false' }))
    : React.createElement(Button, buttonProps, label);
}

type PickerProps = { editor: Editor | null; disabled: boolean; callbacks: EditorCallbacks };

function ColorPicker({ editor, disabled, callbacks }: PickerProps) {
  const labels = useMuxLabels();
  const [color, setColor] = React.useState(() => parseColor('#000000'));
  const [open, setOpen] = React.useState(false);
  const trigger = React.useRef<HTMLButtonElement>(null);
  // The popover portals out of the trigger's scope, so like every overlay it reflects a reduced-motion result onto the
  // shared marker, for the motion rules inside it.
  const [popover, setPopover] = React.useState<HTMLElement | null>(null);
  React.useLayoutEffect(() => {
    if (!popover) return undefined;
    const disconnect = observeReducedMotion(popover, trigger.current, (reduced) => popover.toggleAttribute('data-muxui-motion-reduced', reduced));
    return () => {
      disconnect();
      popover.removeAttribute('data-muxui-motion-reduced');
    };
  }, [popover]);
  const apply = (value: string) => {
    const actions = { setColor: (color: string) => run(editor, { type: 'color', value: color }) };
    if (callbacks.onColorRequest) callbacks.onColorRequest(actions);
    else actions.setColor(value);
    setColor(parseColor(value));
  };
  const handleColorChange = (value: Color | null) => {
    if (!value) return;
    const hex = value.toString('hex');
    apply(hex);
  };
  // React Aria's types make the trigger's children a required prop, and createElement takes them as arguments after the props.
  return React.createElement(DialogTrigger, { isOpen: open, onOpenChange: setOpen } as DialogTriggerProps,
    React.createElement(IconButton, { ref: trigger, className: 'muxui-text-editor__btn', disabled, 'aria-label': labels.textEditorTextColor, onActivate: () => setOpen(true) }, React.createElement(Type, { className: 'muxui-text-editor__icon', size: 16, 'aria-hidden': 'true', focusable: 'false' })),
    React.createElement(AriaPopover, { ref: setPopover, className: 'muxui-text-editor__color-popup' },
      React.createElement(AriaDialog, { className: 'muxui-text-editor__color-dialog', 'aria-label': labels.textEditorColorPicker },
        React.createElement('div', { className: 'muxui-text-editor__color-swatches' }, [...SAFE_COLORS].map((hex) => React.createElement('button', { key: hex, type: 'button', className: 'muxui-text-editor__color-swatch', style: { backgroundColor: hex }, 'aria-label': hex, onClick: () => apply(hex) }))),
        React.createElement('div', { className: 'muxui-text-editor__color-field-row' },
          React.createElement(AriaLabel, { className: 'muxui-text-editor__color-field-label' }, labels.textEditorCustomColor),
          React.createElement(AriaColorField, { value: color, onChange: handleColorChange, className: 'muxui-text-editor__custom-color-field', 'aria-label': labels.textEditorCustomColorName }, React.createElement(AriaInput, { className: 'muxui-text-editor__custom-color-input' })),
        ),
      ),
    ),
  );
}

function ImagePicker({ editor, disabled, callbacks }: PickerProps) {
  const labels = useMuxLabels();
  const insert = (src: string, alt?: string) => run(editor, { type: 'image', src, alt });
  const promptImage = () => {
    if (typeof window === 'undefined') return false;
    const src = window.prompt(labels.textEditorImagePrompt);
    if (src === null) return false;
    return insert(src);
  };
  // TypeScript accepts a data-* key in a call only from a spread.
  return React.createElement(IconButton, { className: 'muxui-text-editor__btn muxui-text-editor__image-picker', disabled, ...{ 'data-muxui-state-disabled': disabled ? 'true' : undefined }, 'aria-label': labels.textEditorInsertImage, onActivate: () => {
    if (callbacks.onImageRequest) callbacks.onImageRequest({ insertImage: (src, alt) => insert(src, alt) });
    else promptImage();
  } }, React.createElement(ImageIcon, { className: 'muxui-text-editor__icon', size: 16, 'aria-hidden': 'true', focusable: 'false' }));
}

function Separator() {
  return React.createElement('div', { className: 'muxui-text-editor__separator', 'aria-hidden': 'true' });
}

type ToolbarProps = PickerProps & { variant: false | 'simple' | 'advanced'; floating: boolean; markdown: boolean };

/** The tools the toolbar shows. With the Markdown preset, Strikethrough takes Underline's place and the color, font and alignment tools are left out. */
function Toolbar({ editor, disabled, variant, floating, callbacks, markdown }: ToolbarProps) {
  const labels = useMuxLabels();
  const advanced = variant === 'advanced';
  const request = <Actions,>(label: string, callback: ((actions: Actions) => unknown) | undefined, actions: Actions, fallback = () => false, Icon?: LucideIcon) => {
    const buttonProps = {
      className: 'muxui-text-editor__btn',
      disabled,
      'data-muxui-state-disabled': disabled ? 'true' : undefined,
      'aria-label': label,
      onActivate: () => callback ? callback(actions) : fallback(),
    };
    return Icon
      ? React.createElement(IconButton, buttonProps, React.createElement(Icon, { className: 'muxui-text-editor__icon', size: 16, 'aria-hidden': 'true', focusable: 'false' }))
      : React.createElement(Button, buttonProps, label);
  };
  const linkActions: TextEditorActionCallbacks = { setLink: (href) => run(editor, { type: 'link', href }), unsetLink: () => run(editor, { type: 'unlink' }) };
  const promptLink = () => {
    if (typeof window === 'undefined') return false;
    const href = window.prompt(labels.textEditorLinkPrompt);
    if (href === null) return false;
    return href === '' ? linkActions.unsetLink() : linkActions.setLink(href);
  };
  const className = cx('muxui-text-editor__toolbar', advanced && 'muxui-text-editor__toolbar--advanced', floating && 'muxui-text-editor__toolbar--floating');
  const fontFamily = useEditorValue(editor, (current) => textStyleValue(current, 'fontFamily', FONT_FAMILIES, 'Inter'), 'Inter');
  const fontSize = useEditorValue(editor, (current) => textStyleValue(current, 'fontSize', FONT_SIZES, '16px'), '16px');
  return React.createElement('div', { role: 'toolbar', 'aria-label': labels.textEditorToolbar, className },
    advanced && !markdown ? React.createElement(React.Fragment, null,
      React.createElement('select', { className: 'muxui-text-editor__select', disabled, 'aria-label': labels.textEditorFontFamily, value: fontFamily, onChange: (event: ChangeEvent<HTMLSelectElement>) => run(editor, { type: 'fontFamily', value: event.target.value as TextEditorFontFamily }) }, [...FONT_FAMILIES].map((value) => React.createElement('option', { key: value, value, className: 'muxui-text-editor__option' }, value === 'Comic Sans MS, Comic Sans' ? 'Comic Sans' : value[0].toUpperCase() + value.slice(1)))),
      React.createElement('select', { className: 'muxui-text-editor__select', disabled, 'aria-label': labels.textEditorFontSize, value: fontSize, onChange: (event: ChangeEvent<HTMLSelectElement>) => run(editor, { type: 'fontSize', value: event.target.value as TextEditorFontSize }) }, [...FONT_SIZES].map((value) => React.createElement('option', { key: value, value, className: 'muxui-text-editor__option' }, value.replace('px', '')))),
      Separator(),
    ) : null,
    React.createElement(Action, { editor, disabled, callbacks, action: { type: 'bold' }, label: labels.textEditorBold, icon: Bold }),
    React.createElement(Action, { editor, disabled, callbacks, action: { type: 'italic' }, label: labels.textEditorItalic, icon: Italic }),
    markdown
      ? React.createElement(Action, { editor, disabled, callbacks, action: { type: 'strike' }, label: labels.textEditorStrikethrough, icon: Strikethrough })
      : React.createElement(Action, { editor, disabled, callbacks, action: { type: 'underline' }, label: labels.textEditorUnderline, icon: Underline }),
    Separator(),
    markdown ? null : React.createElement(React.Fragment, null,
      React.createElement(ColorPicker, { editor, disabled, callbacks }),
      Separator(),
    ),
    advanced ? React.createElement(React.Fragment, null,
      request(labels.textEditorInsertLink, callbacks.onLinkRequest, linkActions, promptLink, LinkIcon),
      React.createElement(ImagePicker, { editor, disabled, callbacks }),
      Separator(),
    ) : null,
    markdown ? null : React.createElement(React.Fragment, null,
      React.createElement(Action, { editor, disabled, callbacks, action: { type: 'align', value: 'left' }, label: labels.textEditorAlignLeft, icon: AlignLeft }),
      React.createElement(Action, { editor, disabled, callbacks, action: { type: 'align', value: 'center' }, label: labels.textEditorAlignCenter, icon: AlignCenter }),
      React.createElement(Action, { editor, disabled, callbacks, action: { type: 'align', value: 'right' }, label: labels.textEditorAlignRight, icon: AlignRight }),
    ),
    React.createElement(Action, { editor, disabled, callbacks, action: { type: 'bulletList' }, label: labels.textEditorBulletList, icon: List }),
    advanced ? React.createElement(React.Fragment, null,
      Separator(),
      React.createElement(Action, { editor, disabled, callbacks, action: { type: 'generate' }, label: labels.textEditorGenerate, icon: Sparkles }),
    ) : null,
  );
}

function BubbleMenu({ editor, disabled, callbacks, markdown }: PickerProps & { editor: Editor; markdown: boolean }) {
  const labels = useMuxLabels();
  const [hasSelection, setHasSelection] = React.useState(false);
  React.useEffect(() => {
    const update = () => setHasSelection(!editor.state.selection.empty);
    update();
    editor.on('selectionUpdate', update);
    editor.on('transaction', update);
    return () => {
      editor.off('selectionUpdate', update);
      editor.off('transaction', update);
    };
  }, [editor]);
  if (!hasSelection) return null;
  const linkActions: TextEditorActionCallbacks = { setLink: (href) => run(editor, { type: 'link', href }), unsetLink: () => run(editor, { type: 'unlink' }) };
  const requestLink = () => {
    if (callbacks.onLinkRequest) return callbacks.onLinkRequest(linkActions);
    if (typeof window === 'undefined') return false;
    const href = window.prompt(labels.textEditorLinkPrompt);
    if (href === null) return false;
    return href === '' ? linkActions.unsetLink() : linkActions.setLink(href);
  };
  return React.createElement('div', { className: 'muxui-text-editor__bubble-menu', role: 'toolbar', 'aria-label': labels.textEditorSelectionToolbar },
    React.createElement(Action, { editor, disabled, callbacks, action: { type: 'bold' }, label: labels.textEditorBold, icon: Bold }),
    React.createElement(Action, { editor, disabled, callbacks, action: { type: 'italic' }, label: labels.textEditorItalic, icon: Italic }),
    markdown
      ? React.createElement(Action, { editor, disabled, callbacks, action: { type: 'strike' }, label: labels.textEditorStrikethrough, icon: Strikethrough })
      : React.createElement(Action, { editor, disabled, callbacks, action: { type: 'underline' }, label: labels.textEditorUnderline, icon: Underline }),
    React.createElement(IconButton, { className: 'muxui-text-editor__btn', disabled, ...{ 'data-muxui-state-disabled': disabled ? 'true' : undefined }, 'aria-label': labels.textEditorInsertLink, onActivate: requestLink }, React.createElement(LinkIcon, { className: 'muxui-text-editor__icon', size: 16, 'aria-hidden': 'true', focusable: 'false' })),
  );
}

// ─── Selection actions ───────────────────────────────────────────────────────
//
// A bar under a text selection hands the selected range to the caller, who runs
// any transformation and applies the result through `replace` or `insertAfter`.
// Undo history: an applied edit is one closed history event, so Cmd+Z reverts
// it in a single step. Discard undoes that event (restoring the original
// selection and leaving Redo available) instead of stacking a second edit, and
// Keep leaves the event in place.

/** A range of document positions. */
type TextRange = { from: number; to: number };

let rangePainter: { key: PluginKey<TextRange | null>; extension: Extension } | undefined;

/**
 * Paints one range owned by the selection bar, so the selection stays visible while focus is in the bar.
 * Built on first use, so importing the module does no work.
 */
function selectionRangePainter() {
  if (rangePainter) return rangePainter;
  const key = new PluginKey<TextRange | null>('muxuiSelectionRange');
  const extension = Extension.create({
    name: 'muxuiSelectionRange',
    addProseMirrorPlugins() {
      return [new Plugin<TextRange | null>({
        key,
        state: {
          init: () => null,
          apply(transaction, range) {
            const meta = transaction.getMeta(key);
            if (meta !== undefined) return meta.range;
            if (range === null || !transaction.docChanged) return range;
            const from = transaction.mapping.map(range.from, 1);
            const to = transaction.mapping.map(range.to, -1);
            return to > from ? { from, to } : null;
          },
        },
        props: {
          decorations(state) {
            const range = key.getState(state);
            return range && range.to > range.from
              ? DecorationSet.create(state.doc, [Decoration.inline(range.from, range.to, { class: 'muxui-text-editor__selection-range' })])
              : null;
          },
        },
      })];
    },
  });
  rangePainter = { key, extension };
  return rangePainter;
}

// Every attribute the Mux stylesheets scope tokens or direction by. A theme preset applies without a mode
// attribute, so it counts as a scope on its own.
const MUX_RUNTIME_SCOPE_SELECTOR = '[data-muxui-theme], [data-muxui-color-scheme], [data-muxui-contrast], [data-muxui-motion], [data-muxui-density], [data-muxui-direction], [data-muxui-responsive]';

/** The subtree-scoped runtime profile around the editor, if any, so the portaled bar keeps its tokens and direction. */
function runtimeScope(node: Element): Element | undefined {
  const scope = node.closest(MUX_RUNTIME_SCOPE_SELECTOR);
  return scope && scope !== document.documentElement && scope !== document.body ? scope : undefined;
}


const sameRange = (a: TextRange | null, b: TextRange | null) => a === b || (a !== null && b !== null && a.from === b.from && a.to === b.to);
const isThenable = (value: unknown): value is PromiseLike<unknown> => typeof (value as PromiseLike<unknown> | null | undefined)?.then === 'function';
const barControls = (bar: Element) => [...bar.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)')];

function validateSelectionActions(actions: readonly TextEditorSelectionAction[] | undefined): readonly TextEditorSelectionAction[] {
  if (actions === undefined) return [];
  const ids = new Set<string>();
  for (const action of actions) {
    if (!action || typeof action.id !== 'string' || action.id === '' || typeof action.label !== 'string' || action.label === '' || ids.has(action.id)) {
      throw new TypeError('TextEditor selectionActions need a unique id and a nonempty label for every action.');
    }
    ids.add(action.id);
  }
  return actions;
}

/** The selected text range, or null for a caret, a node selection, or an empty document range. */
function readSelectionRange(editor: Editor): TextRange | null {
  const { selection, doc } = editor.state;
  if (selection.empty) return null;
  let { from, to } = selection;
  if (selection instanceof AllSelection) {
    from = Selection.atStart(doc).from;
    to = Selection.atEnd(doc).to;
  } else if (!(selection instanceof TextSelection)) {
    return null;
  }
  return to > from ? { from, to } : null;
}

function takeSnapshot(editor: Editor, { from, to }: TextRange): TextEditorSelectionActions['selection'] {
  const { doc } = editor.state;
  return Object.freeze({ text: doc.textBetween(from, to, '\n'), document: normalizeTextEditorDocument(doc.cut(from, to).toJSON()) });
}

/**
 * Maps `range` through the transaction, or returns null when the transaction changes what the range holds:
 * an edit inside it, or a mark, attribute, or wrapping change that moves no position. Mark steps have empty
 * position maps, so the content with its parents is compared as well.
 */
function mapRange(range: TextRange, transaction: Transaction): TextRange | null {
  let { from, to } = range;
  for (const map of transaction.mapping.maps) {
    let touched = false;
    map.forEach((oldStart, oldEnd) => {
      if (oldStart < to && oldEnd > from) touched = true;
    });
    if (touched) return null;
    from = map.map(from, 1);
    to = map.map(to, -1);
  }
  if (to <= from || !transaction.before.slice(range.from, range.to, true).eq(transaction.doc.slice(from, to, true))) return null;
  return { from, to };
}

function plainTextNodes(schema: Schema, text: string, marks: readonly Mark[] | null): ProseMirrorNode[] {
  const nodes: ProseMirrorNode[] = [];
  text.split(/\r\n|\r|\n/u).forEach((line, index) => {
    if (index > 0) nodes.push(schema.nodes.hardBreak.create());
    if (line) nodes.push(schema.text(line, marks));
  });
  return nodes;
}

const textLength = (doc: ProseMirrorNode) => getText(doc, { blockSeparator: '\n\n', textSerializers: getTextSerializersFromSchema(doc.type.schema) }).length;

/** An edit fits when it leaves the text within `limit` or no longer than it was, so an over-limit document can be edited down. */
function fitsLimit(before: ProseMirrorNode, after: ProseMirrorNode, limit: number | undefined): boolean {
  if (limit === undefined) return true;
  const length = textLength(after);
  return length <= limit || length <= textLength(before);
}

// Marks the transaction that applies the controlled value, which the parent owns and the limit never refuses.
const EXTERNAL_VALUE = 'muxuiExternalValue';

/**
 * Replaces the content with a value from outside, as given. Autolink links no address in it, as the value would then
 * differ from the content and every later render would apply it again. It is one undo step of its own, closed on both
 * sides, so the typing just before and after it is undone apart from it.
 */
function applyOutsideValue(editor: Editor, document: TextEditorDocument) {
  editor.chain().setMeta(EXTERNAL_VALUE, true).setMeta('preventAutolink', true).command(({ tr }) => {
    closeHistory(tr);
    return true;
  }).setContent(document, { emitUpdate: false }).run();
  if (!editor.isDestroyed) editor.view.dispatch(closeHistory(editor.state.tr));
}

/**
 * Text alignment that sets the attribute on the blocks the editor's own command picks, without replacing them. Undo history
 * keeps a caret near what an undo or redo changed, which for a replaced block is past its end, in the next block. An
 * attribute change has no place of its own there, so history keeps the caret the person had.
 */
const textAlignment = /*#__PURE__*/ TextAlign.extend({
  addCommands() {
    return {
      ...this.parent?.(),
      setTextAlign: (alignment: string) => ({ tr, dispatch }) => {
        if (!this.options.alignments.includes(alignment)) return false;
        let aligned = false;
        // Type by type, each from the selection as the type before left it: at a caret, the block it is in; over a range,
        // each block that starts in it and the one it starts in.
        for (const name of this.options.types) {
          const { selection, doc } = tr;
          const blocks: number[] = [];
          for (const { $from: { pos: from }, $to: { pos: to } } of selection.ranges) {
            let start: number | undefined;
            doc.nodesBetween(from, to, (node, pos) => {
              if (node.type.name !== name) return;
              if (selection.empty || pos < from) start = pos;
              else blocks.push(pos);
            });
            if (start !== undefined) blocks.push(start);
          }
          if (dispatch) for (const pos of blocks) tr.setNodeAttribute(pos, 'textAlign', alignment);
          aligned ||= blocks.length > 0;
        }
        return aligned;
      },
    };
  },
});

/** A caret that held marks for typing after a label, in the document it held them in. */
type HeldCaret = { readonly doc: ProseMirrorNode; readonly pos: number; readonly held: readonly Mark[] };

// The held carets kept, newest first, about as many as the undo history keeps steps.
const HELD_CARET_LIMIT = 100;

/**
 * Holds the marks for typing without a link in two places where the next typed text would otherwise extend one. A caret at
 * the start of a block takes the marks of the text after it, so text typed before a link that starts a paragraph would join
 * it, though the start of a link is outside it everywhere else. And an undo or redo brings back the caret after a label the
 * link command inserted but not the marks held for typing there, so it holds the ones that caret carries.
 *
 * Once an undo or redo follows another, or follows a moved caret, history keeps a plain caret near the change in place of
 * the one the person had, so the caret after a label comes back without its marks. The plugin keeps the last state of each
 * caret after a label, in the document it was in, and a caret history puts back at the same place in an equal document
 * holds the marks again. A caret put there any other way, or one a HeldMarksBookmark comes back as without its marks, types
 * as any caret there does, so it clears that state.
 */
function linkTypingBoundary() {
  return Extension.create({
    name: 'muxuiLinkTypingBoundary',
    addProseMirrorPlugins() {
      const key = new PluginKey<readonly HeldCaret[]>('muxuiLinkTypingBoundary');
      const heldAt = (carets: readonly HeldCaret[], { doc, selection }: EditorState) => carets.find((caret) => caret.pos === selection.head && caret.doc.eq(doc));
      return [new Plugin({
        key,
        state: {
          init: (): readonly HeldCaret[] => [],
          apply(tr, carets, _previous, state) {
            const { selection, doc } = state;
            if (!selection.empty) return carets;
            if (selection instanceof HeldMarksSelection) {
              const [last] = carets;
              if (last && last.doc === doc && last.pos === selection.head && last.held === selection.held) return carets;
              const replaced = heldAt(carets, state);
              return [{ doc, pos: selection.head, held: selection.held }, ...carets.filter((caret) => caret !== replaced)].slice(0, HELD_CARET_LIMIT);
            }
            if (!(tr.docChanged || tr.selectionSet) || (isHistoryTransaction(tr) && !(selection instanceof ReleasedCaretSelection))) return carets;
            const cleared = heldAt(carets, state);
            return cleared ? carets.filter((caret) => caret !== cleared) : carets;
          },
        },
        appendTransaction(transactions, _previous, state) {
          const type = state.schema.marks.link;
          const { selection, storedMarks } = state;
          if (!type || storedMarks || !selection.empty) return null;
          if (selection instanceof HeldMarksSelection) return state.tr.setStoredMarks(selection.held);
          const caret = transactions.some(isHistoryTransaction) ? heldAt(key.getState(state) ?? [], state) : undefined;
          // Selection only, so history leaves the undo or redo as it recorded it.
          if (caret) return state.tr.setSelection(new HeldMarksSelection(selection.$head, caret.held)).setStoredMarks(caret.held);
          const { $from } = selection;
          const marks = $from.marks();
          return $from.parentOffset === 0 && type.isInSet(marks) ? state.tr.setStoredMarks(type.removeFromSet(marks)) : null;
        },
      })];
    },
  });
}

/**
 * Undo and redo bring back a document as it was, so autolink, which reads each changed range again, links nothing in what
 * they bring back. Without this, redoing a value from outside would link an address in it that the value left unlinked.
 */
function historyAsItWas() {
  return Extension.create({
    name: 'muxuiHistoryAsItWas',
    dispatchTransaction({ transaction, next }) {
      if (isHistoryTransaction(transaction)) transaction.setMeta('preventAutolink', true);
      next(transaction);
    },
  });
}

/**
 * Holds the images a paste or a drop brings in to the address rule, on the slice the editor is about to insert: an image
 * keeps its address in the normalized form, or, where the rule refuses the address, leaves its description. Links are
 * held after they land, by `addedAddresses`.
 */
function pastedAddresses() {
  return Extension.create({
    name: 'muxuiPastedAddresses',
    addProseMirrorPlugins() {
      return [new Plugin({
        key: new PluginKey('muxuiPastedAddresses'),
        props: { transformPasted: (slice) => new Slice(heldAddresses(slice.content), slice.openStart, slice.openEnd) },
      })];
    },
  });
}

/**
 * Holds each link a transaction leaves in what it changes, as autolink, a paste rule, a paste, a drop or a command add
 * them, to the address rule: every node the link covers, a hard break included, takes the normalized form, or loses the
 * link where the rule refuses it. One address per link keeps it one link where a drop brings back part of it. It reads
 * the document the transactions leave, so an undo that takes a link away is not given one back.
 */
function addedAddresses() {
  return Extension.create({
    name: 'muxuiAddedAddresses',
    addProseMirrorPlugins() {
      return [new Plugin({
        key: new PluginKey('muxuiAddedAddresses'),
        appendTransaction(transactions, previous, state) {
          const { link } = state.schema.marks;
          if (!link || !transactions.some((transaction) => transaction.docChanged)) return null;
          const transform = combineTransactionSteps(previous.doc, [...transactions]);
          const { tr } = state;
          transform.steps.forEach((step, index) => {
            const mapping = transform.mapping.slice(index);
            for (const [from, to] of stepRanges(step)) {
              state.doc.nodesBetween(mapping.map(from, -1), mapping.map(to, 1), (node, pos) => {
                const mark = link.isInSet(node.marks);
                const href = mark ? normalizeAddress(mark.attrs.href, 'link') : undefined;
                if (!mark || href === mark.attrs.href) return;
                if (href === null) tr.removeMark(pos, pos + node.nodeSize, mark);
                else tr.addMark(pos, pos + node.nodeSize, link.create({ ...mark.attrs, href }));
              });
            }
          });
          return tr.steps.length > 0 ? tr : null;
        },
      })];
    },
  });
}

/**
 * The ranges a step changes, in the document before it: a step that replaces content or changes marks names its range,
 * and a set of mark steps, as undo and redo make, holds several. A step that carries only a position, such as
 * `AddNodeMarkStep`, is skipped: nothing adds a link with one today.
 */
function stepRanges(step: Step): Array<readonly [number, number]> {
  if ('steps' in step && Array.isArray(step.steps)) return step.steps.filter((inner) => inner instanceof Step).flatMap(stepRanges);
  return 'from' in step && 'to' in step && typeof step.from === 'number' && typeof step.to === 'number' ? [[step.from, step.to]] : [];
}

/**
 * The content with each image address held to the address rule, as `pastedAddresses` holds a paste. Content
 * with nothing to change is returned as it is, so a slice keeps its open edges, such as a list item cut before its first
 * paragraph.
 */
function heldAddresses(content: Fragment): Fragment {
  const nodes: ProseMirrorNode[] = [];
  let changed = false;
  content.forEach((node) => {
    const held = heldAddress(node);
    if (held !== node) changed = true;
    if (held) nodes.push(held);
  });
  return changed ? Fragment.fromArray(nodes) : content;
}

/** The node with its image addresses held to the rule: itself where nothing changes, or null where a refused image goes. */
function heldAddress(node: ProseMirrorNode): ProseMirrorNode | null {
  const { schema } = node.type;
  if (node.type === schema.nodes.image) {
    const src = normalizeAddress(node.attrs.src, 'image');
    if (src !== null) return src === node.attrs.src ? node : node.type.create({ ...node.attrs, src }, null, node.marks);
    const alt = typeof node.attrs.alt === 'string' ? node.attrs.alt.slice(0, 1_000) : '';
    return alt ? schema.nodes.paragraph.create(null, schema.text(alt)) : null;
  }
  if (node.isLeaf) return node;
  const inner = heldAddresses(node.content);
  if (inner === node.content) return node;
  // A block whose only content was an image that went keeps what its kind needs, such as an empty paragraph in a quote.
  return inner.childCount > 0 ? node.copy(inner) : node.type.createAndFill(node.attrs, null, node.marks);
}

/**
 * The image node. It reads every image in HTML, a `data:` one included, with its address held to the rule, so that a
 * pasted image whose address the rule refuses reaches `pastedAddresses` and leaves its description. Its
 * `![description](address)` input rule leaves a refused address as the text typed.
 */
function editorImage() {
  return Image.extend({
    parseHTML() {
      return [{ tag: 'img[src]' }];
    },
    addAttributes() {
      const attributes = this.parent?.() ?? {};
      return { ...attributes, src: { ...attributes.src, parseHTML: (element: HTMLElement) => normalizeAddress(element.getAttribute('src'), 'image') } };
    },
    addInputRules() {
      const rule = nodeInputRule({ find: imageInputRegex, type: this.type, getAttributes: ([, , alt, src, title]) => ({ src: normalizeAddress(src, 'image'), alt, title }) });
      return [new InputRule({ find: rule.find, handler: (props) => (normalizeAddress(props.match[3], 'image') === null ? null : rule.handler(props)) })];
    },
  });
}

/**
 * Refuses an edit past the limit before it applies, so it never reaches the document, onChange, or undo history.
 * Paste rules shorten the text after the edit (`**abc**` becomes bold `abc`), so an edit that does not fit as it
 * arrives is replayed once to judge the finished text.
 */
function characterLimitFilter(limitRef: { readonly current: number | undefined }) {
  // The edit being replayed, so its own filter pass and the transactions appended to it are not replayed again.
  let replaying: Transaction | null = null;
  return Extension.create({
    name: 'muxuiCharacterLimit',
    addProseMirrorPlugins() {
      return [new Plugin({
        key: new PluginKey('muxuiCharacterLimit'),
        filterTransaction(transaction, state) {
          if (transaction === replaying) return true;
          // Undo and redo only revisit states the filter already accepted.
          if (!transaction.docChanged || isHistoryTransaction(transaction) || transaction.getMeta(EXTERNAL_VALUE) === true) return true;
          const limit = limitRef.current;
          if (fitsLimit(state.doc, transaction.doc, limit)) return true;
          if (replaying) return false;
          // Replaying runs the paste rules twice. They swap their stored paste event after a match, and no rule here reads it.
          replaying = transaction;
          try {
            return fitsLimit(state.doc, state.applyTransaction(transaction).state.doc, limit);
          } finally {
            replaying = null;
          }
        },
      })];
    },
  });
}

/**
 * Builds one closed history event that replaces the range or inserts after it, or returns null when the
 * content is invalid, cannot be placed, or would exceed the character limit.
 */
function buildEdit(editor: Editor, { from, to }: TextRange, mode: 'replace' | 'insertAfter', content: string | TextEditorDocument, limit: number | undefined): { transaction: Transaction; range: TextRange } | null {
  const { state } = editor;
  const { schema } = state;
  const isText = typeof content === 'string';
  // An invalid document is refused as given; normalizing it first would turn it into an empty paragraph.
  if (!isText && !isTextEditorDocument(content)) return null;
  const transaction = closeHistory(state.tr);
  let range: TextRange;
  try {
    // The Markdown preset, whose schema has no underline, takes a document without what it leaves out.
    const normalized = isText ? null : normalizeTextEditorDocument(content);
    const blocks = normalized === null ? null : Fragment.fromJSON(schema, (schema.marks.underline ? normalized : markdownDocument(normalized)).content);
    // Plain text takes the formatting at the start of the selection, wherever it is inserted.
    const marks = isText ? transaction.doc.resolve(from).marksAcross(transaction.doc.resolve(to)) ?? [] : null;
    if (mode === 'replace') {
      if (isText) transaction.replaceWith(from, to, plainTextNodes(schema, content, marks));
      else transaction.replaceRange(from, to, Slice.maxOpen(blocks!));
      range = { from: transaction.mapping.map(from, -1), to: transaction.mapping.map(to, 1) };
    } else {
      let at = to;
      if (isText) {
        transaction.replaceWith(at, at, plainTextNodes(schema, content, marks));
      } else {
        const $to = transaction.doc.resolve(to);
        at = $to.depth === 0 ? to : $to.after();
        transaction.replaceRange(at, at, new Slice(blocks!, 0, 0));
      }
      range = { from: at, to: transaction.mapping.map(at, 1) };
      // Nothing before the insertion point moved, so the selection stays where it was.
      transaction.setSelection(TextSelection.create(transaction.doc, from, to));
    }
  } catch {
    return null;
  }
  if (!transaction.docChanged) return null;
  // The same rule the editor's transaction filter applies, so a refused edit reports false rather than being dropped.
  if (!fitsLimit(state.doc, transaction.doc, limit)) return null;
  return { transaction, range };
}

/**
 * One request at a time. A session holds the request, its range, and an
 * AbortController, and moves idle -> pending -> review or error. A transaction
 * that edits inside the range makes the session stale; one outside only moves
 * the range. During review, any outside edit keeps the change.
 */
type SelectionRequestHandler = NonNullable<TextEditorOwnProps['onSelectionRequest']>;
type SelectionSnapshot = TextEditorSelectionActions['selection'];

/** One selection request in flight or under review. */
type SelectionRecord = {
  request: TextEditorSelectionRequest;
  origin: TextRange;
  range: TextRange;
  status: 'idle' | 'pending' | 'review' | 'error';
  edit: { before: ProseMirrorNode } | null;
  snapshot: SelectionSnapshot;
  controller: AbortController;
};

type SelectionControllerOptions = {
  getLimit: () => number | undefined;
  getOnRequest: () => SelectionRequestHandler | undefined;
  notify: () => void;
  onClose: () => void;
};

function createSelectionController(editor: Editor, { getLimit, getOnRequest, notify, onClose }: SelectionControllerOptions) {
  let session: SelectionRecord | null = null;
  let ownEdit = false;
  const inOwnEdit = <Result,>(callback: () => Result): Result => {
    ownEdit = true;
    try { return callback(); } finally { ownEdit = false; }
  };

  function end(record: SelectionRecord) {
    if (session !== record) return;
    session = null;
    record.controller.abort();
    notify();
  }

  function applyEdit(record: SelectionRecord, mode: 'replace' | 'insertAfter', content: string | TextEditorDocument) {
    if (session !== record || record.edit || record.controller.signal.aborted || editor.isDestroyed || !editor.isEditable) return false;
    const edit = buildEdit(editor, record.range, mode, content, getLimit());
    if (!edit) return false;
    const before = editor.state.doc;
    const { range, status } = record;
    // Mark the request applied first: dispatching reports the change, and a handler may call replace again.
    record.edit = { before };
    record.range = edit.range;
    record.status = 'review';
    try {
      inOwnEdit(() => {
        editor.view.dispatch(edit.transaction);
        // Edits after this one start a new history event, whatever the timing.
        editor.view.dispatch(closeHistory(editor.state.tr));
      });
    } catch (error) {
      if (editor.state.doc.eq(before)) {
        record.edit = null;
        record.range = range;
        record.status = status;
      }
      throw error;
    } finally {
      notify();
    }
    return true;
  }

  function settle(record: SelectionRecord) {
    if (session !== record || record.status !== 'pending') return;
    record.status = 'idle';
    notify();
  }

  function fail(record: SelectionRecord) {
    if (session !== record || record.controller.signal.aborted || record.status === 'review') return;
    record.status = 'error';
    notify();
  }

  function start(request: TextEditorSelectionRequest, reuse?: { range: TextRange; snapshot: SelectionSnapshot }) {
    const range = reuse?.range ?? readSelectionRange(editor);
    if (!range || editor.isDestroyed || !editor.isEditable) return;
    if (session) end(session);
    const record: SelectionRecord = {
      request,
      origin: range,
      range,
      status: 'idle',
      edit: null,
      snapshot: reuse?.snapshot ?? takeSnapshot(editor, range),
      controller: new AbortController(),
    };
    session = record;
    let result: void | Promise<unknown> | undefined;
    try {
      result = getOnRequest()?.(request, {
        selection: record.snapshot,
        signal: record.controller.signal,
        replace: (content) => applyEdit(record, 'replace', content),
        insertAfter: (content) => applyEdit(record, 'insertAfter', content),
        close: () => {
          if (session !== record) return;
          end(record);
          onClose();
        },
      });
    } catch {
      fail(record);
      return;
    }
    if (isThenable(result)) {
      if (record.status === 'idle') record.status = 'pending';
      Promise.resolve(result).then(() => settle(record), () => fail(record));
    }
    notify();
  }

  /** Undoes the applied edit and reselects its original range. */
  function restore(record: SelectionRecord) {
    const { before } = record.edit!;
    inOwnEdit(() => {
      editor.commands.undo();
      if (!editor.state.doc.eq(before)) {
        const { tr } = editor.state;
        editor.view.dispatch(tr.replace(0, tr.doc.content.size, new Slice(before.content, 0, 0)));
      }
      const { tr } = editor.state;
      editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, record.origin.from, record.origin.to)));
    });
  }

  return {
    get session() { return session; },
    start,
    cancel: end,
    keep: end,
    discard(record: SelectionRecord) {
      if (session !== record || !record.edit) return;
      restore(record);
      end(record);
    },
    retry(record: SelectionRecord) {
      if (session !== record) return;
      const { request, snapshot, origin, edit } = record;
      if (edit) restore(record);
      end(record);
      start(request, { snapshot, range: origin });
    },
    transacted(transaction: Transaction) {
      const record = session;
      if (ownEdit || !record || !transaction.docChanged) return;
      if (record.status === 'review') {
        end(record);
        return;
      }
      const range = mapRange(record.range, transaction);
      if (!range) {
        end(record);
        return;
      }
      record.range = range;
      if (!record.edit) record.origin = range;
    },
    dispose() {
      if (session) end(session);
    },
  };
}

/** A rectangle in viewport coordinates. */
type Rect = { left: number; top: number; width: number; height: number };

function measureRange(editor: Editor, { from, to }: TextRange): Rect {
  try {
    const start = editor.view.coordsAtPos(from, 1);
    const end = editor.view.coordsAtPos(to, -1);
    const content = editor.view.dom.getBoundingClientRect();
    const singleLine = Math.abs(start.top - end.top) < 2;
    const left = singleLine ? Math.min(start.left, end.left) : content.left;
    const right = singleLine ? Math.max(start.left, end.left) : content.right;
    const top = Math.min(start.top, end.top);
    return { left, top, width: right - left, height: Math.max(start.bottom, end.bottom) - top };
  } catch {
    // Layout is unavailable, for example before the editor mounts or in jsdom.
    return { left: 0, top: 0, width: 0, height: 0 };
  }
}

const sameRect = (a: Rect | null, b: Rect | null) => a !== null && b !== null && a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;

const e = React.createElement;
const barIcon = (Icon: LucideIcon, ...extra: string[]) => e(Icon, { className: ['muxui-text-editor__icon', ...extra].join(' '), size: 16, 'aria-hidden': 'true', focusable: 'false' });

type SelectionActionsProps = {
  editor: Editor;
  enabled: boolean;
  actions: readonly TextEditorSelectionAction[] | undefined;
  instruction: boolean;
  onRequest: SelectionRequestHandler;
  limitRef: { readonly current: number | undefined };
};

function SelectionActions({ editor, enabled, actions: actionsProp, instruction, onRequest, limitRef }: SelectionActionsProps) {
  const labels = useMuxLabels();
  const actions = React.useMemo(() => validateSelectionActions(actionsProp), [actionsProp]);
  const [selection, setSelection] = React.useState(() => readSelectionRange(editor));
  const [focusWithin, setFocusWithin] = React.useState(() => editor.isFocused);
  const [barFocused, setBarFocused] = React.useState(false);
  const [dismissedKey, setDismissedKey] = React.useState<string | null>(null);
  const [expanded, setExpanded] = React.useState(false);
  const [draft, setDraft] = React.useState('');
  const [anchor, setAnchor] = React.useState<Rect | null>(null);
  const [anchorElement, setAnchorElement] = React.useState<HTMLSpanElement | null>(null);
  // The toolbar portals into the nearest runtime scope, which can lie outside an overlay the editor sits in (a Dialog's
  // panel does not take the toolbar, which it would clip), so like every overlay it reflects a reduced-motion result,
  // read from the editor, onto the shared marker.
  const [popover, setPopover] = React.useState<HTMLElement | null>(null);
  React.useLayoutEffect(() => {
    if (!popover) return undefined;
    const disconnect = observeReducedMotion(popover, editor.view.dom, (reduced) => popover.toggleAttribute('data-muxui-motion-reduced', reduced));
    return () => {
      disconnect();
      popover.removeAttribute('data-muxui-motion-reduced');
    };
  }, [editor, popover]);
  const [, refresh] = React.useReducer((count: number) => count + 1, 0);
  const barRef = React.useRef<HTMLDivElement>(null);
  const focusWasInBar = React.useRef(false);
  const frame = React.useRef(0);
  const onRequestRef = React.useRef(onRequest);
  const latest = React.useRef({} as { phase: SelectionRecord['status']; show: boolean; range: TextRange | null; rangeKey: string; record: SelectionRecord | null });
  onRequestRef.current = onRequest;

  const dismissSelection = () => {
    const current = readSelectionRange(editor);
    setDismissedKey(current ? `${current.from}:${current.to}` : null);
  };
  // A control that has focus when the bar changes may be replaced, so remember it to hand focus on afterwards.
  const rememberFocus = () => {
    focusWasInBar.current = focusWasInBar.current || Boolean(barRef.current?.contains(document.activeElement));
  };
  const controller = React.useMemo(() => createSelectionController(editor, {
    getLimit: () => limitRef.current,
    getOnRequest: () => onRequestRef.current,
    notify: () => {
      rememberFocus();
      refresh();
    },
    // close() hides the bar until the selection changes, like Escape at rest.
    onClose: () => dismissSelection(),
  }), [editor, limitRef]);

  const record = controller.session;
  const phase = record?.status ?? 'idle';
  const live = phase !== 'idle';
  const range = live ? record!.range : selection;
  const rangeKey = range ? `${range.from}:${range.to}` : '';
  // A dismissal lasts until the selection changes, so the first change after it, even a collapse, ends it.
  const selectionKey = selection ? `${selection.from}:${selection.to}` : '';
  React.useEffect(() => {
    if (dismissedKey !== null && dismissedKey !== selectionKey) setDismissedKey(null);
  }, [dismissedKey, selectionKey]);
  const show = enabled && range !== null && (live || ((instruction || actions.length > 0) && focusWithin && dismissedKey !== rangeKey));
  const highlight = show && (barFocused || live) ? range : null;
  latest.current = { phase, show, range, rangeKey, record };

  const focusEditor = () => {
    focusWasInBar.current = false;
    editor.view.focus();
  };

  React.useEffect(() => {
    const onTransaction = ({ transaction }: EditorEvents['transaction']) => {
      controller.transacted(transaction);
      const next = readSelectionRange(editor);
      setSelection((current) => (sameRange(current, next) ? current : next));
      measure();
    };
    editor.on('transaction', onTransaction);
    return () => {
      editor.off('transaction', onTransaction);
      controller.dispose();
    };
  }, [controller, editor]);

  React.useEffect(() => {
    if (!enabled) controller.dispose();
  }, [controller, enabled]);

  // Whether focus is in the editor, its toolbar, or the bar.
  React.useEffect(() => {
    const surface = (node: EventTarget | null) => node instanceof Node && (editor.view.dom.closest('.muxui-text-editor')?.contains(node) || barRef.current?.contains(node));
    const onFocusIn = (event: FocusEvent) => setFocusWithin(Boolean(surface(event.target)));
    const onFocusOut = (event: FocusEvent) => { if (!surface(event.relatedTarget)) setFocusWithin(false); };
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, [editor]);

  function measure() {
    const { show: visible, range: current } = latest.current;
    setAnchor((previous) => {
      const next = visible && current ? measureRange(editor, current) : null;
      return sameRect(previous, next) ? previous : next;
    });
  }
  function scheduleMeasure() {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      measure();
    });
  }
  React.useLayoutEffect(measure, [show, range?.from, range?.to]);
  React.useEffect(() => {
    if (!show) return undefined;
    window.addEventListener('scroll', scheduleMeasure, true);
    window.addEventListener('resize', scheduleMeasure);
    return () => {
      window.removeEventListener('scroll', scheduleMeasure, true);
      window.removeEventListener('resize', scheduleMeasure);
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
  }, [show]);

  // Paint the range while focus is in the bar or a request owns it.
  React.useEffect(() => {
    if (editor.isDestroyed) return;
    const { key } = selectionRangePainter();
    if (!sameRange(key.getState(editor.state)!, highlight)) editor.view.dispatch(editor.state.tr.setMeta(key, { range: highlight }));
  }, [editor, highlight?.from, highlight?.to]);

  // The painted range belongs to this bar, so removing the bar removes it.
  React.useEffect(() => () => {
    if (editor.isDestroyed) return;
    const { key } = selectionRangePainter();
    if (key.getState(editor.state)) editor.view.dispatch(editor.state.tr.setMeta(key, { range: null }));
  }, [editor]);

  // Keep focus in the bar when its content changes underneath the focused control.
  React.useLayoutEffect(() => {
    if (!focusWasInBar.current) return;
    focusWasInBar.current = false;
    const bar = barRef.current;
    if (bar && !bar.contains(document.activeElement)) barControls(bar)[0]?.focus();
  });

  // Alt+F10 enters the bar; Escape hides it, or cancels a request, from the editor.
  React.useEffect(() => {
    const dom = editor.view.dom;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      const { show: visible, phase: current, rangeKey: key, record: active } = latest.current;
      if (event.key === 'F10' && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        const first = barRef.current && barControls(barRef.current)[0];
        if (first) {
          event.preventDefault();
          first.focus();
        }
      } else if (event.key === 'Escape' && visible && !event.defaultPrevented) {
        if (current === 'pending' || current === 'error') controller.cancel(active!);
        else if (current === 'idle') setDismissedKey(key);
        else return;
        event.preventDefault();
        event.stopPropagation();
      }
    };
    dom.addEventListener('keydown', onKeyDown, true);
    return () => dom.removeEventListener('keydown', onKeyDown, true);
  }, [controller, editor]);

  const send = (request: TextEditorSelectionRequest) => {
    setExpanded(false);
    controller.start(request);
  };
  const toggleExpanded = () => {
    rememberFocus();
    setExpanded((value) => !value);
  };
  const sendInstruction = () => {
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    send({ type: 'instruction', text });
  };
  const leave = (action: () => void) => {
    action();
    focusEditor();
  };

  const onBarKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    // Keys that drive an IME composition belong to the field, as in the editor handler above.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (phase === 'pending' || phase === 'error') controller.cancel(record!);
      focusEditor();
      return;
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      focusEditor();
      return;
    }
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const controls = barControls(event.currentTarget);
    const index = controls.indexOf(document.activeElement as HTMLElement);
    if (index < 0) return;
    const forward = (event.key === 'ArrowRight') !== (getComputedStyle(event.currentTarget).direction === 'rtl');
    const target = event.target;
    if (target instanceof HTMLInputElement) {
      // Inside the field, arrows move the caret and only leave it at either end.
      if (event.key === 'Home' || event.key === 'End' || target.selectionStart !== target.selectionEnd) return;
      if (forward ? target.selectionStart !== target.value.length : target.selectionStart !== 0) return;
    }
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? controls.length - 1 : index + (forward ? 1 : -1);
    controls[next]?.focus();
  };

  // TypeScript accepts a key a component does not name only from a spread; React Aria's Button reads preventFocusOnPress.
  const button = (key: string, props: Pick<ButtonProps, 'variant' | 'onActivate'>, ...children: ReactNode[]) => e(Button, { key, variant: 'ghost', size: 'sm', ...{ preventFocusOnPress: true }, ...props }, e('span', { className: 'muxui-text-editor__selection-content' }, ...children));
  const iconButton = (key: string, label: string, Icon: LucideIcon, props: Pick<ButtonProps, 'variant' | 'onActivate' | 'aria-expanded'>) => e(IconButton, { key, 'aria-label': label, size: 'sm', ...{ preventFocusOnPress: true }, ...props }, barIcon(Icon));

  let content: ReactNode[];
  let label = '';
  if (phase === 'pending') {
    const action = record!.request.type === 'action' ? actions.find(({ id }) => id === (record!.request as Extract<TextEditorSelectionRequest, { type: 'action' }>).id) : undefined;
    label = action?.pendingLabel ?? labels.textEditorEditPending;
    content = [
      e('span', { key: 'pending', className: 'muxui-text-editor__selection-pending' }, barIcon(Sparkles), e('span', { className: 'muxui-text-editor__selection-label' }, label)),
      button('cancel', { onActivate: () => leave(() => controller.cancel(record!)) }, labels.textEditorCancel),
    ];
  } else if (phase === 'review') {
    label = labels.textEditorEditReady;
    content = [
      // The text stays selected, so keep the bar closed until the selection changes.
      button('keep', { variant: 'primary', onActivate: () => leave(() => { dismissSelection(); controller.keep(record!); }) }, barIcon(Check), labels.textEditorKeep),
      button('discard', { onActivate: () => leave(() => controller.discard(record!)) }, barIcon(X, 'muxui-text-editor__discard-icon'), labels.textEditorDiscard),
      e('div', { key: 'divider', className: 'muxui-text-editor__separator', 'aria-hidden': 'true' }),
      iconButton('retry', labels.textEditorTryAgain, RotateCw, { onActivate: () => controller.retry(record!) }),
    ];
  } else if (phase === 'error') {
    label = labels.textEditorEditFailed;
    content = [
      e('span', { key: 'message', className: 'muxui-text-editor__selection-message' }, labels.textEditorEditFailed),
      button('retry', { onActivate: () => controller.retry(record!) }, labels.textEditorTryAgain),
      button('dismiss', { onActivate: () => leave(() => controller.cancel(record!)) }, labels.textEditorDismiss),
    ];
  } else {
    const overflow = actions.filter((action) => action.overflow);
    const typing = instruction && draft !== '';
    const visible = expanded ? actions : actions.filter((action) => !action.overflow);
    content = [];
    if (instruction && !expanded) {
      content.push(e('input', {
        key: 'input',
        className: 'muxui-text-editor__selection-input',
        type: 'text',
        value: draft,
        placeholder: labels.textEditorDescribeEdits,
        'aria-label': labels.textEditorDescribeEdits,
        autoComplete: 'off',
        enterKeyHint: 'send',
        onChange: (event: ChangeEvent<HTMLInputElement>) => setDraft(event.target.value),
        onKeyDown: (event: ReactKeyboardEvent<HTMLInputElement>) => {
          // A key that confirms an IME candidate reports isComposing, or keyCode 229 in Safari.
          if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229) return;
          event.preventDefault();
          sendInstruction();
        },
      }));
    }
    if (typing) {
      content.push(iconButton('send', labels.textEditorSend, ArrowUp, { variant: 'primary', onActivate: sendInstruction }));
    } else {
      if (instruction && !expanded && visible.length > 0) content.push(e('div', { key: 'divider-start', className: 'muxui-text-editor__separator', 'aria-hidden': 'true' }));
      for (const action of visible) {
        content.push(button(`action-${action.id}`, { onActivate: () => send({ type: 'action', id: action.id }) },
          action.icon === undefined ? null : e('span', { className: 'muxui-text-editor__selection-icon', 'aria-hidden': 'true' }, action.icon), action.label));
      }
      if (overflow.length > 0) {
        content.push(e('div', { key: 'divider-end', className: 'muxui-text-editor__separator', 'aria-hidden': 'true' }));
        content.push(iconButton('more', expanded ? labels.textEditorFewerActions : labels.textEditorMoreActions, expanded ? ChevronLeft : ChevronRight, { 'aria-expanded': expanded, onActivate: toggleExpanded }));
      }
    }
  }

  // React Aria sets the popover direction from the locale, so the bar takes the editor's own direction.
  const direction = show && getComputedStyle(editor.view.dom).direction === 'rtl' ? 'rtl' : 'ltr';
  const anchorKey = anchor ? `${anchor.left}|${anchor.top}|${anchor.width}|${anchor.height}` : '';
  const anchorRef = React.useMemo(() => ({ current: anchorElement }), [anchorElement]);
  return e(React.Fragment, null,
    e(VisuallyHidden, { elementType: 'div', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' }, show ? label : ''),
    show && anchor && typeof document !== 'undefined' ? createPortal(e('span', {
      // A new element per position makes the popover measure its anchor again.
      key: anchorKey,
      ref: setAnchorElement,
      className: 'muxui-text-editor__selection-anchor',
      'aria-hidden': 'true',
      style: { position: 'fixed', left: anchor.left, top: anchor.top, width: anchor.width, height: anchor.height, visibility: 'hidden', pointerEvents: 'none' },
    }), document.body) : null,
    show && anchorElement ? e(AriaPopover, {
      ref: setPopover,
      isOpen: true,
      onOpenChange: () => {},
      triggerRef: anchorRef,
      isNonModal: true,
      isKeyboardDismissDisabled: true,
      // The bar moves focus itself, so the popover must not restore it when the bar goes away.
      ...{ disableFocusManagement: true },
      UNSTABLE_portalContainer: show ? runtimeScope(editor.view.dom) : undefined,
      placement: 'bottom',
      offset: 6,
      containerPadding: 8,
      shouldFlip: true,
      className: 'muxui-text-editor__selection-popover',
    }, e('div', {
      ref: barRef,
      role: 'toolbar',
      dir: direction,
      'aria-label': labels.textEditorSelectionActions,
      'aria-orientation': 'horizontal',
      'aria-busy': phase === 'pending' ? 'true' : undefined,
      className: 'muxui-text-editor__selection-actions',
      'data-muxui-phase': phase,
      'data-muxui-instruction': instruction && !expanded && phase === 'idle' ? '' : undefined,
      onKeyDown: onBarKeyDown,
      // Pressing the bar must not move focus out of the editor, except into the field.
      onMouseDown: (event) => { if (!(event.target instanceof HTMLInputElement)) event.preventDefault(); },
      onFocus: () => setBarFocused(true),
      onBlur: (event) => { if (!event.currentTarget.contains(event.relatedTarget)) setBarFocused(false); },
    }, content)) : null);
}

/**
 * Names a non-empty placeholder on the textbox as aria-placeholder while the document is empty and editable, the states
 * in which Tiptap's Placeholder marks the empty editor. The drawn copy is generated text that the stylesheet gives empty
 * alternative text, so it is not read as the content.
 */
function placeholderLabel(placeholderRef: { readonly current: string }) {
  return Extension.create({
    name: 'muxuiPlaceholderLabel',
    addProseMirrorPlugins() {
      const { editor } = this;
      return [new Plugin({
        key: new PluginKey('muxuiPlaceholderLabel'),
        props: {
          attributes: (state): EditorAttributes => {
            const placeholder = placeholderRef.current;
            return placeholder && editor.isEditable && isNodeEmpty(state.doc) ? { 'aria-placeholder': placeholder } : {};
          },
        },
      })];
    },
  });
}

// Re-renders only when the character count changes, for every transaction in either mode.
function CharactersLeft({ editor, limit }: { editor: Editor | null; limit: number }) {
  const labels = useMuxLabels();
  const length = React.useSyncExternalStore(
    React.useCallback((notify: () => void) => {
      editor?.on('transaction', notify);
      return () => { editor?.off('transaction', notify); };
    }, [editor]),
    () => editor?.getText().length ?? 0,
    () => 0,
  );
  const left = Math.max(0, limit - length);
  return labels.textEditorCharactersLeft(left);
}

/**
 * Whether two documents are the same value: equal as the editor's schema builds them, which orders marks, joins text with
 * the same marks and fills in the attributes a document leaves out, or apart only by the empty paragraph the editor adds
 * after a final block that is not a paragraph, so the caret can go below it. The editor adds it with its first
 * transaction, an edit of nobody's, so a document with it and one without it are the same value.
 */
function sameValue(schema: Schema, a: TextEditorDocument, b: TextEditorDocument): boolean {
  const blocks = (document: TextEditorDocument) => {
    const { content } = schema.nodeFromJSON(document);
    const last = content.lastChild;
    const before = content.childCount > 1 ? content.child(content.childCount - 2) : null;
    return last && before && before.type.name !== 'paragraph' && last.eq(schema.nodes.paragraph.create()) ? content.cut(0, content.size - last.nodeSize) : content;
  };
  return blocks(a).eq(blocks(b));
}

/** What the Markdown value mode keeps between renders. */
type MarkdownMemory = {
  /** The Markdown of each document the editor has held, and the Markdown it writes once read back, found when first needed. */
  readonly written: WeakMap<ProseMirrorNode, { readonly markdown: string; reread?: string }>;
  /** The last value from outside that differed from the editor's, the document it reads as, and the Markdown that writes. */
  outside: { readonly markdown: string; readonly document: TextEditorDocument; readonly reread: string } | null;
  /** The Markdown last reported or taken from outside, from which `onChange` reports a change. */
  reported: string;
};

/** The document Markdown reads as, held as the Markdown preset holds it. */
const readMarkdown = (converters: TextEditorMarkdown, text: string) => markdownDocument(normalizeTextEditorDocument(converters.fromMarkdown(text)));

/** The Markdown of a document the editor holds, written once for it. */
function writtenMarkdown(memory: MarkdownMemory, converters: TextEditorMarkdown, doc: ProseMirrorNode) {
  let written = memory.written.get(doc);
  if (written === undefined) {
    written = { markdown: converters.toMarkdown(normalizeTextEditorDocument(doc.toJSON())) };
    memory.written.set(doc, written);
  }
  return written;
}

// The published type of the component: `Root` is a writable self-alias, as before the move.
type TextEditorComponent = ForwardRefExoticComponent<TextEditorProps & RefAttributes<TextEditorHandle>> & { Root: TextEditorComponent };

/** Rich editing through Mux-owned document and command values; Tiptap stays internal. */
export const TextEditor: TextEditorComponent = /*#__PURE__*/ (() => {
const TextEditor = React.forwardRef<TextEditorHandle, TextEditorProps>(function TextEditor({
  value, defaultValue, onChange, disabled = false, invalid = false, placeholder = '', limit,
  toolbar = 'simple', floating = false, bubbleMenu = false, onLinkRequest, onImageRequest, onColorRequest, onGenerate,
  selectionActions, selectionInstruction = true, onSelectionRequest,
  autoFocus = false, onReady, onFormattingChange, minRows, maxRows, preset = 'rich', markdown,
  label, description, errorMessage, required = false, readOnly = false,
  id, 'aria-label': ariaLabel, 'aria-labelledby': ariaLabelledby, 'aria-describedby': ariaDescribedby,
  'aria-errormessage': ariaErrormessage, 'aria-invalid': ariaInvalid, 'aria-required': ariaRequired,
  'aria-disabled': ariaDisabled, 'aria-readonly': ariaReadonly, className, style, ...props
}, ref) {
  // An omitted value is normalized like any other, so the editor never holds the shared `emptyDocument` itself.
  const initialValue = defaultValue === undefined ? emptyDocument : defaultValue;
  const initial = React.useMemo(() => normalizeTextEditorDocument(initialValue), [initialValue]);
  // Tiptap keeps the schema it was created with, so the first mount settles the preset and the Markdown value mode, which
  // starts from the document its Markdown reads as and counts the Markdown of that document as reported.
  const [mode] = React.useState(() => {
    if (markdown === undefined) return { markdownPreset: preset === 'markdown', markdown: null };
    const document = readMarkdown(markdown, markdown.value ?? markdown.defaultValue ?? '');
    return { markdownPreset: true, markdown: { document, written: markdown.toMarkdown(document) } };
  });
  const { markdownPreset } = mode;
  const markdownRef = React.useRef(markdown);
  const markdownMemory = React.useRef<MarkdownMemory>({ written: new WeakMap(), outside: null, reported: mode.markdown?.written ?? '' });
  const held = (document: TextEditorDocument) => (markdownPreset ? markdownDocument(document) : document);
  const characterLimit = typeof limit === 'number' && Number.isFinite(limit) && limit >= 0 ? Math.floor(limit) : undefined;
  const generatedId = React.useId().replace(/[^A-Za-z0-9_-]/gu, '') || 'muxui-text-editor';
  // The link shortcut's listener is attached once per editor, so it reads the current labels through a ref.
  const labels = useMuxLabels();
  const labelsRef = React.useRef(labels);
  labelsRef.current = labels;
  const contentId = id ?? `muxui-text-editor-${generatedId}`;
  const labelId = `${contentId}-label`;
  const descriptionId = `${contentId}-description`;
  const errorId = `${contentId}-error`;
  const controlledValueRef = React.useRef(value);
  const composingRef = React.useRef(false);
  const [, requestControlledReconciliation] = React.useReducer((revision) => revision + 1, 0);
  const initialContent = mode.markdown ? mode.markdown.document : held(value === undefined ? initial : normalizeTextEditorDocument(value));
  // The document last reported or taken from outside, from which `onChange` reports a change.
  const reportedDocument = React.useRef(initialContent);
  const onChangeRef = React.useRef(onChange);
  const limitRef = React.useRef(limit);
  const placeholderRef = React.useRef(placeholder);
  const callbacksRef = React.useRef({ onGenerate, onLinkRequest, onImageRequest, onColorRequest });
  const lifecycleRef = React.useRef({ autoFocus, onReady, onFormattingChange });
  controlledValueRef.current = value;
  markdownRef.current = markdown;
  onChangeRef.current = onChange;
  limitRef.current = characterLimit;
  placeholderRef.current = placeholder;
  callbacksRef.current = { onGenerate, onLinkRequest, onImageRequest, onColorRequest };
  lifecycleRef.current = { autoFocus, onReady, onFormattingChange };
  const minRowCount = rowCount(minRows);
  const maxRowCount = rowCount(maxRows) === undefined ? undefined : Math.max(rowCount(maxRows)!, minRowCount ?? 1);
  const labelledBy = ariaLabelledby ?? (label !== undefined ? labelId : undefined);
  const describedBy = [ariaDescribedby, description !== undefined ? descriptionId : undefined, errorMessage !== undefined ? errorId : undefined].filter(Boolean).join(' ') || undefined;
  const editorAttributes = React.useMemo(() => ({
    ...(contentId ? { id: contentId } : {}),
    // Enter starts a new paragraph, and a textbox is single-line unless it says otherwise.
    'aria-multiline': 'true',
    ...(ariaLabel !== undefined ? { 'aria-label': ariaLabel } : {}),
    ...(labelledBy !== undefined ? { 'aria-labelledby': labelledBy } : {}),
    ...(describedBy !== undefined ? { 'aria-describedby': describedBy } : {}),
    ...(ariaErrormessage !== undefined || errorMessage !== undefined ? { 'aria-errormessage': ariaErrormessage ?? errorId } : {}),
    ...((invalid ? invalid : errorMessage !== undefined) || ariaInvalid !== undefined ? { 'aria-invalid': (invalid ? invalid : errorMessage !== undefined) || ariaInvalid } : {}),
    ...((disabled ? disabled : ariaDisabled !== undefined) ? { 'aria-disabled': (disabled ? disabled : ariaDisabled) } : {}),
    ...((readOnly ? readOnly : ariaReadonly !== undefined) ? { 'aria-readonly': (readOnly ? readOnly : ariaReadonly) } : {}),
    ...((required ? required : ariaRequired !== undefined) ? { 'aria-required': (required ? required : ariaRequired) } : {}),
  } as EditorAttributes), [ariaDisabled, ariaErrormessage, ariaInvalid, ariaLabel, ariaReadonly, ariaRequired, contentId, describedBy, disabled, errorId, errorMessage, invalid, labelledBy, readOnly, required]);
  const editor = useEditor({
    immediatelyRender: false,
    content: initialContent,
    editable: !disabled && !readOnly,
    editorProps: { attributes: editorAttributes },
    // In the value mode pasted text is read as Markdown, which the paste rules would read a second time.
    enablePasteRules: mode.markdown === null,
    extensions: [
      // In the value mode a paste is read as Markdown, so an address pasted over selected text takes its place, as text.
      StarterKit.configure({ link: { openOnClick: false, shouldAutoLink: autoLinkable, linkOnPaste: mode.markdown === null }, ...(markdownPreset ? { underline: false } : {}) }),
      ...(markdownPreset
        ? [markdownRules(mode.markdown ? markdownRef : null)]
        : [TextStyleKit.configure({ fontSize: false, lineHeight: false }), pairedFontSize, textAlignment.configure({ types: ['heading', 'paragraph'] })]),
      editorImage(),
      pastedAddresses(),
      addedAddresses(),
      // Tiptap keeps the extensions it was created with, so both read the latest placeholder through a ref. The view
      // redraws them when useEditor re-applies the options after each render.
      Placeholder.configure({ placeholder: () => placeholderRef.current }),
      placeholderLabel(placeholderRef),
      selectionRangePainter().extension,
      characterLimitFilter(limitRef),
      linkTypingBoundary(),
      historyAsItWas(),
    ],
    onUpdate: ({ editor: instance }) => {
      if (mode.markdown) {
        // The value mode reports the Markdown when it changes, so an edit Markdown cannot show, such as an empty paragraph, is not reported.
        const converters = markdownRef.current;
        if (converters === undefined) return;
        const next = writtenMarkdown(markdownMemory.current, converters, instance.state.doc).markdown;
        if (next !== markdownMemory.current.reported) {
          markdownMemory.current.reported = next;
          converters.onChange?.(next);
        }
        if (converters.value !== undefined) requestControlledReconciliation();
        return;
      }
      const next = normalizeTextEditorDocument(instance.getJSON());
      // A document that differs from the last one only as the editor holds it, or by the paragraph the editor adds after a
      // final block, is no edit, so it is not reported.
      const previous = reportedDocument.current;
      reportedDocument.current = next;
      if (JSON.stringify(next) === JSON.stringify(previous) || !sameValue(instance.schema, next, previous)) onChangeRef.current?.(next);
      if (controlledValueRef.current !== undefined) requestControlledReconciliation();
    },
  });

  React.useEffect(() => {
    if (!editor) return undefined;
    editor.setEditable(!disabled && !readOnly, false);
    return undefined;
  }, [disabled, editor, readOnly]);

  React.useEffect(() => {
    if (!editor) return undefined;
    editor.setOptions({ editorProps: { attributes: editorAttributes } });
    return undefined;
  }, [editor, editorAttributes]);

  // Reports the formatting at once and after every transaction that changes it, selection-only moves included. It listens
  // before the first report, so a command that report's callback runs is reported too. The last report outlives a remount
  // of the effect, so strict mode does not report the same formatting twice, and a callback added while there was none is
  // given the formatting at once.
  const reportsFormatting = onFormattingChange !== undefined;
  const reportedFormatting = React.useRef<{ editor: Editor; formatting: TextEditorFormatting } | null>(null);
  const formattingUnreported = React.useRef(false);
  React.useEffect(() => {
    if (!editor) return undefined;
    if (!reportsFormatting) {
      formattingUnreported.current = true;
      return undefined;
    }
    if (formattingUnreported.current) {
      formattingUnreported.current = false;
      reportedFormatting.current = null;
    }
    const report = () => {
      const callback = lifecycleRef.current.onFormattingChange;
      if (!callback || editor.isDestroyed) return;
      const formatting = readFormatting(editor);
      const last = reportedFormatting.current;
      if (last?.editor === editor && sameFormatting(last.formatting, formatting)) return;
      reportedFormatting.current = { editor, formatting };
      callback(formatting);
    };
    editor.on('transaction', report);
    report();
    return () => { editor.off('transaction', report); };
  }, [editor, reportsFormatting]);

  // The editor mounts its editable content after the first render, into a detached element that EditorContent then moves
  // into the page, so ready waits until the content is connected, once per editor, and focus follows it.
  const readyEditor = React.useRef<Editor | null>(null);
  React.useEffect(() => {
    if (!editor || editor.isDestroyed || readyEditor.current === editor || !editor.view.dom.isConnected) return;
    readyEditor.current = editor;
    if (lifecycleRef.current.autoFocus) focusWithoutScroll(editor);
    lifecycleRef.current.onReady?.();
  });

  const syncControlledValue = React.useCallback(() => {
    if (!editor || composingRef.current) return;
    if (mode.markdown) {
      // The value mode compares Markdown, so a document Markdown cannot tell apart, such as one with an empty paragraph the
      // caret is in, stays as it is. Markdown that reads as the editor's own, such as `__b__` for `**b**`, changes nothing either.
      const converters = markdownRef.current;
      const external = converters?.value;
      if (converters === undefined || external === undefined) return;
      const memory = markdownMemory.current;
      const written = writtenMarkdown(memory, converters, editor.state.doc);
      if (external === written.markdown) return;
      if (memory.outside?.markdown !== external) {
        const document = readMarkdown(converters, external);
        memory.outside = { markdown: external, document, reread: converters.toMarkdown(document) };
      }
      written.reread ??= converters.toMarkdown(readMarkdown(converters, written.markdown));
      if (memory.outside.reread === written.reread) return;
      applyOutsideValue(editor, memory.outside.document);
      memory.reported = writtenMarkdown(memory, converters, editor.state.doc).markdown;
      return;
    }
    const external = controlledValueRef.current;
    if (external === undefined) return;
    const next = held(normalizeTextEditorDocument(external));
    // A value that the editor holds as its content, with or without the paragraph it adds after a final block, changes nothing.
    if (!sameValue(editor.schema, next, normalizeTextEditorDocument(editor.getJSON()))) {
      applyOutsideValue(editor, next);
      reportedDocument.current = next;
    }
  }, [editor, mode]);

  React.useEffect(() => {
    syncControlledValue();
  });

  React.useEffect(() => {
    const dom = editor?.view?.dom;
    if (!dom) return undefined;
    const onCompositionStart = () => { composingRef.current = true; };
    const onCompositionEnd = () => {
      composingRef.current = false;
      requestControlledReconciliation();
    };
    dom.addEventListener('compositionstart', onCompositionStart);
    dom.addEventListener('compositionend', onCompositionEnd);
    return () => {
      dom.removeEventListener('compositionstart', onCompositionStart);
      dom.removeEventListener('compositionend', onCompositionEnd);
    };
  }, [editor, requestControlledReconciliation]);

  React.useEffect(() => {
    const dom = editor?.view?.dom;
    if (!dom || disabled || readOnly || typeof window === 'undefined') return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'k' || !dom.contains(event.target as Node | null)) return;
      event.preventDefault();
      const actions: TextEditorActionCallbacks = {
        setLink: (href) => run(editor, { type: 'link', href }, callbacksRef.current),
        unsetLink: () => run(editor, { type: 'unlink' }, callbacksRef.current),
      };
      if (callbacksRef.current.onLinkRequest) {
        callbacksRef.current.onLinkRequest(actions);
        return;
      }
      const href = window.prompt(labelsRef.current.textEditorLinkPrompt);
      if (href !== null) run(editor, href === '' ? { type: 'unlink' } : { type: 'link', href }, callbacksRef.current);
    };
    dom.addEventListener('keydown', handleKeyDown);
    return () => dom.removeEventListener('keydown', handleKeyDown);
  }, [disabled, editor, readOnly]);

  const callbacks: EditorCallbacks = {
    onGenerate: () => callbacksRef.current.onGenerate?.(),
    onLinkRequest: onLinkRequest ? (actions) => callbacksRef.current.onLinkRequest?.(actions) : undefined,
    onImageRequest: onImageRequest ? (actions) => callbacksRef.current.onImageRequest?.(actions) : undefined,
    onColorRequest: onColorRequest ? (actions) => callbacksRef.current.onColorRequest?.(actions) : undefined,
  };
  React.useImperativeHandle(ref, () => ({
    focus: (options) => {
      if (options?.preventScroll) {
        if (editor) focusWithoutScroll(editor);
      } else {
        editor?.commands.focus();
      }
    },
    execute: (action) => run(editor, action, callbacksRef.current),
  }), [editor]);

  const variant = toolbar === 'floating' ? 'simple' : toolbar;
  const isFloating = floating ? floating : toolbar === 'floating';
  // The row counts reach the stylesheet, which measures a row in the content's own line height.
  const rowStyle = minRowCount === undefined && maxRowCount === undefined ? style : { '--muxui-text-editor-min-rows': minRowCount, '--muxui-text-editor-max-rows': maxRowCount, ...style };
  return React.createElement('div', {
    ...props,
    className: cx('muxui-text-editor', minRowCount !== undefined && 'muxui-text-editor--min-rows', maxRowCount !== undefined && 'muxui-text-editor--max-rows', className),
    style: rowStyle,
    'data-muxui-state-disabled': disabled ? disabled : undefined, 'data-muxui-state-read-only': readOnly ? readOnly : undefined, 'data-muxui-state-required': required ? required : undefined, 'data-muxui-state-invalid': (invalid ? invalid : errorMessage !== undefined) || undefined,
  }, label !== undefined ? React.createElement('label', { id: labelId, htmlFor: contentId, className: 'muxui-text-editor__label' }, label) : null,
  toolbar ? React.createElement(Toolbar, { editor, disabled: disabled ? disabled : readOnly, variant, floating: isFloating, callbacks, markdown: markdownPreset }) : null,
  editor && bubbleMenu ? React.createElement(BubbleMenu, { editor, disabled: disabled ? disabled : readOnly, callbacks, markdown: markdownPreset }) : null,
  React.createElement('div', { className: 'muxui-text-editor__content' },
    editor ? React.createElement(EditorContent, { editor, className: 'muxui-text-editor__surface' }) : null,
    editor && typeof onSelectionRequest === 'function'
      ? React.createElement(SelectionActions, { editor, enabled: !disabled && !readOnly, actions: selectionActions, instruction: selectionInstruction, onRequest: onSelectionRequest, limitRef })
      : null),
  description !== undefined ? React.createElement('p', { id: descriptionId, className: 'muxui-text-editor__description' }, description) : null,
  errorMessage !== undefined ? React.createElement('p', { id: errorId, className: 'muxui-text-editor__error', 'aria-live': 'polite' }, errorMessage) : null,
  characterLimit !== undefined ? React.createElement('p', { id: description === undefined && errorMessage === undefined ? descriptionId : undefined, className: cx('muxui-text-editor__hint', invalid && 'muxui-text-editor__hint--invalid'), 'aria-live': 'polite' }, React.createElement(CharactersLeft, { editor, limit: characterLimit })) : null);
}) as TextEditorComponent;
TextEditor.displayName = 'TextEditor';
TextEditor.Root = TextEditor;
return TextEditor;
})();
