import React from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { MuxUIAriaAccessibleName } from './fields.ts';

/** An item a collection renders from data. Other string-keyed fields are consumer data. */
export interface MuxUICollectionItem {
  id?: string;
  key?: string;
  label?: ReactNode;
  /** Consumer data; named Select and ComboBox forms submit the item `id`, not `value`. */
  value?: string;
  textValue?: string;
  disabled?: boolean;
  [key: string]: unknown;
}
export type MuxUISelection = string[] | 'all';
export type MuxUIItems = (MuxUICollectionItem | string)[];

/** An option a ListBox, Select or ComboBox renders from data, which may lead with a decorative icon. */
export interface MuxUIOptionItem extends MuxUICollectionItem {
  /** A decorative icon before the label, hidden from assistive technology. The option's name and typeahead still come from its label. */
  icon?: ReactNode;
}
export type MuxUIOptionItems = (MuxUIOptionItem | string)[];

export type CollectionProps = MuxUIAriaAccessibleName & { items?: MuxUIItems; selectedIds?: MuxUISelection; defaultSelectedIds?: MuxUISelection; disabled?: boolean; selectionMode?: 'none' | 'single' | 'multiple'; onSelectionChange?: (ids: MuxUISelection) => void; onAction?: (item?: MuxUICollectionItem) => void; className?: string; };

/** An item once `normalizeItems` has given it the fields the collection families read. */
export interface NormalizedItem extends MuxUICollectionItem {
  id: string;
  key: string;
  label: ReactNode;
  value: string;
  textValue: string;
}

/** An option once `normalizeOptions` has given it the fields the option families read. */
export interface NormalizedOption extends NormalizedItem {
  icon?: ReactNode;
}

export function textContent(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint') return String(value);
  if (Array.isArray(value)) return value.map(textContent).join('');
  if (React.isValidElement<{ children?: unknown }>(value)) return textContent(value.props.children);
  return '';
}

export function normalizeItems(items: MuxUIItems = []): NormalizedItem[] {
  const used = new Set<string>();
  return items.map((item, index) => {
    const source: MuxUICollectionItem = typeof item === 'string' ? { label: item, value: item } : (item ?? {});
    const base = String(source.id ?? source.key ?? source.value ?? index);
    let id = base || String(index);
    let suffix = 1;
    while (used.has(id)) id = `${base}-${suffix++}`;
    used.add(id);
    // An item may carry its label as `name`, which the index signature leaves unknown.
    const label = (source.label ?? source.name ?? source.value ?? id) as ReactNode;
    return { ...source, id, key: id, label, value: source.value ?? id, textValue: source.textValue ?? (textContent(label) || id) };
  });
}

/** normalizeItems for the option families, keeping each item's icon typed. An item without one gains no `icon` key, so callbacks report the record as before. */
export function normalizeOptions(items: MuxUIOptionItems = []): NormalizedOption[] {
  return normalizeItems(items).map((item, index) => {
    const source = items[index];
    return typeof source === 'string' || source?.icon === undefined ? item : { ...item, icon: source.icon };
  });
}

/** The box, hidden from assistive technology, a menu item or option draws its icon in, before the label, or nothing for an icon that renders nothing (none or a boolean). */
export function optionIcon(icon: ReactNode, className: string): ReactElement | null {
  return icon == null || typeof icon === 'boolean' ? null : React.createElement('span', { className, 'aria-hidden': 'true' }, icon);
}

export function keySet(value: MuxUISelection | undefined): Set<string> | 'all' | undefined {
  return value === undefined ? undefined : value === 'all' ? 'all' : new Set((value ?? []).map(String));
}

export function keyList(value: 'all' | Iterable<string | number> | null | undefined): MuxUISelection {
  return value === 'all' ? 'all' : [...(value ?? [])].map(String);
}

export function collectionItem(id: string | number): MuxUICollectionItem {
  return { id: String(id), key: String(id), value: String(id) };
}
