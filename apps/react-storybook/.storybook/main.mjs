import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { managerThemeCss, previewThemeCss } from './theme.mjs';
import { measurePaletteViteConfig } from './measure-palette.mjs';

const reactAssets = resolve(import.meta.dirname, '../../../packages/react/assets');
const reactStyles = readFileSync(
  resolve(import.meta.dirname, '../../../packages/react/generated/styles.css'),
  'utf8',
);
const muxuiFontCss = (reactStyles.match(/@font-face\s*\{[^}]+\}/gu) ?? [])
  .map((fontFace) => fontFace.replaceAll("../assets/fonts/", './fonts/'))
  .join('\n');
const muxuiPreviewColorSchemeBootstrap = `<script>
  (() => {
    const globals = new URLSearchParams(window.location.search).get('globals') ?? '';
    document.documentElement.setAttribute(
      'data-muxui-color-scheme',
      /(?:^|;)colorScheme:dark(?:;|$)/u.test(globals) ? 'dark' : 'light',
    );
  })();
</script>`;

export default {
  stories: ['generated/**/*.stories.mjs'],
  storySorts: [{ method: 'alphabetical' }],
  addons: ['@storybook/addon-docs', '@storybook/addon-a11y'],
  staticDirs: [reactAssets],
  managerHead: (head) => `${head}<style id="muxui-storybook-fonts">${muxuiFontCss}</style><style id="muxui-storybook-theme">${managerThemeCss()}</style>`,
  previewHead: (head) => `${head}${muxuiPreviewColorSchemeBootstrap}<style id="muxui-storybook-preview-theme">${previewThemeCss()}</style>`,
  core: {
    // The What's new notification depends on a live storybook.js.org fetch
    // and a shared dismissal cache, so it appears nondeterministically.
    disableWhatsNewNotifications: true,
  },
  framework: {
    name: '@storybook/react-vite',
    options: {},
  },
  viteFinal: measurePaletteViteConfig,
  // The stories read their props from the catalog, so neither the docgen
  // server nor the builder's docgen runs.
  features: {
    docgenServer: false,
  },
  typescript: {
    reactDocgen: false,
  },
  docs: {
    autodocs: 'tag',
  },
};
