# Request gateway

The gateway connects the public site and the authenticated panel to the same application. Environment-specific configuration, credentials and release tooling live outside this repository.

## Contract

- Accept requests only for configured hosts. Keep administrative and maintenance endpoints off the public site.
- Discard client-supplied identity headers. Forward only the cookies the application needs.
- Require verified identity and an application session for protected operations. Prevent caching of private responses.
- Keep scheduled maintenance separate from visitor requests.

## Local verification

Run `npm test` from the repository root. The [authentication tests](../../tests/admin-auth.test.ts), [integration tests](../../tests/admin-integration.test.ts) and [health checks](../../tests/health.test.ts) exercise the boundary using simulated requests and local fixtures. They need no service credentials.

Report suspected issues using the [security policy](../../SECURITY.md).
