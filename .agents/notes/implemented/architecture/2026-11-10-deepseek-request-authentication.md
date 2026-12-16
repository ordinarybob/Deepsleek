# Agent Note: API-key authorization for DeepSeek-compatible endpoints

Status: implemented

English | [中文](2026-11-10-deepseek-request-authentication.zh.md)

## Problem

A model request needs a credential that belongs to its destination. A project can supply local configuration, while an interactive user may already have a key in the credential store. If those inputs select a new endpoint independently, a checkout could direct a stored key to another service. The model protocol should not own the user's credential store or the rules for selecting a destination.

## Decision

The [API-key route](../../../../packages/llm/llm-deepseek-api-key/README.md) connects its current deployment and key reference to [`ctx.deepseekAuth`](../../../../packages/account/deepseek-auth/README.md). One active connection owns the route. Its disposer releases that connection. A request can supply a snapshot of its deployment to keep the key and URL from the same configuration. Without a connection the service looks for `DEEPSEEK_BASE_URL` in the process environment and the Harness home. A project `.env` cannot select the destination.

The service checks that the request accepts an API key and that its destination has the configured HTTP or HTTPS origin, including the port. It excludes URLs with embedded credentials. Only then can the caller resolve the key through [the credential service](../../../../packages/credentials/credentials/README.md). The service validates the key and returns the endpoint and headers together. The caller sends them to that endpoint and refuses redirects.

The base route supplies `x-api-key` for Messages. A caller asking for account billing receives no credential. The service has no account sign-in, billing fallback or network client.

## Alternatives considered

**Expose credentials through `ctx.llm`.** This would couple every consumer to a model service and require each one to enforce the same endpoint rules.

**Resolve the key inside each transport.** Each plugin would need to choose the credential source, validate the key and check the destination. The credential package owns reference resolution and key validation. The authentication service owns the destination check and header construction. Each transport retains responsibility for its protocol and errors.

**Accept a key without an explicit endpoint.** A built-in endpoint would choose a recipient on the user's behalf. The route stays configurable when the address is missing and refuses to send a model request.

## Consequences

A configured key cannot authorize a different origin or an account-only request. A missing key or ineligible destination yields no authorization. An invalid connection or unusable key raises an explicit error. Credential store failures propagate to the caller. Authentication tests cover destination selection, account-only requests, missing settings, replacement of a disposed route and credential failures. The [profile guide](../../../../docs/upgrade-guide/v0.3.0-rc.3/pristine-profiles/guide.md) describes the required user configuration.
