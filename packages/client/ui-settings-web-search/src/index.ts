/**
 * Web-search settings page, node half. The empty apply exists so the plugin
 * appears in the host cordis.yml / Loader; the browser half owns the page
 * through exports["./client"], discovered from the package.json dsh.client
 * declaration. The web plugin owns the settings namespace this page edits.
 */

/** Host plugin body — no host-side behavior for this surface plugin. */
export function apply(): void {}
