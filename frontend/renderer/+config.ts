export { config as default };

import type { Config } from 'vike/types';
import vikeReact from 'vike-react/config';

const config = {
  extends: [vikeReact],
  clientRouting: true,
  hydrationCanBeAborted: true,
  // Browser translation rewrites React-managed text nodes, which makes React
  // commits fail with NotFoundError (removeChild / insertBefore). Keep the
  // app untranslated across every page.
  htmlAttributes: { translate: 'no' },
  headHtmlBegin: '<meta name="google" content="notranslate" />',
  meta: {
    title: {
      env: { server: true, client: true },
    },
    description: {
      env: { server: true },
    },
  },
} satisfies Config;
