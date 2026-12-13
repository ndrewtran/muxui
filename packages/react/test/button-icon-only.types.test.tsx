import { Button, IconButton, Menu, type ButtonProps } from '@muxui/react';

const icon = <svg aria-hidden="true" />;

// Button takes an icon before its label, and the narrow icon-only form requires the icon and the label that names it.
const withIcon = <Button icon={icon}>Share</Button>;
const narrow = <Button iconOnly="narrow" icon={icon} variant="neutral" size="sm" pending>Share</Button>;
// @ts-expect-error A narrow icon-only Button requires its icon.
const narrowWithoutIcon = <Button iconOnly="narrow">Share</Button>;
// @ts-expect-error A narrow icon-only Button requires the label that names it.
const narrowWithoutLabel = <Button iconOnly="narrow" icon={icon} aria-label="Share" />;
// @ts-expect-error Button's icon-only forms are narrow and square; an icon-only control named by aria-label is IconButton.
const alwaysIconOnly = <Button iconOnly icon={icon}>Share</Button>;
// iconOnly="square" has the narrow form's requirements, and trailingIcon goes with any form.
const square = <Button iconOnly="square" icon={icon} trailingIcon={icon}>Sort</Button>;
const trailingOnly = <Button trailingIcon={icon}>Sort</Button>;
// @ts-expect-error A square icon-only Button requires its icon.
const squareWithoutIcon = <Button iconOnly="square">Sort</Button>;
// @ts-expect-error A square icon-only Button requires the label that names it.
const squareWithoutLabel = <Button iconOnly="square" icon={icon} aria-label="Sort" />;
// ButtonProps stays the props a wrapper spreads into Button; it leaves the narrow form to Button's own type.
const spread = (props: ButtonProps) => <Button {...props} />;
// @ts-expect-error ButtonProps has no iconOnly.
const wrapperIconOnly: ButtonProps = { iconOnly: 'narrow' };
// @ts-expect-error IconButton's children are its icon; it takes no icon prop.
const iconButtonIcon = <IconButton aria-label="Share" icon={icon}>{icon}</IconButton>;

// Menu.Trigger: a text trigger may lead with an icon; iconOnly="narrow" requires the icon and label and needs no aria-label.
const textTriggerIcon = <Menu.Trigger icon={icon}>Share</Menu.Trigger>;
const narrowTrigger = <Menu.Trigger iconOnly="narrow" icon={icon} variant="ghost">Share</Menu.Trigger>;
// @ts-expect-error A narrow Menu.Trigger requires its icon.
const narrowTriggerWithoutIcon = <Menu.Trigger iconOnly="narrow">Share</Menu.Trigger>;
// @ts-expect-error A narrow Menu.Trigger requires the label that names it.
const narrowTriggerWithoutLabel = <Menu.Trigger iconOnly="narrow" icon={icon} aria-label="Share" />;
// @ts-expect-error An IconButton trigger's children are its icon; it takes no icon prop.
const iconTriggerIcon = <Menu.Trigger iconOnly aria-label="Share" icon={icon}>{icon}</Menu.Trigger>;
const squareTrigger = <Menu.Trigger iconOnly="square" icon={icon} trailingIcon={icon}>Sort</Menu.Trigger>;
const textTriggerChevron = <Menu.Trigger trailingIcon={icon}>Sort</Menu.Trigger>;
// @ts-expect-error A square Menu.Trigger requires its icon.
const squareTriggerWithoutIcon = <Menu.Trigger iconOnly="square">Sort</Menu.Trigger>;
// @ts-expect-error An IconButton trigger's children are its icon; it takes no trailingIcon.
const iconTriggerTrailing = <Menu.Trigger iconOnly aria-label="Sort" trailingIcon={icon}>{icon}</Menu.Trigger>;
// @ts-expect-error IconButton takes no trailingIcon.
const iconButtonTrailing = <IconButton aria-label="Sort" trailingIcon={icon}>{icon}</IconButton>;
// @ts-expect-error iconOnly is true, narrow or square.
const unknownForm = <Menu.Trigger iconOnly="wide" icon={icon}>Share</Menu.Trigger>;

void [withIcon, narrow, narrowWithoutIcon, narrowWithoutLabel, alwaysIconOnly, spread, wrapperIconOnly, iconButtonIcon,
  textTriggerIcon, narrowTrigger, narrowTriggerWithoutIcon, narrowTriggerWithoutLabel, iconTriggerIcon, unknownForm,
  square, trailingOnly, squareWithoutIcon, squareWithoutLabel, squareTrigger, textTriggerChevron, squareTriggerWithoutIcon,
  iconTriggerTrailing, iconButtonTrailing];

// An app switches between the text form and an icon-only one from its own breakpoint, with one element. The packed consumer in
// catalog-examples-types.test.mjs compiles the same toggles with exactOptionalPropertyTypes.
declare const compact: boolean;
const toggledButton = <Button iconOnly={compact ? 'square' : undefined} icon={icon} trailingIcon={icon}>Sort</Button>;
const toggledNarrowButton = <Button iconOnly={compact ? 'narrow' : undefined} icon={icon}>Share</Button>;
const toggledTrigger = <Menu.Trigger iconOnly={compact ? 'square' : undefined} icon={icon} trailingIcon={icon}>Sort</Menu.Trigger>;
const toggledNarrowTrigger = <Menu.Trigger iconOnly={compact ? 'narrow' : undefined} icon={icon}>Share</Menu.Trigger>;
void [toggledButton, toggledNarrowButton, toggledTrigger, toggledNarrowTrigger];
