/** Product services excluded from Deepsleek, including their earlier Harness package names. */
export const REMOVED_SERVICES: ReadonlySet<string> = new Set([
  '@deepseek-ai/dsh-anonymous-user-id',
  '@deepseek-ai/dsh-api-account-controller',
  '@deepseek-ai/dsh-client-product-analytics',
  '@deepseek-ai/dsh-client-ui-account-notifications',
  '@deepseek-ai/dsh-client-ui-deepseek-model-label-1017',
  '@deepseek-ai/dsh-client-ui-message-feedback',
  '@deepseek-ai/dsh-client-ui-settings-account',
  '@deepseek-ai/dsh-client-ui-settings-session-log',
  '@deepseek-ai/dsh-command-feedback',
  '@deepseek-ai/dsh-deepseek-account',
  '@deepseek-ai/dsh-deepseek-account-notifications',
  '@deepseek-ai/dsh-deepseek-account-platform',
  '@deepseek-ai/dsh-deepseek-chat-import',
  '@deepseek-ai/dsh-desktop-publisher',
  '@deepseek-ai/dsh-host-environment',
  '@deepseek-ai/dsh-host-product-telemetry-otel',
  '@deepseek-ai/dsh-llm-deepseek-account',
  '@deepseek-ai/dsh-message-feedback',
  '@deepseek-ai/dsh-plugin-package-inventory-deepseek',
  '@deepseek-ai/dsh-remote-config',
  '@deepseek-ai/dsh-session-log-deepseek',
  '@deepseek-ai/dsh-session-telemetry-otel',
  '@deepseek-ai/dsh-speech-to-text-deepseek',
  '@deepseek-ai/dsh-text-to-speech-deepseek',
  '@deepseek-ai/dsh-web-deepseek-api',
  '@deepseek-ai/dsh-web-search-deepseek',
])

/** Exclude retired services and standalone telemetry packages from every shipped runtime graph. */
export const UNMOUNTED_SERVICES: ReadonlySet<string> = new Set([
  ...REMOVED_SERVICES,
  '@deepseek-ai/dsh-session-telemetry',
  '@deepseek-ai/dsh-otel',
])

/**
 * Read the package identity after stripping a dependency protocol such as `npm:` at the call site.
 * @param specifier - package name, versioned npm target, or package subpath.
 * @returns Package name without a version or subpath.
 */
export function barePackageName(specifier: string): string {
  return /^(?:@[^/]+\/)?[^/@]+/.exec(specifier)?.[0] ?? specifier
}
