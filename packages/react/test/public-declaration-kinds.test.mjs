import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import test from 'node:test';
import { barrelDeclarations } from './support/declaration-surface.mjs';

// An interface is open to a consumer's module augmentation and a type alias is not, so an exported
// interface that becomes a type alias drops what consumers declared on it. These are the interfaces
// the barrel exported before the TypeScript moves; the subpath modules exported none.
const INTERFACES = [
  'AutocompleteItem', 'AutocompleteSelectionItem', 'BreadcrumbItem', 'BreadcrumbsProps', 'ButtonActivationEvent', 'ButtonProps',
  'CheckboxProps', 'CommandPaletteCollectionComponent', 'CommandPaletteCommand', 'CommandPaletteGroup', 'CommandPaletteListBoxComponent',
  'CommandPaletteSectionComponent', 'DisclosureGroupProps', 'DisclosureProps', 'DropZoneProps', 'FieldValidationProps', 'FileTriggerProps',
  'FormProps', 'GroupProps', 'LightboxProps', 'LinkActivationEvent', 'LinkProps', 'MeterProps', 'MultiSelectRootComponent',
  'MuxUICollectionItem', 'MuxUIDateRange', 'MuxUIDirectoryDropItem', 'MuxUIDropActivateEvent', 'MuxUIDropEvent', 'MuxUIFileDropItem',
  'MuxUITableColumn', 'MuxUITableRow', 'MuxUITextDropItem', 'MuxUITreeItem', 'ProgressBarProps', 'SeparatorProps', 'TagSelectRootComponent',
  'TextComponent', 'ToastManager', 'ToastOptions', 'ToastProps', 'ToastProviderProps', 'ToggleButtonActivationEvent', 'ToggleButtonProps',
  'UseCommandPaletteOptions', 'UseCommandPaletteReturn',
];

test('every exported interface stays an interface', () => {
  const declarations = barrelDeclarations(resolve(import.meta.dirname, '../generated/index.d.ts'));
  assert.deepEqual(INTERFACES.filter((name) => declarations[name]?.kind !== 'interface').map((name) => `${name}: ${declarations[name]?.kind ?? 'not exported'}`), []);
});
