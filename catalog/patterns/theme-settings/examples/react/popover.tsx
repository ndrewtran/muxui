import { useEffect, useId, useState } from 'react';
import { ColorModePicker, IconButton, Popover, Separator, Text, ThemePicker } from '@muxui/react';
import { MUXUI_DEFAULT_THEME_PRESET_ID, MUXUI_THEME_PRESETS, MUXUI_THEME_PRESETS_BY_ID } from '@muxui/react/themes';
import type { MuxUIThemeId } from '@muxui/react/themes';

const Palette = () => (
  <svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="13.5" cy="6.5" r="1" />
    <circle cx="17.5" cy="10.5" r="1" />
    <circle cx="8.5" cy="7.5" r="1" />
    <circle cx="6.5" cy="12.5" r="1" />
    <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.93 0 1.65-.75 1.65-1.69 0-.44-.18-.84-.44-1.13-.29-.29-.44-.65-.44-1.13a1.64 1.64 0 0 1 1.67-1.67h2c3.05 0 5.55-2.5 5.55-5.55C21.97 6.01 17.46 2 12 2z" />
  </svg>
);

// A preset other than the current one, so turning Random on always changes the theme.
const randomPreset = (current: MuxUIThemeId | undefined): MuxUIThemeId => {
  const others = MUXUI_THEME_PRESETS.filter(({ id }) => id !== current);
  return others[Math.floor(Math.random() * others.length)]?.id ?? MUXUI_DEFAULT_THEME_PRESET_ID;
};

export function ThemeSettingsPopoverExample() {
  const headingId = useId();
  // Local state only. An app sets its saved or default preset on the document root before first paint, for example from
  // a script in the document head, and this block then reflects it. Random is rolled in that script too.
  const [choice, setChoice] = useState<MuxUIThemeId>();
  const [random, setRandom] = useState(false);
  // The theme this block applied. It stays unset until a theme is picked, so a theme the page already shows is not rewritten.
  const [applied, setApplied] = useState<MuxUIThemeId>();
  const choose = (next: MuxUIThemeId) => {
    setChoice(next);
    setApplied(next);
  };
  // Turning Random on rolls a preset and applies it; turning it off keeps that preset. A picked preset turns it off.
  const changeRandom = (on: boolean) => {
    setRandom(on);
    if (on) choose(randomPreset(choice));
  };

  // After mount, select the preset the page already shows. Nothing is applied, and an absent or unknown theme selects nothing.
  useEffect(() => {
    const host = document.documentElement.getAttribute('data-muxui-theme');
    const preset = MUXUI_THEME_PRESETS.find(({ id }) => id === host);
    if (preset) setChoice(preset.id);
  }, []);

  // A picked theme goes on the document root beside the color scheme ColorModePicker writes there. The previous value
  // returns on unmount, so a host page is not left re-themed.
  useEffect(() => {
    if (applied === undefined) return undefined;
    const root = document.documentElement;
    const previous = root.getAttribute('data-muxui-theme');
    root.setAttribute('data-muxui-theme', applied);
    return () => {
      if (previous === null) root.removeAttribute('data-muxui-theme');
      else root.setAttribute('data-muxui-theme', previous);
    };
  }, [applied]);

  return (
    <div className="theme-bar">
      <style>{`
        .theme-bar {
          display: flex;
          justify-content: flex-end;
          padding: var(--muxui-semantic-layout-inset-large) var(--muxui-semantic-layout-viewport-inset);
        }

        /* Forced colours keep Button's own system-colour border and text. */
        .muxui-button.theme-trigger {
          border-radius: var(--muxui-semantic-shape-pill-radius);
        }

        @media (forced-colors: none) {
          .muxui-button.theme-trigger {
            outline-color: var(--muxui-semantic-field-border);
            color: var(--muxui-semantic-content-default);
          }

          .muxui-button.theme-trigger:is(:hover, [aria-expanded='true']):not([data-muxui-state-disabled]) {
            background-color: color-mix(in srgb, var(--muxui-semantic-surface-strong) 8%, transparent);
            color: var(--muxui-semantic-content-strong);
          }
        }

        .theme-trigger .muxui-icon-button__icon {
          inline-size: 1rem;
          block-size: 1rem;
        }

        /* The panel is a dark scope (colorScheme on the Popover), so its surface and text, and the pickers inside, are the dark
           ones. Popover does not cap its own height, so the panel scrolls inside the room the viewport leaves, as it is tall. */
        .muxui-popover.theme-popover {
          box-sizing: border-box;
          inline-size: min(23.25rem, calc(100vw - 1.5rem));
          max-inline-size: none;
          max-block-size: inherit;
          overflow-y: auto;
          padding: var(--muxui-semantic-layout-inset-medium);
          border-radius: var(--muxui-semantic-shape-feature-card-radius);
        }

        .theme-panel,
        .theme-group,
        .theme-foot {
          display: flex;
          flex-direction: column;
          gap: var(--muxui-semantic-layout-action-gap);
        }

        .theme-group {
          gap: var(--muxui-semantic-layout-tight-gap);
        }

        /* The three mode options share the panel's width, with a small inset so System fits a narrow panel. */
        .theme-group .muxui-color-mode-picker {
          box-sizing: border-box;
          inline-size: 100%;
        }

        .theme-group .muxui-color-mode-picker .muxui-toggle-button {
          flex: 1 1 0;
          padding-inline: var(--muxui-semantic-layout-utility-inset);
        }

        .theme-heading {
          padding-inline: var(--muxui-semantic-layout-utility-inset);
          color: var(--muxui-semantic-content-muted);
          font-size: var(--muxui-semantic-typography-text-xs-font-size);
          font-weight: var(--muxui-semantic-typography-text-font-weight);
          line-height: var(--muxui-semantic-typography-text-line-height);
          letter-spacing: 0.08em;
          text-transform: uppercase;
        }

        .theme-foot {
          padding-inline: var(--muxui-semantic-layout-utility-inset);
        }

        /* The rule is an hr, whose own margin the foot's gap replaces. */
        .muxui-separator.theme-rule {
          margin: 0;
          background-color: var(--muxui-semantic-border-faint);
        }

        .theme-current {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: var(--muxui-semantic-layout-action-gap);
        }
      `}</style>
      <Popover
        aria-label="Theme settings"
        className="theme-popover"
        colorScheme="dark"
        placement="bottom-end"
        trigger={<IconButton aria-label="Theme" className="theme-trigger" size="lg" variant="ghost"><Palette /></IconButton>}
      >
        <div className="theme-panel">
          <div className="theme-group">
            <div className="theme-heading" aria-hidden="true">Mode</div>
            <ColorModePicker />
          </div>
          {/* The heading names the theme grid, so it is read once, as the grid's name. */}
          <div className="theme-group">
            <div className="theme-heading" id={headingId} aria-hidden="true">Theme</div>
            <ThemePicker aria-labelledby={headingId} value={choice} onChange={choose} random={random} onRandomChange={changeRandom} />
          </div>
          <div className="theme-foot">
            <Separator className="theme-rule" />
            <div className="theme-current" role="status">
              <Text size="xs" color="muted">{random ? 'Random theme' : 'Current theme'}</Text>
              <Text size="xs">{choice ? MUXUI_THEME_PRESETS_BY_ID[choice].name : 'Page default'}</Text>
            </div>
          </div>
        </div>
      </Popover>
    </div>
  );
}
