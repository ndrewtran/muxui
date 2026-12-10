// The Image example loads its picture from https://placehold.co. A test that puts catalog examples on a page with `setContent`
// waits for the page's `load`, so that host's response time would become the test's. answerPlaceholderImages answers the host
// on the page itself with a 1x1 PNG and lets every other request through. The example declares its width and height, which fix
// its box, so the picture's own size changes nothing a test measures.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

/** Answers https://placehold.co on `page` with a PNG. Call it before the page's content is set. */
export function answerPlaceholderImages(page) {
  return page.route('https://placehold.co/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: png }));
}
