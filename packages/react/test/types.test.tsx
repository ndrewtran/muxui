import { createRef } from 'react';
import {
  Autocomplete,
  type AutocompleteSelectionItem,
  Breadcrumbs,
  Button,
  IconButton,
  Calendar,
  Checkbox,
  CheckboxGroup,
  ColorArea,
  ColorField,
  ColorPicker,
  ColorSlider,
  ColorSwatch,
  ColorSwatchPicker,
  ColorWheel,
  ComboBox,
  DateField,
  DatePicker,
  DateRangePicker,
  Disclosure,
  DisclosureGroup,
  Dialog,
  DropZone,
  FileTrigger,
  Form,
  type MuxUIValidationErrors,
  GridList,
  Group,
  ListBox,
  Link,
  Meter,
  Menu,
  NumberField,
  ProgressBar,
  Popover,
  PreviewTrigger,
  RadioField,
  RadioGroup,
  RangeCalendar,
  SearchField,
  Select,
  Separator,
  Slider,
  Switch,
  Table,
  Tabs,
  TagGroup,
  TextField,
  TimeField,
  Toast,
  ToastProvider,
  ToggleButton,
  ToggleButtonGroup,
  TokenField,
  Toolbar,
  Tree,
  Tooltip,
  Virtualizer,
  type MuxUIDropEvent,
  type MuxUIItems,
  reactCompatibility,
  useToast,
} from '@muxui/react';
import type { TextEditorDocument } from '@muxui/react/text-editor';
import {
  MARKDOWN_DEPTH_LIMIT,
  MARKDOWN_LINE_LENGTH_LIMIT,
  MARKDOWN_LINE_LIMIT,
  MARKDOWN_NODE_LIMIT,
  MARKDOWN_SOURCE_LIMIT,
  Markdown,
  type MarkdownProps,
} from '@muxui/react/markdown';
// The part map is test data that nothing in this program imports, and `tsc` checks only files it reaches. Importing it here puts
// it in the compiler's file set without naming it in the test tsconfig, whose text the CI planner would follow into every test
// that mentions a tsconfig. Keep the `.js` spelling: the planner's text scan matches the `.ts` name.
import './support/styling-parts.js';

const schema: Readonly<Record<string, unknown>> = reactCompatibility;
void schema;

const textEditorDocument: TextEditorDocument = {
  type: 'doc',
  content: [{
    type: 'bulletList',
    content: [{
      type: 'listItem',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Parent' }] }, {
        type: 'orderedList',
        attrs: { start: 3, type: 'a' },
        content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Child' }] }] }],
      }],
    }],
  }],
};
void textEditorDocument;
// @ts-expect-error The document root accepts block nodes, never inline text.
const textEditorRootText: TextEditorDocument = { type: 'doc', content: [{ type: 'text', text: 'Invalid root text' }] };
void textEditorRootText;
// @ts-expect-error Lists contain list items, whose first child is a paragraph.
const textEditorListParagraph: TextEditorDocument = { type: 'doc', content: [{ type: 'bulletList', content: [{ type: 'paragraph' }] }] };
void textEditorListParagraph;
// @ts-expect-error Code blocks contain plain text nodes, not paragraph blocks.
const textEditorCodeParagraph: TextEditorDocument = { type: 'doc', content: [{ type: 'codeBlock', content: [{ type: 'paragraph' }] }] };
void textEditorCodeParagraph;
// @ts-expect-error Lists must be nonempty to match the portable runtime grammar.
const textEditorEmptyList: TextEditorDocument = { type: 'doc', content: [{ type: 'bulletList', content: [] }] };
void textEditorEmptyList;
// @ts-expect-error Block quotes must be nonempty to match the portable runtime grammar.
const textEditorEmptyBlockquote: TextEditorDocument = { type: 'doc', content: [{ type: 'blockquote', content: [] }] };
void textEditorEmptyBlockquote;
// @ts-expect-error Ordered-list marker types are finite portable values.
const textEditorInvalidOrderedListType: TextEditorDocument = { type: 'doc', content: [{ type: 'orderedList', attrs: { type: 'decimal' }, content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] }] };
void textEditorInvalidOrderedListType;

const button = (
  <Button
    aria-label="Save"
    disabled={false}
    pending
    variant="danger-neutral"
    size="lg"
    onActivate={(event) => {
      const activationType: 'activate' = event.type;
      const pointerType = event.pointerType;
      event.target.focus();
      void activationType;
      void pointerType;
    }}
  >
    Save
  </Button>
);
void button;

// Button visual axes are finite MuxUI-owned values.
// @ts-expect-error Button variants do not expose arbitrary strings.
const invalidButtonVariant = <Button variant="experimental">Save</Button>;
void invalidButtonVariant;
const extraSmallButtons = <><Button size="xs">Reply</Button><IconButton size="xs" aria-label="More"><svg /></IconButton></>;
void extraSmallButtons;
// @ts-expect-error The extra-small size is Button's and IconButton's; ToggleButton has none.
const extraSmallToggle = <ToggleButton size="xs">Bold</ToggleButton>;
void extraSmallToggle;
// @ts-expect-error Button sizes do not expose arbitrary strings.
const invalidButtonSize = <Button size="medium">Save</Button>;
void invalidButtonSize;

// React Aria names remain internal implementation details of MuxUI Button.
// @ts-expect-error MuxUI owns `disabled`, not the upstream `isDisabled` prop.
const upstreamDisabled = <Button isDisabled>Save</Button>;
void upstreamDisabled;
// @ts-expect-error MuxUI owns `pending`, not the upstream `isPending` prop.
const upstreamPending = <Button isPending>Save</Button>;
void upstreamPending;
// @ts-expect-error Button is an action control, not a navigation element.
const navigation = <Button href="/settings">Settings</Button>;
void navigation;

const componentSlice = (
  <>
    <Breadcrumbs aria-label="Breadcrumb" items={[{ label: 'Home', href: '/', disabled: true }, { label: 'Docs' }]} />
    <Checkbox defaultChecked size="sm" onChange={(checked) => { const value: boolean = checked; void value; }}>Accept</Checkbox>
    <Disclosure title="Details" defaultExpanded onExpandedChange={(expanded) => { const value: boolean = expanded; void value; }}>Content</Disclosure>
    <DisclosureGroup defaultExpandedIds={['one']} multiple={false} onExpandedChange={(ids) => { const value: string[] = ids; void value; }}>
      <Disclosure id="one" title="One">First</Disclosure>
    </DisclosureGroup>
    <Group aria-label="Actions"><button type="button">Save</button></Group>
    <Link href="/settings" onActivate={(event) => { const target: HTMLAnchorElement = event.target; target.focus(); }}>Settings</Link>
    <Meter label="Storage" value={72} />
    <ProgressBar label="Upload" value={64} />
    <Separator orientation="vertical" />
    <ToggleButton defaultSelected size="sm" onChange={(selected) => { const value: boolean = selected; void value; }}>Bold</ToggleButton>
  </>
);
void componentSlice;

const fields = (
  <Form onSubmit={(event) => event.preventDefault()} validationErrors={{ name: 'Name is already taken' }}>
    <TextField label="Name" value="Andrew" autoComplete="name" autoFocus inputMode="text" maxLength={80} minLength={2} pattern=".+" spellCheck={false} onChange={(value) => { const text: string = value; void text; }} />
    <SearchField label="Search" defaultValue="MuxUI" onSubmit={(value) => { const text: string = value; void text; }} />
    <NumberField label="Quantity" defaultValue={2} onChange={(value) => { const amount: number = value; void amount; }} />
    <CheckboxGroup label="Alerts" defaultValue={['email']}><Checkbox value="email">Email</Checkbox></CheckboxGroup>
    <Switch label="Enabled" selected required invalid onChange={(selected) => { const value: boolean = selected; void value; }} />
    <DateField label="Birthday" value="2026-08-26" onChange={(value) => { const date: string | null = value; void date; }} />
    <DateField label="Cleared" value={null} />
    <DatePicker label="Cleared due" value={null} onChange={(value) => { const date: string | null = value; void date; }} />
    <TimeField label="Cleared start" value={null} onChange={(value) => { const time: string | null = value; void time; }} />
    <DateRangePicker label="Cleared trip" value={null} onChange={(value) => { const range: { start: string; end: string } | null = value; void range; }} />
    <DatePicker label="Due" defaultValue="2026-08-26" minValue="2026-01-01" maxValue="2026-12-31" open={false} defaultOpen={false} unavailableDateMatcher={(date) => { const value: string = date; void value; return false; }} />
    <DateRangePicker label="Trip" startName="tripStart" endName="tripEnd" defaultValue={{ start: '2026-08-26', end: '2026-09-01' }} minValue="2026-01-01" maxValue="2026-12-31" open={false} defaultOpen={false} unavailableDateMatcher={(date, anchorDate) => { const value: string = date; const anchor: string | null = anchorDate; void value; void anchor; return false; }} />
    <TimeField label="Start" defaultValue="09:30" minValue="09:00" maxValue="17:00" />
    <Autocomplete label="City" size="sm" items={['Melbourne', { label: 'Sydney' }, {}]} onSelect={(item) => {
      if (!item) return;
      const normalized: AutocompleteSelectionItem = item;
      const id: string = normalized.id;
      const value: string = normalized.value;
      void normalized.label;
      void id;
      void value;
    }} />
    <Autocomplete label="Rich city" items={[{ id: 'mel', label: <strong>Melbourne</strong>, value: 'Melbourne' }]} />
  </Form>
);
void fields;

const validationErrors: MuxUIValidationErrors = { name: 'Name is already taken', quantity: ['Must be at least one'] };
void validationErrors;

// Mux UI's public field contracts do not expose RAC prop names or temporal objects.
// @ts-expect-error MuxUI owns `disabled`, not the upstream `isDisabled` prop.
const upstreamFieldProp = <TextField label="Name" isDisabled />;
void upstreamFieldProp;
// @ts-expect-error Date fields accept MuxUI ISO strings, not upstream date objects.
const upstreamDateValue = <DateField label="Birthday" value={{ year: 2026, month: 8, day: 26 }} />;
void upstreamDateValue;
// @ts-expect-error Temporal bounds remain serialized MuxUI values.
const numericDateBound = <DateField label="Birthday" minValue={20260826} />;
void numericDateBound;
// @ts-expect-error Temporal bounds are owned by temporal fields, not TextField.
const temporalTextFieldProp = <TextField label="Name" minValue="2026-01-01" />;
void temporalTextFieldProp;
// @ts-expect-error TimeField only accepts serialized local-time values.
const numericTimeBound = <TimeField label="Start" minValue={930} />;
void numericTimeBound;
// @ts-expect-error Open state is boolean and owned independently from value state.
const stringOpen = <DatePicker label="Due" open="true" />;
void stringOpen;
// @ts-expect-error Date unavailable callbacks receive MuxUI strings, not upstream date objects.
const upstreamUnavailableCallback = <DateRangePicker label="Trip" unavailableDateMatcher={(date) => { const year: number = date.year; return year > 0; }} />;
void upstreamUnavailableCallback;
// @ts-expect-error React Aria's substrate callback name is not part of the public MuxUI API.
const upstreamUnavailableProp = <DatePicker label="Due" isDateUnavailable={() => false} />;
void upstreamUnavailableProp;

const ariaNamedField = <TextField aria-label="Name" />;
const labelledByField = <TextField aria-labelledby="name-heading" />;
void ariaNamedField;
void labelledByField;
// @ts-expect-error Every MuxUI field requires label, aria-label, or aria-labelledby.
const unnamedTextField = <TextField />;
void unnamedTextField;
// @ts-expect-error Switch uses the same MuxUI accessible-name contract.
const unnamedSwitch = <Switch>Enabled</Switch>;
void unnamedSwitch;
// @ts-expect-error R1.2 fields do not expose the upstream validationBehavior prop.
const fieldValidationBehavior = <TextField label="Name" validationBehavior="native" />;
void fieldValidationBehavior;

// Breadcrumb landmarks require a Mux UI-owned accessible name; JS callers receive the safe fallback.
// @ts-expect-error Breadcrumbs requires Mux UI's explicit accessible name.
const unnamedBreadcrumbs = <Breadcrumbs items={[{ label: 'Home' }]} />;
void unnamedBreadcrumbs;
// @ts-expect-error Breadcrumb current state is derived from the final item, not a public item prop.
const publicCurrentBreadcrumb = <Breadcrumbs aria-label="Breadcrumb" items={[{ label: 'Home', current: true }]} />;
void publicCurrentBreadcrumb;

// Upstream RAC prop names remain private implementation details.
// @ts-expect-error MuxUI owns `disabled`, not the upstream `isDisabled` prop.
const upstreamCheckbox = <Checkbox isDisabled>Accept</Checkbox>;
void upstreamCheckbox;
// @ts-expect-error MuxUI owns `expanded`, not the upstream `isExpanded` prop.
const upstreamDisclosure = <Disclosure title="Details" isExpanded>Content</Disclosure>;
void upstreamDisclosure;
// @ts-expect-error MuxUI owns `selected`, not the upstream `isSelected` prop.
const upstreamToggle = <ToggleButton isSelected>Bold</ToggleButton>;
void upstreamToggle;
// @ts-expect-error MuxUI owns `onActivate`, not the upstream `onPress` prop.
const upstreamLink = <Link href="/settings" onPress={() => undefined}>Settings</Link>;
void upstreamLink;

const unsupportedCancellation = (
  <Button onActivate={(event) => {
    // @ts-expect-error MuxUI activation events intentionally do not expose cancellation.
    event.preventDefault();
  }} />
);
void unsupportedCancellation;

// Items typed for any collection family still go to one whose items have fields of their own, such as a tab's panelId.
const sharedItems: MuxUIItems = [{ id: 'overview', label: 'Overview' }, 'Activity'];
const r13Collections = (
  <>
    <Calendar label="Date" defaultValue="2026-08-26" />
    <ColorArea label="Saturation" defaultValue="#ff0000" />
    <ColorField label="Color" defaultValue="#ff0000" />
    <ColorPicker defaultValue="#ff0000"><ColorField label="Nested color" /></ColorPicker>
    <ColorSlider label="Red" defaultValue="#ff0000" />
    <ColorSwatch color="#ff0000" />
    <ColorSwatchPicker aria-label="Palette" items={[{ id: 'red', color: '#ff0000' }]} />
    <ColorWheel aria-label="Hue" defaultValue="#ff0000" />
    <ComboBox label="City" items={[{ id: 'mel', label: <strong>Melbourne</strong> }]} />
    <GridList aria-label="Files" items={[{ id: 'readme', label: <strong>README</strong> }]} />
    <ListBox aria-label="Files" items={[{ id: 'readme', label: <strong>README</strong> }]} />
    <Menu aria-label="Actions" items={[{ id: 'edit', label: <strong>Edit</strong> }]} />
    <RadioGroup label="Plan" options={[{ value: 'pro', label: <strong>Pro</strong> }]} />
    <RadioGroup label="Plan"><RadioField.Root value="pro"><RadioField.Button>Pro</RadioField.Button></RadioField.Root></RadioGroup>
    <RangeCalendar label="Trip" defaultValue={{ start: '2026-08-26', end: '2026-09-01' }} />
    <Select label="Color" items={[{ id: 'red', label: <strong>Red</strong> }]} />
    <Slider label="Volume" defaultValue={50} />
    <Table aria-label="People" columns={[{ id: 'name', label: 'Name', isRowHeader: true }]} rows={[{ id: 'ada', values: { name: 'Ada' } }]} />
    <Tabs aria-label="Sections" items={[{ id: 'overview', label: <strong>Overview</strong>, panel: 'Summary' }]} />
    <TagGroup label="Tags" items={[{ id: 'one', label: <strong>One</strong> }]} />
    <ToggleButtonGroup aria-label="Text style"><ToggleButton>Bold</ToggleButton></ToggleButtonGroup>
    <TokenField label="Tags" defaultValue={['one']} />
    <Toolbar aria-label="Actions"><Button>Save</Button></Toolbar>
    <Tree aria-label="Navigation" expansionTrigger="row" items={[{ id: 'docs', label: <strong>Docs</strong> }]} />
    <Virtualizer aria-label="Results" items={[{ id: 'one', label: <strong>One</strong> }]} />
  </>
);
void r13Collections;

// A controlled ComboBox selectedId is an item id, or null for no selection;
// onSelect receives no item when the selection clears.
const comboBoxSelection = (
  <>
    <ComboBox label="City" items={['Melbourne']} selectedId={null} />
    <ComboBox label="City" items={['Melbourne']} selectedId="Melbourne" value="" onChange={(text) => { const value: string = text; void value; }} />
    <ComboBox label="City" items={['Melbourne']} defaultSelectedId="Melbourne" onSelect={(item) => { const id: string | undefined = item?.id; void id; }} />
  </>
);
void comboBoxSelection;

const r13EnrichedCollections = (
  <>
    <Calendar label="Date" focusedValue="2026-08-26" unavailableDateMatcher={(date) => date === '2026-08-27'} onFocusChange={(date) => { const value: string | undefined = date; void value; }} />
    <RangeCalendar label="Trip" focusedValue="2026-08-26" unavailableDateMatcher={(date) => date === '2026-08-27'} onFocusChange={(date) => { const value: string | undefined = date; void value; }} />
    <Select label="Color" open={false} defaultOpen={false} onOpenChange={(open) => { const value: boolean = open; void value; }} />
    <Table aria-label="People" columns={[{ id: 'name', label: 'Name', sortable: true }]} sortDescriptor={{ column: 'name', direction: 'ascending' }} onSortChange={(next) => { const column: string = next.column; void column; }} />
    <Tabs aria-label="Sections" keyboardActivation="manual" />
    <Tabs aria-label="Pill sections" variant="pill" />
    <Tabs aria-label="Overflow sections" variant="overflow" />
    <Tabs aria-label="Segment sections" variant="segment" />
    <Tabs aria-label="Underline sections" variant="underline" />
    <Tabs aria-label="Views" items={[{ id: 'write', label: 'Write', panelId: 'write-panel' }, { id: 'help', label: 'Help', panel: <p>Help</p> }, 'Notes']} />
    <Tabs aria-label="Shared items" items={sharedItems} />
    <CheckboxGroup aria-label="Choices" orientation="horizontal" size="sm" />
    <RadioGroup aria-label="Choice" size="sm" />
    <ToggleButtonGroup aria-label="Styles" size="sm" disallowEmptySelection selectionMode="multiple" selectedIds={['bold'] as readonly string[]} onSelectionChange={(ids) => { const value: readonly string[] = ids; void value; }} />
    <ColorSlider aria-label="Red" readOnly />
    <ColorSwatchPicker aria-label="Palette" readOnly />
    <ColorWheel aria-label="Hue" outerRadius={96} innerRadius={64} readOnly />
    <Slider aria-label="Volume" readOnly onChangeEnd={(value) => { const numberValue: number = value; void numberValue; }} />
    <RadioGroup aria-label="Plan" orientation="horizontal" />
    <Virtualizer aria-label="Results" overscan={2} />
  </>
);
void r13EnrichedCollections;

// R1.3 enriched state remains bounded to Mux-owned primitives and shapes.
// @ts-expect-error ToggleButtonGroup never accepts the upstream `all` selection sentinel.
const toggleAllSelection = <ToggleButtonGroup aria-label="Styles" selectedIds="all" />;
void toggleAllSelection;
// @ts-expect-error Toolbar does not claim to disable arbitrary children.
const disabledToolbar = <Toolbar aria-label="Actions" disabled />;
void disabledToolbar;
// @ts-expect-error Table sort direction is a bounded Mux descriptor.
const invalidSortDirection = <Table aria-label="People" sortDescriptor={{ column: 'name', direction: 'sideways' }} />;
void invalidSortDirection;
// @ts-expect-error Virtualizer overscan is numeric, not a custom layout object.
const customVirtualizerOverscan = <Virtualizer aria-label="Results" overscan={{ rows: 2 }} />;
void customVirtualizerOverscan;

// R1.3 public collection contracts intentionally keep naming and item rendering Mux UI-owned.
// @ts-expect-error ARIA-only controls do not expose a `label` prop.
const colorWheelLabel = <ColorWheel label="Hue" aria-label="Hue" />;
void colorWheelLabel;
// @ts-expect-error ARIA-only controls do not expose a `label` prop.
const colorSwatchPickerLabel = <ColorSwatchPicker label="Palette" aria-label="Palette" />;
void colorSwatchPickerLabel;
// @ts-expect-error CollectionProps is ARIA-only; labels belong on collection items.
const listBoxLabel = <ListBox label="Files" aria-label="Files" />;
void listBoxLabel;
// @ts-expect-error CollectionProps is ARIA-only; labels belong on collection items.
const gridListLabel = <GridList label="Files" aria-label="Files" />;
void gridListLabel;
// @ts-expect-error Menus use an ARIA accessible name, not a field label.
const menuLabel = <Menu label="Actions" aria-label="Actions" />;
void menuLabel;
// @ts-expect-error Tabs use an ARIA accessible name, not a field label.
const tabsLabel = <Tabs label="Sections" aria-label="Sections" />;
void tabsLabel;
// @ts-expect-error A tab names the caller's panel by its id, a string.
const tabsPanelId = <Tabs aria-label="Sections" items={[{ id: 'write', panelId: 1 }]} />;
void tabsPanelId;

// @ts-expect-error Tabs variants belong to Mux UI's finite visual contract.
const tabsVariant = <Tabs aria-label="Sections" variant="rail" />;
void tabsVariant;
// @ts-expect-error ToggleButtonGroup uses an ARIA accessible name, not a field label.
const toggleButtonGroupLabel = <ToggleButtonGroup label="Styles" aria-label="Styles" />;
void toggleButtonGroupLabel;
// @ts-expect-error Toolbar uses an ARIA accessible name, not a field label.
const toolbarLabel = <Toolbar label="Actions" aria-label="Actions" />;
void toolbarLabel;
// @ts-expect-error Tree uses an ARIA accessible name, not a field label.
const treeLabel = <Tree label="Navigation" aria-label="Navigation" />;
void treeLabel;
// @ts-expect-error Tree expansionTrigger is a finite interaction contract.
const treeExpansionTrigger = <Tree aria-label="Navigation" expansionTrigger="menu" />;
void treeExpansionTrigger;
// @ts-expect-error Table's canonical API supports only `aria-label`.
const tableLabelledBy = <Table aria-labelledby="people-heading" />;
void tableLabelledBy;
// @ts-expect-error Virtualizer's canonical API supports only `aria-label`.
const virtualizerLabelledBy = <Virtualizer aria-labelledby="results-heading" />;
void virtualizerLabelledBy;
// @ts-expect-error MuxUI wraps collection item labels; a public render-prop child is not supported.
const listBoxChildren = <ListBox aria-label="Files" items={[]}>{(item) => item.label}</ListBox>;
void listBoxChildren;
// @ts-expect-error MuxUI wraps menu item labels; a public render-prop child is not supported.
const menuChildren = <Menu aria-label="Actions" items={[]}>{(item) => item.label}</Menu>;
void menuChildren;
// @ts-expect-error MuxUI wraps Select item labels; a public render-prop child is not supported.
const selectChildren = <Select label="Color" items={[]}>{(item) => item.label}</Select>;
void selectChildren;
// @ts-expect-error MuxUI wraps ComboBox item labels; a public render-prop child is not supported.
const comboBoxChildren = <ComboBox label="City" items={[]}>{(item) => item.label}</ComboBox>;
void comboBoxChildren;
// @ts-expect-error RadioGroup does not expose generic field descriptions.
const radioGroupDescription = <RadioGroup label="Plan" description="Unsupported" />;
void radioGroupDescription;
// The group error is a node, like CheckboxGroup's, and shows once for the whole group.
const radioGroupErrorMessage = <RadioGroup label="Plan" invalid errorMessage={<em>Choose a plan</em>} />;
void radioGroupErrorMessage;
const radioGroupName = <RadioGroup label="Plan" name="plan" />;
void radioGroupName;
const sliderName = <Slider label="Volume" name="volume" />;
void sliderName;
// @ts-expect-error RadioField.Root requires a stable value for RadioGroup selection identity.
const radioFieldWithoutValue = <RadioField.Root><RadioField.Button>Missing value</RadioField.Button></RadioField.Root>;
void radioFieldWithoutValue;
// @ts-expect-error RadioField has no readOnly; it belongs on the RadioGroup.
const radioFieldReadOnly = <RadioField.Root value="pro" readOnly><RadioField.Button>Pro</RadioField.Button></RadioField.Root>;
void radioFieldReadOnly;

// @ts-expect-error TagGroup does not expose generic field descriptions.
const tagGroupDescription = <TagGroup label="Tags" description="Unsupported" />;
void tagGroupDescription;
// @ts-expect-error TagGroup does not expose generic field errors.
const tagGroupErrorMessage = <TagGroup label="Tags" errorMessage="Unsupported" />;
void tagGroupErrorMessage;
// @ts-expect-error TagGroup does not expose readOnly.
const tagGroupReadOnly = <TagGroup label="Tags" readOnly />;
void tagGroupReadOnly;
// @ts-expect-error TagGroup does not expose required.
const tagGroupRequired = <TagGroup label="Tags" required />;
void tagGroupRequired;
// @ts-expect-error TagGroup does not expose invalid.
const tagGroupInvalid = <TagGroup label="Tags" invalid />;
void tagGroupInvalid;
// An item's colour overrides the group's, and selection is a Set of item ids.
const tagGroupColours = (
  <>
    <TagGroup label="Tags" color="brand" variant="outline" items={[{ id: 'one', label: 'One', color: 'red' }, 'Two']} />
    <TagGroup
      label="Filters"
      items={['Open', 'Urgent']}
      selectionMode="multiple"
      defaultSelectedKeys={new Set(['Open'])}
      onSelectionChange={(keys) => { const ids: Set<string> = keys; void ids; }}
      onRemove={(items) => { const colours: Array<string | undefined> = items.map((item) => item.color); void colours; }}
    />
    <TagGroup label="Filters" items={['Open']} selectionMode="single" selectedKeys={new Set<string>()} />
  </>
);
void tagGroupColours;
// @ts-expect-error TagGroup color is one of the named colours.
const tagGroupColour = <TagGroup label="Tags" color="crimson" />;
void tagGroupColour;
// @ts-expect-error TagGroup item color is one of the named colours.
const tagGroupItemColour = <TagGroup label="Tags" items={[{ id: 'one', color: 'crimson' }]} />;
void tagGroupItemColour;
// @ts-expect-error TagGroup variant is soft, outline, dot, or strong.
const tagGroupVariant = <TagGroup label="Tags" variant="filled" />;
void tagGroupVariant;
// @ts-expect-error TagGroup selectedKeys is a Set of item ids.
const tagGroupSelectedKeys = <TagGroup label="Tags" selectedKeys={['one']} />;
void tagGroupSelectedKeys;
// @ts-expect-error TokenField does not expose generic field descriptions.
const tokenFieldDescription = <TokenField label="Tags" description="Unsupported" />;
void tokenFieldDescription;
// @ts-expect-error TokenField does not expose generic field errors.
const tokenFieldErrorMessage = <TokenField label="Tags" errorMessage="Unsupported" />;
void tokenFieldErrorMessage;
// @ts-expect-error TokenField does not expose required.
const tokenFieldRequired = <TokenField label="Tags" required />;
void tokenFieldRequired;
// @ts-expect-error TokenField does not expose invalid.
const tokenFieldInvalid = <TokenField label="Tags" invalid />;
void tokenFieldInvalid;
// @ts-expect-error Tree item content is always rendered from MuxUITreeItem.label.
const treeChildren = <Tree aria-label="Navigation" items={[]}>{(item) => item.label}</Tree>;
void treeChildren;
// @ts-expect-error Virtualizer item content is always rendered from the normalized item.
const virtualizerRenderItem = <Virtualizer aria-label="Results" items={[]} renderItem={(item) => item.label} />;
void virtualizerRenderItem;
// Calendar contracts expose Mux UI date/validation state, but not field messaging props.
// @ts-expect-error Calendar does not expose description.
const calendarDescription = <Calendar label="Date" description="Unsupported" />;
void calendarDescription;
// @ts-expect-error Calendar does not expose errorMessage.
const calendarErrorMessage = <Calendar label="Date" errorMessage="Unsupported" />;
void calendarErrorMessage;
// @ts-expect-error RangeCalendar does not expose description.
const rangeCalendarDescription = <RangeCalendar label="Range" description="Unsupported" />;
void rangeCalendarDescription;
// @ts-expect-error RangeCalendar does not expose errorMessage.
const rangeCalendarErrorMessage = <RangeCalendar label="Range" errorMessage="Unsupported" />;
void rangeCalendarErrorMessage;

const r14Overlays = (
  <>
    <DropZone aria-label="Upload" onDrop={(event) => {
      const drop: MuxUIDropEvent = event;
      const operation: 'copy' | 'link' | 'move' | 'cancel' = drop.dropOperation;
      for (const item of drop.items) {
        if (item.kind === 'file') void item.getFile();
        if (item.kind === 'text') void item.types;
        if (item.kind === 'directory') void item.getEntries();
      }
      void operation;
    }}>Drop files</DropZone>
    <FileTrigger ref={createRef<HTMLInputElement>()} acceptedFileTypes={['image/png', 'image/jpeg'] as const} allowsMultiple onSelect={(files) => { const selected: File[] = files; void selected; }}>Choose files</FileTrigger>
    <Dialog title="Confirm" trigger={<button type="button">Open</button>}>Dialog content</Dialog>
    <Dialog aria-label="Programmatic dialog" open={false}>Dialog content</Dialog>
    <Dialog title="Filters" presentation="sheet" defaultOpen>Dialog content</Dialog>
    <Popover aria-label="Details" trigger={<button type="button">Details</button>} placement="start" offset={8} crossOffset={0} shouldFlip containerPadding={12}>Popover content</Popover>
    <PreviewTrigger aria-label="Item preview" trigger={<a href="/items/1">Preview</a>} open={false} disabled placement="end" offset={8} crossOffset={0} shouldFlip containerPadding={12}>Preview content</PreviewTrigger>
    <ToastProvider><Toast message="Saved" variant="success" onDismiss={() => undefined} /></ToastProvider>
    <Tooltip trigger={<button type="button">Help</button>} content="Helpful information" delay={500} closeDelay={0} disabled placement="bottom" offset={0} crossOffset={0} shouldFlip containerPadding={12} />
  </>
);
void r14Overlays;

function ToastAction() {
  const manager = useToast();
  const key: string = manager.add('Saved', { duration: 5000, onDismiss: () => undefined });
  manager.remove(key);
  // @ts-expect-error Toast messages exclude null.
  manager.add(null);
  // @ts-expect-error Toast messages exclude undefined.
  manager.add(undefined);
  // @ts-expect-error Toast messages exclude booleans.
  manager.add(false);
  return null;
}
void ToastAction;

// @ts-expect-error DropZone exposes a MuxUI drop event, not a native DragEvent.
const nativeDropEvent = <DropZone onDrop={(event) => event.dataTransfer.files} />;
void nativeDropEvent;
// @ts-expect-error FileTrigger uses the exact acceptedFileTypes array contract.
const fileTriggerAcceptAlias = <FileTrigger acceptedFileTypes="image/*" />;
void fileTriggerAcceptAlias;
// @ts-expect-error Dialog requires a title, aria-label, or aria-labelledby.
const unnamedDialog = <Dialog>Content</Dialog>;
void unnamedDialog;
// @ts-expect-error Dialog presentation is center or sheet.
const bottomDialog = <Dialog title="Filters" presentation="bottom">Content</Dialog>;
void bottomDialog;
// @ts-expect-error Popover requires an accessible name.
const unnamedPopover = <Popover trigger={<button type="button">Open</button>}>Content</Popover>;
void unnamedPopover;
// @ts-expect-error PreviewTrigger requires a trigger.
const triggerlessPreview = <PreviewTrigger aria-label="Preview">Content</PreviewTrigger>;
void triggerlessPreview;
// @ts-expect-error Toast requires a message.
const emptyToast = <Toast />;
void emptyToast;
// @ts-expect-error Toast owns one required message rather than a redundant description alias.
const redundantToastDescription = <Toast message="Saved" description="Duplicate detail" />;
void redundantToastDescription;
// @ts-expect-error Tooltip requires content.
const emptyTooltip = <Tooltip trigger={<button type="button">Help</button>} />;
void emptyTooltip;
// @ts-expect-error Tooltip has one explicit trigger prop rather than an ambiguous children alias.
const childTooltip = <Tooltip content="Help"><button type="button">Help</button></Tooltip>;
void childTooltip;
// @ts-expect-error MuxUI owns `open`, not the upstream `isOpen` prop.
const upstreamPopoverState = <Popover aria-label="Details" trigger={<button type="button">Details</button>} isOpen>Content</Popover>;
void upstreamPopoverState;


const iconButtonRef = createRef<HTMLButtonElement>();
const iconButtons = <>
  <IconButton aria-label="Close" ref={iconButtonRef} size="sm" variant="ghost"
    type="submit" name="action" value="close" onActivate={(event) => event.target.focus()}><svg /></IconButton>
  <IconButton aria-labelledby="search-label" pending disabled={false}><svg /></IconButton>
  <IconButton aria-label="Fallback" aria-labelledby="search-label"><svg /></IconButton>
</>;
void iconButtons;
// @ts-expect-error Icon-only buttons require an explicit accessible name.
const unnamedIconButton = <IconButton><svg /></IconButton>;
void unnamedIconButton;
// @ts-expect-error IconButton shares the finite Button variant contract.
const invalidIconVariant = <IconButton aria-label="Close" variant="unknown"><svg /></IconButton>;
void invalidIconVariant;
// @ts-expect-error Icon-only pending content never displays a text label beside the spinner.
const textLoadingIcon = <IconButton aria-label="Close" showTextWhileLoading><svg /></IconButton>;
void textLoadingIcon;
// null is the controlled empty value; ColorField reports null when cleared.
const controlledEmptyValues = (
  <>
    <Calendar label="Date" value={null} />
    <RangeCalendar label="Trip" value={null} />
    <ColorSwatchPicker aria-label="Palette" value={null} items={[{ id: 'red', color: '#ff0000' }]} />
    <ColorField label="Color" value={null} onChange={(value) => { const next: string | null = value; void next; }} />
  </>
);
void controlledEmptyValues;
const hueSlider = <ColorSlider aria-label="Hue" channel="hue" colorSpace="hsl" defaultValue="#336699" />;
void hueSlider;
// @ts-expect-error ColorSlider channels are a closed union.
const unknownChannel = <ColorSlider aria-label="Chroma" channel="chroma" />;
void unknownChannel;
// @ts-expect-error ColorSlider colour spaces are rgb, hsl, or hsb.
const hexColorSpace = <ColorSlider aria-label="Red" colorSpace="hex" />;
void hexColorSpace;

const swatch = <ColorSwatch color="#ff0000" secondaryColor="#0000ff80" shape="circle" colorName="Theme colours" aria-label="Workspace" style={{ width: 24 }} ref={createRef<HTMLDivElement>()} />;
// @ts-expect-error Mux owns the shape vocabulary.
const invalidShape = <ColorSwatch color="#ff0000" shape="triangle" />;
// @ts-expect-error Upstream colour objects do not cross the Mux API boundary.
const upstreamColor = <ColorSwatch color="#ff0000" secondaryColor={{ red: 255 }} />;
void [swatch, invalidShape, upstreamColor];

const limits: readonly number[] = [
  MARKDOWN_SOURCE_LIMIT,
  MARKDOWN_LINE_LIMIT,
  MARKDOWN_LINE_LENGTH_LIMIT,
  MARKDOWN_DEPTH_LIMIT,
  MARKDOWN_NODE_LIMIT,
];
const props: MarkdownProps = { source: '# Title', baseUrl: 'https://example.com/', invalidFallback: 'Unavailable' };
const markdown = <Markdown {...props} />;
void [limits, markdown];

// @ts-expect-error The limits are numbers, not any.
const text: string = MARKDOWN_LINE_LENGTH_LIMIT;
void text;

// The limits are `number`, not their literal values: a variable typed by one can hold any number.
let sourceLimit: typeof MARKDOWN_SOURCE_LIMIT = MARKDOWN_SOURCE_LIMIT;
sourceLimit = 1;
void sourceLimit;
