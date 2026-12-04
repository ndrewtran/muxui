import { useState } from 'react';
import { Menu, type MuxUISelection } from '@muxui/react';

export function CheckableMenuExample() {
  // The application owns the checked ids, so they stay checked when the menu closes and opens again.
  const [textStyle, setTextStyle] = useState<MuxUISelection>(['paragraph']);
  const [panels, setPanels] = useState<MuxUISelection>(['outline']);
  return (
    <div style={{ display: 'flex', gap: 'var(--muxui-semantic-layout-control-gap)' }}>
      <Menu.Root>
        <Menu.Trigger>Text style</Menu.Trigger>
        <Menu.Popup>
          {/* Radio items, one checked at a time; choosing one closes the menu. */}
          <Menu.List aria-label="Text style" selectionMode="single" selectedIds={textStyle} onSelectionChange={setTextStyle}>
            <Menu.Item id="paragraph">Normal text</Menu.Item>
            {/* The key caps are decoration; aria-keyshortcuts states the shortcut, which the application registers. */}
            <Menu.Item id="heading-1" textValue="Heading 1" aria-keyshortcuts="Control+Alt+1">
              Heading 1 <Menu.Shortcut keys={['Ctrl', 'Alt', '1']} />
            </Menu.Item>
            <Menu.Item id="heading-2" textValue="Heading 2" aria-keyshortcuts="Control+Alt+2">
              Heading 2 <Menu.Shortcut keys={['Ctrl', 'Alt', '2']} />
            </Menu.Item>
          </Menu.List>
        </Menu.Popup>
      </Menu.Root>
      {/* Checkbox items, each on or off; the menu stays open so people can set several in one visit. */}
      <Menu.Root shouldCloseOnSelect={false}>
        <Menu.Trigger>View</Menu.Trigger>
        <Menu.Popup>
          <Menu.List aria-label="View" selectionMode="multiple" selectedIds={panels} onSelectionChange={setPanels}>
            <Menu.Item id="outline">Show outline</Menu.Item>
            <Menu.Item id="comments">Show comments</Menu.Item>
            <Menu.Item id="ruler">Show ruler</Menu.Item>
          </Menu.List>
        </Menu.Popup>
      </Menu.Root>
    </div>
  );
}
