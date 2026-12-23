import { Banner } from '@muxui/react';

function WarningGlyph() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3 2 21h20L12 3zM12 10v4M12 17h.01" /></svg>;
}

export function StripedBannerExample() {
  return <Banner
    emphasis="striped"
    tone="warning"
    title="Read-only"
    icon={<WarningGlyph />}
    align="center"
    link={{ label: 'Status page', href: '#status' }}
  >
    The site is moving to a new server. You can read everything, and post again when it is done.
  </Banner>;
}
