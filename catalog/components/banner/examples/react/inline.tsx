import { Banner, Button, Link } from '@muxui/react';

function AlertGlyph() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg>;
}

function CheckGlyph() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="m9 12 2 2 4-4" /></svg>;
}

export function InlineBannerExample() {
  return <div style={{ display: 'grid', gap: '1rem', maxInlineSize: '36rem' }}>
    {/* An error after the form was sent: an alert, with a list in the message and a Link to fix it. */}
    <Banner placement="inline" role="alert" tone="danger" title="Some fields could not be saved" icon={<AlertGlyph />}
      actions={<Link href="#profile">Open your profile</Link>}>
      <ul>
        <li>The display name is longer than 30 characters.</li>
        <li>The website must start with https://.</li>
      </ul>
      <p>Everything else you entered is kept below.</p>
    </Banner>
    {/* A confirmation after a full page load: a status, with an action that posts without script. */}
    <Banner placement="inline" role="status" tone="success" icon={<CheckGlyph />}
      actions={<form method="post" action="#undo"><Button type="submit" size="sm" variant="neutral">Undo</Button></form>}>
      You muted the Garden Club. Its posts no longer show in your feed.
    </Banner>
  </div>;
}
