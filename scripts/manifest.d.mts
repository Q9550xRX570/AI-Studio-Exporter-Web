export type BrowserTarget = 'gecko' | 'chromium' | 'safari';

export interface ExtensionManifest {
  manifest_version: 3;
  name: string;
  short_name: string;
  version: string;
  description: string;
  icons: Record<string, string>;
  action: Record<string, unknown>;
  permissions: string[];
  host_permissions: string[];
  content_scripts: Array<Record<string, unknown>>;
  content_security_policy: { extension_pages: string };
  background: {
    scripts?: string[];
    service_worker?: string;
    persistent?: boolean;
  };
  browser_specific_settings?: {
    gecko?: {
      id: string;
      strict_min_version: string;
      data_collection_permissions?: { required: string[] };
    };
    gecko_android?: { strict_min_version: string };
  };
}

export function generateManifest(target: BrowserTarget, version: string): ExtensionManifest;
export function writeManifest(target: BrowserTarget, outDir: string, rootDir: string): void;
