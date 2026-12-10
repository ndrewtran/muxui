import assert from 'node:assert/strict';
import test from 'node:test';
import { browserEngines } from './harness.mjs';
import { contrast, hoverSetups, hoverVariants, withLinkTabs } from './tabs-fixture.mjs';

// A list of navigation tabs is Mux Links that carry the tab classes. Link's own colours (rest, hover, pressed, and the
// dark scheme's) must not reach such a tab: an unselected one paints the label a Tab button paints at rest, and the
// default content colour hovered and pressed, at 4.5:1 on its fill. Pressed is checked under the pointer, with the
// pointer moved off while the button is held (`:active` alone), and from a touch pointer that never hovers. A Tab
// button takes the selection on a mouse press, so its touch press is the unselected pressed reference.
// Here the pages that set their scheme by the scheme attribute or by the CSS `color-scheme` property alone;
// tabs-link-label-both.test.mjs holds the pages that set both.
// Runs in every engine named by MUXUI_BROWSER_ENGINES (see harness.mjs).

for (const engine of browserEngines()) {
  test(`a link that carries the tab classes paints a Tab's label in every state in ${engine}`, { timeout: 300_000 }, async (t) => {
    await withLinkTabs(engine, async ({ tab, open, read, touchDown, touchCancel }) => {
      for (const setup of Object.keys(hoverSetups).filter((setup) => setup !== 'both')) {
        for (const scheme of ['light', 'dark']) {
          await t.test(`${scheme} scheme set by ${setup}`, async () => {
            const problems = [];
            for (const variant of hoverVariants) {
              await open(setup, scheme);
              const button = tab.locator(`#buttons-${variant} [role="tab"]`).nth(1);
              const link = tab.locator(`#links-${variant} .muxui-tabs__tab`).nth(1);
              const where = (state) => `${variant} link tab ${state} in the ${scheme} scheme set by ${setup}`;
              const expectDefault = (state, read) => {
                if (read.selected) problems.push(`${where(state)}: the tab became selected`);
                if (read.label !== read.defaultColor) problems.push(`${where(state)}: label rgb(${read.label}) is not the default content colour rgb(${read.defaultColor})`);
                const ratio = contrast(read.text, read.fill);
                if (ratio < 4.5) problems.push(`${where(state)}: label rgb(${read.text}) on fill rgb(${read.fill}) is ${ratio.toFixed(2)}:1`);
              };

              const [buttonRest, linkRest] = [await read(button), await read(link)];
              if (linkRest.label !== buttonRest.label) problems.push(`${where('at rest')}: label rgb(${linkRest.label}) is not the Tab button's rgb(${buttonRest.label})`);

              await touchDown(button);
              await tab.waitForFunction((node) => node.hasAttribute('data-muxui-state-pressed'), await button.elementHandle());
              const buttonTouch = await read(button);
              await touchCancel(button);
              if (buttonTouch.selected || buttonTouch.label !== buttonTouch.defaultColor) problems.push(`${variant} Tab button pressed by touch in the ${scheme} scheme set by ${setup}: label rgb(${buttonTouch.label}), selected ${buttonTouch.selected}`);

              const box = await link.boundingBox();
              await tab.mouse.move(box.x + (box.width / 2), box.y + (box.height / 2));
              await tab.waitForFunction((node) => node.hasAttribute('data-muxui-state-hovered'), await link.elementHandle());
              expectDefault('hovered', await read(link));
              await tab.mouse.down();
              await tab.waitForFunction((node) => node.hasAttribute('data-muxui-state-pressed'), await link.elementHandle());
              expectDefault('pressed', await read(link));
              await tab.mouse.move(box.x + (box.width / 2), box.y + 400);
              await tab.waitForFunction((node) => !node.matches(':hover') && node.matches(':active'), await link.elementHandle());
              expectDefault('held with the pointer moved off', await read(link));
              await tab.mouse.up();

              await open(setup, scheme);
              await touchDown(link);
              await tab.waitForFunction((node) => node.hasAttribute('data-muxui-state-pressed'), await link.elementHandle());
              expectDefault('pressed by touch', await read(link));
              await touchCancel(link);
            }
            assert.deepEqual(problems, []);
          });
        }
      }
    });
  });
}
