import { Button, IconButton, Menu, type ButtonProps } from '@muxui/react';

const icon = <svg aria-hidden="true" />;

// Button takes an icon before its label, and the narrow icon-only form requires the icon and the label that names it.
const withIcon = <Button icon={icon}>Share</Button>;
const narrow = <Button iconOnly="narrow" icon={icon} variant="neutral" size="sm" pending>Share</Button>;
// @ts-expect-error A narrow icon-only Button requires its icon.
const narrowWithoutIcon = <Button iconOnly="narrow">Share</Button>;
// @ts-expect-error A narrow icon-only Button requires the label that names it.
const narrowWithoutLabel = <Button iconOnly="narrow" icon={icon} aria-label="Share" />;
// @ts-expect-error Button's icon-only form is narrow only; an always icon-only control is IconButton.
const alwaysIconOnly = <Button iconOnly icon={icon}>Share</Button>;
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
// @ts-expect-error iconOnly is true or narrow.
const unknownForm = <Menu.Trigger iconOnly="wide" icon={icon}>Share</Menu.Trigger>;

void [withIcon, narrow, narrowWithoutIcon, narrowWithoutLabel, alwaysIconOnly, spread, wrapperIconOnly, iconButtonIcon,
  textTriggerIcon, narrowTrigger, narrowTriggerWithoutIcon, narrowTriggerWithoutLabel, iconTriggerIcon, unknownForm];
