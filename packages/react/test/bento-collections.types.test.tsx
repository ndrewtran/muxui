import { createRef } from 'react';
import { ListBox, Menu, Select, type MuxUISelection } from '@muxui/react';

const buttonRef = createRef<HTMLButtonElement>();
const spanRef = createRef<HTMLSpanElement>();
const itemRef = createRef<HTMLDivElement>();
const separatorRef = createRef<HTMLHRElement>();
const anchorRef = createRef<Element>();

const list = <ListBox.Root aria-label="Colors" layout="grid" orientation="vertical" selectedIds={['red']}
  onSelectionChange={(ids: MuxUISelection) => { void ids; }} style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
  <ListBox.Section title={<strong>Colors</strong>}><ListBox.Item id="red" ref={itemRef} textValue="Red"><strong>Red</strong></ListBox.Item></ListBox.Section>
</ListBox.Root>;

const iconList = <ListBox aria-label="Icon" layout="grid" iconOnly disallowEmptySelection items={[{ id: 'bell', label: 'Bell', icon: <svg /> }]} />;
const compactList = (compact: boolean) => <ListBox.Root aria-label="Icon" iconOnly={compact} disallowEmptySelection={compact}><ListBox.Item id="bell" title="Bell" icon={<svg />}>Bell</ListBox.Item></ListBox.Root>;

const menu = <Menu.Root open={false} onOpenChange={(open: boolean) => { void open; }} onAction={(item) => { const id: string | undefined = item?.id; void id; }}>
  <Menu.Trigger ref={buttonRef} onPointerDown={(event) => { event.currentTarget.focus(); }} onActivate={(event) => { const kind: 'activate' = event.type; void kind; }}>Actions</Menu.Trigger>
  <Menu.Popup anchorRef={anchorRef} placement="end-top" offset={4} modal={false}>
    <Menu.List><Menu.Section title={<strong>Edit</strong>}><Menu.Item id="cut" onAction={() => {}}>Cut</Menu.Item></Menu.Section><Menu.Separator ref={separatorRef} />
      <Menu.Submenu delay={200}><Menu.Item id="share">Share</Menu.Item><Menu.Popup><Menu.List><Menu.Item id="email">Email</Menu.Item></Menu.List></Menu.Popup></Menu.Submenu>
    </Menu.List>
  </Menu.Popup>
</Menu.Root>;

const select = <Select.Root name="city" value="melbourne" onChange={(value: string | undefined) => { void value; }}>
  <Select.Label ref={spanRef}>City</Select.Label><Select.Trigger ref={buttonRef} onContextMenu={(event) => event.preventDefault()}><Select.Value ref={spanRef} /></Select.Trigger>
  <Select.Popup anchorRef={anchorRef} modal={false}><Select.List><Select.Item id="melbourne" textValue="Melbourne"><strong>Melbourne</strong></Select.Item></Select.List></Select.Popup>
  <Select.Description ref={spanRef}>Description</Select.Description><Select.Error ref={spanRef}>Error</Select.Error>
</Select.Root>;
const customTrigger = <Select label="City" items={['Melbourne']} selectedContent={<strong>City</strong>}
  trigger={<button ref={buttonRef} onClick={(event) => event.currentTarget.focus()}><Select.Value /></button>} />;
void [list, iconList, compactList, menu, select, customTrigger];

// @ts-expect-error Compound items require stable string IDs.
const missingItemId = <ListBox.Item>Missing</ListBox.Item>;
// @ts-expect-error An icon-only ListBox is a list-level switch; an item has none.
const iconOnlyItem = <ListBox.Item id="bell" iconOnly>Bell</ListBox.Item>;
// @ts-expect-error A ListBox is icon-only or not; Button's narrow and square forms are not its values.
const squareList = <ListBox aria-label="Icon" iconOnly="square" />;
// @ts-expect-error Root composition cannot expose upstream selection keys.
const upstreamSelect = <Select label="City" selectedKey="melbourne" />;
// @ts-expect-error Select.Value does not expose upstream state/render-prop objects.
const upstreamValue = <Select.Value>{() => 'City'}</Select.Value>;
// @ts-expect-error Menu.Submenu is a non-DOM owner and has no public ref.
const submenuRef = <Menu.Submenu ref={itemRef}><Menu.Item id="one">One</Menu.Item><Menu.Popup /></Menu.Submenu>;
// @ts-expect-error Menu.Submenu has no DOM class.
const submenuClass = <Menu.Submenu className="submenu"><Menu.Item id="one">One</Menu.Item><Menu.Popup /></Menu.Submenu>;
// A checkable Menu list takes its mode, checked ids and callback together, and a plain action list takes none of them.
const checkable = <Menu aria-label="View" selectionMode="multiple" selectedIds={['grid']} onSelectionChange={(ids: string[]) => { void ids; }} />;
const checkableList = <Menu.List aria-label="Style" selectionMode="single" selectedIds={[]} onSelectionChange={() => {}} />;
// @ts-expect-error A checkable Menu requires the checked ids the application owns.
const uncheckedIds = <Menu aria-label="View" selectionMode="multiple" onSelectionChange={() => {}} />;
// @ts-expect-error A checkable Menu.List requires its selection callback.
const unhandledSelection = <Menu.List aria-label="Style" selectionMode="single" selectedIds={['normal']} />;
// @ts-expect-error A plain action Menu takes no checked ids.
const idsWithoutMode = <Menu aria-label="View" selectedIds={['grid']} onSelectionChange={() => {}} />;
// @ts-expect-error A Menu's checked ids are a list; there is no 'all'.
const allIds = <Menu aria-label="Style" selectionMode="single" selectedIds="all" onSelectionChange={() => {}} />;
// @ts-expect-error A Menu list is plain actions or checkable; none is not a mode.
const noneMode = <Menu aria-label="View" selectionMode="none" selectedIds={[]} onSelectionChange={() => {}} />;
// Menu.Trigger takes Button's variant, size and pending, and an icon-only trigger requires a name as IconButton does.
const styledTrigger = <Menu.Trigger variant="ghost" size="sm" pending={false}>Actions</Menu.Trigger>;
const iconTrigger = <Menu.Trigger iconOnly aria-label="More actions" size="lg"><svg aria-hidden="true" /></Menu.Trigger>;
// @ts-expect-error An icon-only Menu.Trigger requires aria-label or aria-labelledby.
const unnamedIconTrigger = <Menu.Trigger iconOnly><svg aria-hidden="true" /></Menu.Trigger>;
// @ts-expect-error Menu.Trigger takes onActivate in place of onClick, as Button does.
const clickTrigger = <Menu.Trigger onClick={() => {}}>Actions</Menu.Trigger>;
// @ts-expect-error Menu.Trigger takes Button's variants only.
const unknownTriggerVariant = <Menu.Trigger variant="outline">Actions</Menu.Trigger>;
// Menu.Item takes the danger variant, and so does an item of a Menu.List's data.
const dangerItem = <Menu.Item id="delete" variant="danger">Delete</Menu.Item>;
const dangerData = <Menu aria-label="Post" items={['Edit', { id: 'delete', label: 'Delete', variant: 'danger' }]} />;
// @ts-expect-error Menu.Item has no other variant.
const unknownItemVariant = <Menu.Item id="delete" variant="primary">Delete</Menu.Item>;
// @ts-expect-error Nor does a Menu.List's item data.
const unknownDataVariant = <Menu.List aria-label="Post" items={[{ id: 'delete', label: 'Delete', variant: 'warning' }]} />;
// @ts-expect-error Logical placements do not admit physical left/right sides.
const physicalPlacement = <Select label="City" placement="left" />;
// @ts-expect-error Simple Select still requires an accessible name.
const unnamed = <Select items={['one']} />;
void [dangerItem, dangerData, unknownItemVariant, unknownDataVariant, styledTrigger, iconTrigger, clickTrigger, unnamedIconTrigger, unknownTriggerVariant, missingItemId, upstreamSelect, upstreamValue, submenuRef, submenuClass, checkable, checkableList, uncheckedIds, unhandledSelection, idsWithoutMode, allIds, noneMode, physicalPlacement, unnamed, iconOnlyItem, squareList];
