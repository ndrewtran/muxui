/*
 * The record groups: every catalog family belongs to exactly one, and each
 * group's exceptions live in `<group>.mjs` beside this file, so the group
 * lanes never edit one shared list.
 */
export const RECORD_GROUPS = Object.freeze({
  'simple-controls': Object.freeze([
    'avatar', 'badge', 'link', 'toggle-button', 'icon-button', 'radio-field', 'checkbox-field', 'switch-field', 'text', 'image',
    'progress-bar', 'progress-circle', 'meter', 'skeleton', 'separator', 'color-swatch', 'group', 'form', 'file-trigger', 'drop-zone',
    'markdown', 'tooltip', 'breadcrumbs', 'disclosure', 'button', 'checkbox', 'switch',
  ]),
  fields: Object.freeze([
    'input', 'text-area', 'search-field', 'number-field', 'select', 'select-native', 'combo-box', 'autocomplete', 'multi-select',
    'date-field', 'time-field', 'payment-input', 'token-field', 'input-tags', 'tag-select', 'color-field', 'slider', 'color-slider',
    'text-field',
  ]),
  composites: Object.freeze([
    'menu', 'list-box', 'grid-list', 'tree', 'table', 'virtualizer', 'button-group', 'toggle-button-group', 'radio-group',
    'checkbox-group', 'toolbar', 'disclosure-group', 'color-mode-picker', 'color-mode-toggle', 'theme-picker', 'color-swatch-picker',
    'resizable', 'tabs', 'tab-nav', 'tag-group',
  ]),
  overlays: Object.freeze([
    'popover', 'dialog', 'alert-dialog', 'lightbox', 'command-palette', 'calendar', 'range-calendar', 'date-picker', 'date-range-picker',
    'preview-trigger', 'toast', 'color-picker', 'color-area', 'color-wheel',
  ]),
  scenarios: Object.freeze(['text-editor', 'prompt-composer', 'message', 'activity', 'sidebar', 'header-nav', 'code-block', 'data-diff', 'banner', 'card']),
});

/** The group a family belongs to, or undefined. */
export const groupOf = (family) => Object.keys(RECORD_GROUPS).find((group) => RECORD_GROUPS[group].includes(family));
