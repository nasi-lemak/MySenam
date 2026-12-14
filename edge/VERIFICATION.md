# MySenam Edge — verification and commissioning gate

Status: **not hardware certified**. Draft implementations must not be represented as commissioned
or safe to actuate based on unit tests, mock protocol replies, GitHub mergeability, or this document.

## Before the lab

Record the exact Git commit/release digest, gateway hardware and OS, Node version, network diagram,
device model/firmware, approved mapping, installer and venue owner. Keep credentials, personal
information, network secrets and access tokens out of evidence. Use a disconnected lab or dedicated
test VLAN, never production equipment for destructive or fault-injection tests. Use qualified
electrical/BMS/access technicians for their respective systems.

Run from the repository root:

```sh
cd edge
npm ci
npm run check
```

No hardware is needed for the Node test suite. The mixed-brand test injects mock HTTP and command
transports for HA, Shelly and MQTT. The resilience test injects time, cloud snapshots and circuit
feedback. Neither establishes transport compatibility with physical equipment. From the repository
root, `npm test` runs these tests too (`tests/edge-package.test.ts`) with the application suite. Record
actual exit codes and CI links. Never mark a test passed merely because it is present.

## Lab and venue commissioning matrix

For each row record pass / fail / not run / not applicable, date, operator, observed result,
evidence reference and remediation. All required rows for a chosen deployment must pass before
apply mode; any non-applicable row needs a reason. Test each physical mapping individually.

| ID | Scope | Required observation |
| --- | --- | --- |
| NET-01 | Network | Dedicated VLAN/ACL, only approved endpoints reachable, no public inbound listeners, customer and office segments isolated |
| NET-02 | Identity | Wrong endpoint/device identity and revoked occupancy key fail closed; no credential printed |
| NET-03 | Connectivity | WAN loss, DNS failure, packet loss and reconnect: no stale queued commands, no false successful heartbeat |
| NET-04 | Time | NTP sync, clock discontinuity, midnight/overnight and long sleep: fresh scheduling required; a gateway clock set more than two minutes off is refused as a clock fault and sends nothing |
| CFG-01 | Mapping | Confirm correct venue, every linked floor, actual circuit, manual override and allowed equipment |
| CFG-02 | Exclusions | No emergency lighting, safety PLC, alarms or direct compressor/lock power; separate physical safety controls |
| CTL-01 | Dry run | Full booking cycle with no physical writes; verify actual relay/BMS state independently |
| CTL-02 | Demand | Confirm lead/tail boundaries, overlapping bookings and shared circuits; exclude cancelled/test/no-show/payment holds |
| CTL-03 | Override | Both positions of maintained manual override, including change during command preparation |
| CTL-04 | Auto-off | Disabled until approved; two fresh consecutive empty observations after fault/restart/long gap; a booking cancelled during play keeps its lights until its original end |
| CTL-05 | Feedback | Simulate unconfirmed state with test equipment; report fault and do not blindly retry |
| CTL-06 | Mixed devices | Run concurrent configured brands; one fault must not cause an unrelated output to receive a wrong command |
| HA-01 | Home Assistant | Verify exact entity, dedicated credential permissions, unknown/unavailable state and actual physical feedback |
| SH-01 | Shelly | Verify model, generation, firmware, switch mode, digest auth, identity and maintained input behavior |
| MQ-01 | MQTT | Exact topics and broker ACL; old retained state ignored, no retained commands, live feedback and expiry |
| MB-01 | Modbus | Vendor-confirmed coil/discrete input addresses and unit ID; isolation, feedback mismatch and timeout |
| RE-01 | REST | Approved identity and distinct state/override/command endpoints; TLS, bounded replies, no redirect |
| BA-01 | BACnet | Approved non-commandable Binary Value, independent Binary Inputs and actual BMS loss-of-supervision behavior |
| HV-01 | HVAC | Engineer confirms demand only, independent compressor protection/ventilation, dwell and pre/post cooling |
| AC-01 | Entry | Door-bound entry key; observe then admit with synthetic credentials; offline, timeout and lost answer never open; door-position feedback and staff check-out of an unused admission; egress, fire release and power loss work with gateway and MySenam down; no direct lock power |
| EN-01 | Energy | Compare import counter and units to reference meter; verify topology, counter reset, stale and missing readings |
| EN-02 | Costs | Compare known tariffs and manual calculations; missing data remains incomplete, no overlapping meters or billing |
| DS-01 | Signage | Actual display legibility, privacy, local language review, kiosk disconnect and expiry; no promise of availability |
| UP-01 | Updates | Authentic test bundle, wrong key/tamper/replay/expiry rejection; no service config changes |
| UP-02 | Recovery | Lab-only interrupted install, storage full, service restart and explicit rollback; high-water preserved |
| OPS-01 | Operations | Venue-approved maintenance window, independent fallback, written escalation and rollback owner |

## Evidence record template

- Venue / lab identifier (non-sensitive):
- Build commit and release digest:
- Gateway OS, Node and hardware:
- Device model, firmware, approved circuit mapping:
- Test ID / result / observed behavior / evidence location:
- Qualified installer sign-off:
- Venue operator sign-off:
- Open defects, mitigations and retest date:
- Approved outputs and mode (dry-run / apply, auto-off individually approved):

The default release gate is dry-run. Approval is per site, per physical output and per firmware/config
combination, not per brand. Recommission after device firmware, network, physical mapping, safety
policy or relevant software changes. A single lab mock cannot certify every compatible device.
Physical hardware and power-loss tests are currently outstanding. No unattended fleet update or
automatic rollout is authorized by this document.
