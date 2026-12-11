import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-svelte'],
  // WXT builds MV2 for Firefox by default. Use MV3 everywhere.
  manifestVersion: 3,
  // Use explicit imports so every file shows where its names come from.
  imports: false,
  manifest: ({ browser }) => ({
    name: 'Explain This',
    description:
      'Highlight text, right-click "Explain this", and your local LLM explains it using the page as context.',
    permissions: ['contextMenus', 'activeTab', 'scripting', 'storage'],
    // No port in the pattern means any port. Firefox has had bugs with ports in patterns.
    host_permissions: ['http://localhost/*', 'http://127.0.0.1/*'],
    optional_host_permissions: ['http://*/*', 'https://*/*'],
    // Firefox's default MV3 policy adds upgrade-insecure-requests, which turns
    // http:// requests to LAN servers into https:// and breaks them. This is
    // Chrome's default policy, set explicitly so Firefox uses it too.
    content_security_policy: {
      extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self';",
    },
    action: { default_title: 'Explain This settings' },
    ...(browser === 'firefox'
      ? {
          browser_specific_settings: {
            gecko: {
              id: 'explain-this@personal.local',
              strict_min_version: '128.0',
              data_collection_permissions: {
                required: ['websiteContent', 'browsingActivity'],
              },
            },
          },
        }
      : {}),
  }),
});
