# Access decision preview (separate from lighting)

A local Node 22 library and one-shot pipe reader for an integrator's supervised
test of MySenam's existing online entry API. No physical door control, automatic
admission, offline credentials, PIN provisioning, listener, or exit gating.
Use a separate unprivileged OS identity and installation directory, distinct
from the lighting gateway; never share the occupancy or entry key between
services. No npm dependencies. Do not install this as a door controller.

Create a dedicated venue-owned entry key (*For a door or turnstile*) and
store it as `MYSENAM_ACCESS_KEY` in a protected process environment, never in
config, command arguments or Git. Copy the example config to a protected
location, verify the trusted HTTPS installation and fixed court/resource ID.
The key is venue-scoped on the server, not cryptographically restricted to this
door; the local mapping is fixed by config. The reader accepts only a personal
entry token, raw booking check-in token or same-install canonical booking QR URL.
The URL is parsed locally, never visited. No short booking code or arbitrary
URL is accepted.

An authorized reader can pipe one synthetic scan (and EOF) to
`node src/check.mjs /path/to/private-config.json`. Do not type or paste real
tokens in a shell command, save them to disk, or use a production venue for
commissioning. For library integration, import `createReviewer` from
`src/client.mjs` and pass a scan to the returned asynchronous function.
No credential or name is returned, printed, cached or queued by the helper.
The server still logs the entry check under its existing retention policy.
Use a synthetic test venue only.

Each check sends `record: false` to the fixed door, rejects bad, expired,
unknown or late replies, and returns a fixed `eligible`, `denied` or
`unavailable` advisory decision with a bounded reason. A concurrent scan is
refused, not queued. No retries and no offline grants. Eligibility is a
preview, not an admission: never attach a relay or lock to this result.
A subsequent real admission would require a fresh authoritative server check
with the existing recording rules, and a separately reviewed hardware
integration, anti-tailgating measures and independent life-safety controls.
Egress must work locally without the gateway, network or MySenam. This preview
does not call the exit endpoint. No hardware or vendor interoperability has
been verified. TTLock/Igloohome provisioning remains blocked on vendor access.

Run `npm test` in this directory for mock tests. Five focused client tests
passed in Node 22.16.0 using hash-matched committed source and test files.
The CLI, server regression, real entry API and hardware were not exercised. See the
[entry API](../../docs/integrations/external-api.md#for-devices) for authoritative
authorization and recording rules.
