import { describe, expect, it } from 'vitest';
import config from '../wxt.config';

type ManifestFn = (env: { browser: string }) => { content_security_policy?: { extension_pages?: string } };

function manifestFor(browser: string) {
  return (config.manifest as ManifestFn)({ browser });
}

describe('manifest content security policy', () => {
  // Firefox's default MV3 policy includes upgrade-insecure-requests, which
  // turns http:// requests to LAN servers (such as http://192.168.1.10:4000)
  // into https:// and makes them fail.
  for (const browser of ['firefox', 'chrome']) {
    it(`sets a policy without upgrade-insecure-requests for ${browser}`, () => {
      const csp = manifestFor(browser).content_security_policy?.extension_pages;
      expect(csp).toBeDefined();
      expect(csp).toContain("script-src 'self'");
      expect(csp).not.toContain('upgrade-insecure-requests');
    });
  }
});
