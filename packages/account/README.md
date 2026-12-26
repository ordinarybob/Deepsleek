---
description: "Host-side API-key authentication for configured DeepSeek-compatible endpoints."
kind: "package-group"
---

# account/ — API-key authentication

English | [中文](README.zh.md)

## Summary

The `account/` group contains the Host service that binds API keys to configured request destinations. [`credentials/`](../credentials/README.md) owns the credential store.

## Table of Contents

- [Packages](#packages)
- [Related documentation](#related-documentation)
- [Dev Note](#dev-note)

-----

<a id="packages"></a>
## Packages

| Package | Role | ctx key |
|---|---|---|
| [`deepseek-auth/`](deepseek-auth/README.md) | Checks the origin before authorizing a plugin request | `ctx.deepseekAuth` |

-----

<a id="related-documentation"></a>
## Related documentation

- [DeepSeek API-key route](../llm/llm-deepseek-api-key/README.md) — setting the endpoint and key reference.
- [Credentials](../../docs/subsystems/credentials.md) — local key storage and resolution.
- [Capability seams](../../docs/capability-seams.md) — the Service Definition / Service Provider / Consumer split this family follows.

<a id="dev-note"></a>
## Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
