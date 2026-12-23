import { createRef } from 'react';
import { Banner, Button, Link, type BannerInlineProps, type BannerPageProps, type BannerProps } from '@muxui/react';

const ref = createRef<HTMLElement>();

const page = <Banner ref={ref} title="Maintenance" emphasis="solid" customColor="#6d28d9" align="center" label="Site notice" alert
  actions={[{ id: 'schedule', label: 'See the schedule', onAction: () => {} }]} link={{ label: 'Status', href: '#status' }}>Read-only on Saturday.</Banner>;
const explicitPage = <Banner placement="page" tone="warning" emphasis="striped">Read-only on Saturday.</Banner>;
const dismissButton = <Banner dismissible dismissControl="button" dismissLabel="Dismiss">Sign-up is open.</Banner>;
const inline = <Banner ref={ref} placement="inline" role="alert" tone="danger" title="Not saved" emphasis="subtle" align="start" dismissible
  actions={<><Button size="sm" variant="neutral">Retry</Button><Link href="#help">Help</Link></>}>
  <p>Two fields need a fix.</p>
</Banner>;
const status = <Banner placement="inline" role="status" actions={<form method="post"><Button type="submit" size="sm">Undo</Button></form>}>Saved.</Banner>;
const unannounced = <Banner placement="inline">Sign-up is paused.</Banner>;
const pageProps: BannerPageProps = { title: 'Maintenance' };
const inlineProps: BannerInlineProps = { placement: 'inline', role: 'status' };
const props: BannerProps[] = [pageProps, inlineProps];
void [page, explicitPage, dismissButton, inline, status, unannounced, props];

// @ts-expect-error a page Banner is a region or an alert; role belongs to inline.
const pageRole = <Banner role="status">Saved.</Banner>;
// @ts-expect-error a page Banner takes its actions as data, not nodes.
const pageNodeActions = <Banner actions={<Button>Retry</Button>}>Saved.</Banner>;
// @ts-expect-error an inline Banner is subtle only.
const inlineSolid = <Banner placement="inline" emphasis="solid">Saved.</Banner>;
// @ts-expect-error an inline Banner is subtle only.
const inlineStriped = <Banner placement="inline" emphasis="striped">Saved.</Banner>;
// @ts-expect-error an inline Banner aligns to the start only.
const inlineCentre = <Banner placement="inline" align="center">Saved.</Banner>;
// @ts-expect-error an inline Banner takes no custom colour.
const inlineCustom = <Banner placement="inline" customColor="#6d28d9">Saved.</Banner>;
// @ts-expect-error an inline Banner takes its Link in the actions or the message.
const inlineLink = <Banner placement="inline" link={{ label: 'Status', href: '#status' }}>Saved.</Banner>;
// @ts-expect-error an inline Banner has no name.
const inlineLabel = <Banner placement="inline" label="Notice">Saved.</Banner>;
// @ts-expect-error an inline Banner is announced with role="alert", not alert.
const inlineAlert = <Banner placement="inline" alert>Saved.</Banner>;
// @ts-expect-error an inline Banner takes a dismiss Button in its actions.
const inlineDismissControl = <Banner placement="inline" dismissible dismissControl="button">Saved.</Banner>;
// @ts-expect-error a dismiss control is an icon or a button.
const textDismissControl = <Banner dismissible dismissControl="text">Saved.</Banner>;
// @ts-expect-error an inline Banner is a status, an alert or nothing, never a region.
const inlineRegion = <Banner placement="inline" role="region">Saved.</Banner>;
// @ts-expect-error placement is page or inline.
const sidebar = <Banner placement="sidebar">Saved.</Banner>;
void [pageRole, pageNodeActions, inlineSolid, inlineStriped, inlineCentre, inlineCustom, inlineLink, inlineLabel, inlineAlert, inlineDismissControl, textDismissControl, inlineRegion, sidebar];
