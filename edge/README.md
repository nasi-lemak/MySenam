# MySenam Edge

A separately deployable venue-side Node 22 lighting controller. It uses the cloud's
venue-owned read-only occupancy key and outbound HTTPS only. No Next.js, DB credentials,
inbound cloud port, Home Assistant requirement or remote command channel. See
[the external API](../docs/integrations/external-api.md#venue-side-multi-brand-lighting-bridge)
and [ADR 0090](../docs/architecture/decisions/0090-a-venues-door-asks-mysenam-who-may-enter.md).

For doors, see the [local entry client](#local-entry-client): not a lighting adapter or
a door controller, with its own entry key and OS identity.

## Commissioning

Install Node 22, curl (for Shelly), and Mosquitto 2.x clients (for MQTT) from trusted OS
packages. No npm dependencies. Set up a dedicated Linux account `mysenam-edge`,
copy only this directory to `/opt/mysenam-edge`, and install the provided unit after
reviewing it. Put the config in `/etc/mysenam-edge/config.json`, and secrets in
`/etc/mysenam-edge/secrets.env` (root-owned, mode 0600; systemd reads it). Protect
the config and installation against writes by the service user. It needs only read
access to configuration and the local device network, and write access to its own
state directory (`/var/lib/mysenam-edge`, made by the unit's `StateDirectory=`; or
`stateDir` in the configuration), where it remembers sessions in progress across a
restart ([offline behaviour](#loss-of-supervision-and-offline-behaviour)). Apply mode
with any automatic off refuses to start without it. Do not put keys in Git.

### Guided local setup

In the manager dashboard, make a gateway for this controller under *Venues &
staff → API and webhooks → Gateways*, with *Read occupancy* for the courts its
circuits serve (every linked whole/part court included) and, for monitoring,
*Report health* ([gateway credentials](#mysenam-keys)). Store its occupancy key
(`ms_o_`) as `MYSENAM_IOT_KEY` and its health key (`ms_h_`) as
`MYSENAM_HEALTH_KEY` in the local protected environment. A venue-wide occupancy
key made before gateways had keys of their own still works in `MYSENAM_IOT_KEY`
(register it for monitoring only if desired). Obtain the venue ID from the
manager and verify the trusted HTTPS origin before any credential is sent.
Use the local interactive setup (under the intended service environment, with
adapter secrets already supplied as protected environment variables):

```sh
node src/setup.mjs init /path/to/new-private-config.json
node src/setup.mjs check /path/to/new-private-config.json
```

The wizard lists courts returned by the authenticated venue API, identifies
walk-in facilities and linked floors, and collects explicit known adapter
endpoints, channels, override inputs and court mappings. It does not scan the
network, request a secret value, write hardware, start a service or send a
heartbeat. It uses the same validation as the gateway and creates a new
0600 file exclusively; it never overwrites existing config or follows a
destination symlink. Automatic off starts disabled, monitoring is opt-in.
Use a trusted private parent directory; the file owner must be the intended
installer, and the service must have read access. Review before installing it
as the root-owned service config. The CLI is in English.

`check` verifies the venue identity, booking/occupancy snapshot and read-only
output and override states for each configured circuit, including overridden
ones. Missing linked mappings are shown (and automatic off with an incomplete
mapping is not ready). It returns nonzero for failed checks. The output is
a local diagnostic, not physical certification; there is no automatic
actuation or activation. Manually verify both positions of each independent
override by repeating the check on site, restore the original setting, and
observe a full dry-run booking cycle before any approved apply-mode change.
The check does not prove MQTT command ACL/write delivery or actual illumination.

### Manual configuration (alternative)

Copy `config.example.json` and remove unused adapters/outputs; it deliberately
illustrates six different drivers, not a default installation. Set the actual
venue ID and court IDs, `credentials` and the keys below, and the specified
adapter-specific environment variables. A v2 secret reference must start
`MYSENAM_EDGE_`. Do not use read/write or entry keys.

#### MySenam keys

One key per job ([ADR 0106](../docs/architecture/decisions/0106-gateway-scoped-credentials.md),
[the server's contract](../docs/integrations/external-api.md#gateway-credentials)); the
lighting service never sends one key for another's job:

| Job | Environment variable | `credentials: "gateway"` (the default the wizard writes) | `credentials: "venue-wide"` (the default when absent) |
|---|---|---|---|
| Occupancy reads (`/venue`, `/bookings`, `/occupancy`) | `MYSENAM_IOT_KEY` (`ms_o_`), always | The gateway's occupancy key: it reads only the courts ticked for it, so a configured court it was not given stops the cycle (`unsupported-or-missing-court`) | The venue's venue-wide occupancy key, as before |
| Heartbeat (`reportHealth: true` only) | `MYSENAM_HEALTH_KEY` (`ms_h_`) | Required: MySenam refuses a gateway's occupancy key for health, so starting without it fails (`health-key-required`) | Used when set; otherwise the occupancy key, which must be registered for monitoring |
| Entry | `MYSENAM_ENTRY_KEY` (`ms_e_`), the [door client's](#local-entry-client) own process | The gateway's entry key, bound to its door | An entry key for that door or any door |

A health key set without `reportHealth: true` is refused (`health-key-without-report`),
so monitoring cannot look switched on when it is not; a key in the wrong variable is
refused by its prefix before anything is asked. A rotated key is picked up when the
service is restarted with the new value (the old one works for 24 hours). Edge cannot
tell a gateway's occupancy key from a venue-wide one (both are `ms_o_`): `credentials`
says which it was given. Map only ordinary court
lighting circuits, including every linked whole/part court. Never map emergency
lighting, doors, gates, alarms or equipment requiring a safety controller.

Run a one-shot dry-run under the service account with its protected environment:

```sh
node src/main.mjs /etc/mysenam-edge/config.json --once
```

Run continuously in dry-run for a full booking cycle and verify every manual
override, booking boundary and loss-of-network case on site. The provided
`deploy/mysenam-edge.service` starts in dry-run. Install it in the systemd unit
directory and enable it only once its dependencies, account and secrets exist.
After commissioning, use a reviewed systemd drop-in to replace ExecStart with
the same command plus `--apply`. Automatic off remains disabled unless explicitly
enabled per output and approved on site. Use independent physical override and
safety lighting. Manual override checks are not an atomic electrical interlock.

For a container, build with `docker build -t mysenam-edge:0.9.0 edge` from the
repository root. Mount only the private configuration and broker credential files
read-only, a writable volume owned by the image's `node` user at
`/var/lib/mysenam-edge` (the state directory), pass environment secrets securely, and use an appropriate local
network configuration (loopback broker/HA requires host networking on Linux or a
suitable locally configured alternative; host networking reduces isolation).
The image defaults to dry-run, runs as an unprivileged user and does not publish
ports. The Dockerfile currently installs OS dependencies during build; pin the
approved image digest and OS package versions for a production release.

## Adapters

Each adapter translates the same read/set contract. Multiple adapters can be
configured in one venue; output IDs are distinct, duplicates of the same configured
physical endpoint are refused. The installer must prevent cross-protocol aliases
to the same physical circuit and multiple processes controlling it.

**Read-back.** After a command the scheduler reads the circuit back. A device that
reports its new state a moment late is read again after the adapter's settling
delays, `readBackDelaysMs` on the adapter: at most three waits of 100 ms to 5 s,
8 s in all. Home Assistant and MQTT default to 1 s and then 2 s more; Shelly,
Modbus TCP, local REST and BACnet/IP default to none, since they answer from the
relay or its independent feedback at once (set delays for a contactor whose
auxiliary contact, or a BMS whose accepted-demand feedback, lags). Before each
later read the cycle's 20-second bound and the manual override are checked again:
an override switched on meanwhile ends it as `override`, and nothing more is sent.
A command is never repeated because its read-back is late; a circuit still not
confirmed after the last wait is a `fault` until a later poll reads it right. The
log line for each command says what is known: `submitted` (sent, no protocol
answer) or `acknowledged` (Home Assistant's service reply, the broker's QoS 1
acknowledgement, Shelly's `was_on`, the Modbus echo, a REST 2xx or a BACnet
SimpleACK, none of which is proof the circuit moved), then confirmed *by the
device's reported state* (Home Assistant, MQTT, Shelly, REST) or *by independent
feedback* (the Modbus feedback input, the BACnet feedback point), or *not
confirmed* or *state unknown*. The health report to MySenam keeps its four states.

| Adapter | Interface | Setup |
| --- | --- | --- |
| Shelly | Gen2+ Switch.GetStatus, Switch.Set, Input.GetStatus, device identity | Static RFC1918 IP; expected device ID; enabled Digest authentication; physical maintained switch input for override |
| MQTT | MQTT 5 exact state/command topics, plain ON/OFF or JSON state | Local Mosquitto broker, ACL credentials, fresh periodic non-retained state and override feeds |
| Modbus TCP | Single coil read/write, independent feedback and override discrete inputs | Static RFC1918 address, explicit unit ID, isolated network, vendor address map |
| Local HTTP/REST | Fixed JSON state, override, identity GETs and explicit PUT/POST command | Private IPv4, isolated network, trusted TLS for bearer authentication |
| BACnet/IP | Direct unicast binary demand value, feedback and override inputs | BMS engineer-approved non-commandable demand point, isolated private IPv4 |
| Home Assistant | REST state and light/switch services | Optional local HTTPS or loopback HTTP, dedicated token and input_boolean override |

Shelly uses curl's Digest implementation, with password via stdin rather than
argv. It checks device identity, generation and enabled authentication. HTTP
Digest authenticates but does not encrypt device commands; isolate the IoT VLAN
and use trusted HTTPS when supported. Configure the input as a maintained,
independent override switch; confirm its actual on/off semantics in commissioning.
Only switch-mode outputs and boolean input state are supported. Gen1, cover/roller
mode, unsupported profiles and unknown state are not supported.

### Hardware compatibility

This is the one list of what Edge can drive and how. It is not a certification
or a promise that a given model works: **no physical device of any brand has been
tested with Edge, and none has been commissioned at a venue**. Approval is per
site, output and firmware ([verification gate](VERIFICATION.md)). Columns:

- **Software in Edge**: a native adapter in this package; *through a gateway*
  (Home Assistant or a BMS exposing an ordinary `light.*`/`switch.*` entity or a
  demand point, Edge testing only its own side); *needs development* (a new
  adapter); *unsupported* (refused by design, or impossible without a vendor cloud).
- **Protocol-level verification**: encoding checked against the published
  specification's frames (wire vectors). No conformance test has been run.
- **Simulated tests**: automated tests against stand-ins for the device, its
  replies or its client tools.
- **Real hardware verified** and **physically commissioned**: none, for every row.

| Equipment | Software in Edge | Protocol-level verification | Simulated tests | Real hardware / commissioned |
| --- | --- | --- | --- | --- |
| Shelly Gen2, Gen3, Gen4 relays (switch mode) | Native RPC: Digest auth, device ID, generation and auth checked before every read and write, a maintained input as override; energy from `aenergy.total` on metered switch channels | None (JSON shapes from Shelly's documentation) | Mocked curl replies | None / none |
| Shelly Gen1, cover/roller mode, Shelly EM/3EM meters | Through a gateway (Home Assistant's Shelly integration); native: needs development | — | — | None / none |
| TP-Link Kasa / Tapo | Through a gateway (Home Assistant's local TP-Link integration); native: needs development | — | — | None / none |
| Tuya / Smart Life | Through a gateway (Home Assistant's Tuya integration, which depends on the Tuya cloud); native local protocol: needs development; cloud-only control: unsupported | — | — | None / none |
| SONOFF (eWeLink) | Through a gateway (a Home Assistant integration); reflashed with Tasmota or ESPHome: MQTT with a translator; eWeLink cloud: unsupported; the DIY LAN API does not fit the REST contract | — | — | None / none |
| ESPHome | Through a gateway (Home Assistant's ESPHome integration, recommended); its MQTT component with a once-a-second live state feed | — | — | None / none |
| Zigbee (any brand) | Through a gateway (Home Assistant ZHA, or Zigbee2MQTT exposed to Home Assistant); Zigbee2MQTT straight to Edge's MQTT adapter only with a translator publishing live state every second | — | — | None / none |
| Matter | Through a gateway (Home Assistant's Matter integration); native: needs development | — | — | None / none |
| MQTT (Mosquitto 2.x broker on the gateway) | Native MQTT 5 through Mosquitto clients: exact topics, ACL credentials, a live non-retained state and override feed at least once a second, read-back settling | None | Mocked Mosquitto clients, including state published late | None / none |
| Modbus TCP relay I/O | Native: function codes 01, 02, 05 only; a coil, an independent feedback input and an override input; isolated network | MBAP framing and function codes against the specification's frames | A TCP stand-in | None / none |
| Modbus RTU behind a TCP gateway | Native adapter through a protocol-converting TCP-to-RTU gateway with the serial unit ID; raw RTU over TCP and direct RS-485: needs development | As Modbus TCP | — | None / none |
| BACnet/IP | Native: a BMS-owned non-commandable Binary Value as lighting or cooling demand, Binary Inputs for feedback and override; no discovery, routing or priority writes | ReadProperty/WriteProperty frames against the specification's encoding | A loopback UDP stand-in | None / none |
| BACnet MS/TP, BACnet/SC | Needs development | — | — | None / none |
| KNX | Through a gateway (Home Assistant's KNX integration, KNXnet/IP); native: needs development | — | — | None / none |
| Commercial BMS (other than the BACnet/IP demand contract) | Through a gateway: the BMS exposes a demand point (BACnet/IP above) or an engineer-approved Home Assistant entity; direct plant control: unsupported | — | — | None / none |
| Vendor local HTTP/REST lighting APIs | Native constrained REST adapter (fixed paths, JSON state, one-field PUT/POST command); whether a vendor API fits is decided at commissioning | None | Mocked fetch | None / none |
| Home Assistant (optional) | Native REST client: a dedicated token, `light.*`/`switch.*` entities, an `input_boolean` override, read-back settling | None | Mocked Home Assistant replies | None / none |
| Philips Hue and other bridges | Through a gateway (Home Assistant's integration for the bridge) | — | — | None / none |
| Energy meters | Home Assistant cumulative Wh/kWh/MWh sensors with source timestamps and Shelly metered switch channels (pilot collector, read only); Modbus or BACnet meters: needs development | None | Mocked replies | None / none |
| Emergency lighting, fire, alarms, safety PLCs, compressors, setpoints | Unsupported: never mapped; independent local controls stay in charge | — | — | — |
| Door locks, turnstiles, access-control panels | Unsupported as outputs: never driven by a lighting adapter; the [local entry client](#local-entry-client) only asks MySenam whether to admit and operates no lock ([what a real door needs](#before-a-real-lock-turnstile-or-access-control-system)) | — | Mocked HTTP (the entry client) | None / none |

Home Assistant is optional: every native adapter works without it, and it is one
gateway among others for equipment Edge does not drive natively.

### BACnet/IP lighting demand

This narrow direct unicast BACnet/IP adapter uses UDP (default 47808) and
confirmed ReadProperty/WriteProperty. It is intended for a BMS engineer
to expose a dedicated, writable **non-commandable Binary Value** as an
ordinary lighting demand input. The BMS itself owns the physical contactor,
interlocks, timeouts, local control, and fail-safe policy. Do not map
Binary Outputs, emergency systems, or shared operational points. HVAC is
supported only through the separate approved demand configuration below.
Use separate Binary Input points for actual feedback and maintained manual
override (active means override). Device Object_Identifier and zero
Status_Flags are checked. Priority_Array and Relinquish_Default must each
return the exact unknown-property error before writes; a commandable point
is refused, not seized at a priority. Only Present_Value of the approved
Binary Value can be written, using active/inactive enumerations, and the
scheduler checks demand versus independent feedback. A BACnet SimpleACK is not proof of physical switching. A non-commandable
value may persist after gateway loss: the local BMS must provide its own
approved loss-of-supervision/occupancy policy, independent of MySenam.
There is no automatic relinquish, heartbeat to the BMS or safety guarantee.

Use a dedicated isolated IoT network and allowlisted private IPv4 peer;
classic BACnet/IP is not authenticated or encrypted. The expected device
instance is a consistency check, not cryptographic identity. Only direct
unicast, unsegmented replies with normal network priority are accepted.
Each request uses a short-lived UDP socket with an ephemeral source port;
verify that the target supports replies to that port. No broadcast discovery,
BBMD, routing, foreign-device registration, MS/TP, BACnet/SC, priority
writes, subscription, or general object access. No within-request retry.
The installer must verify status and point semantics using the manufacturer's
PICS and BMS documentation; many devices will not expose this contract.
Start with read-only commissioning and keep auto-off disabled until reviewed.
References: [BACnet International](https://bacnetinternational.org/),
[Binary Value properties](https://www.bacnetstack.com/documentation/objects/binary-value/).
Tested against wire vectors and a loopback UDP stand-in only (see
[tests and limitations](#tests-and-limitations)); no BACnet conformance
testing or physical hardware.

### Local HTTP/REST lighting APIs

For a vendor-approved local lighting API, configure `kind: "http-rest"` and
the exact private IPv4 origin, expected device ID (a string) and identity
GET path/JSON field. Use an isolated lighting network; the acknowledgement
does not verify isolation. Bearer credentials are referenced through a
protected environment variable and require HTTPS with a trusted certificate
valid for the configured IP. HTTP is unauthenticated only; use it only on
an approved isolated segment. No certificate verification bypass, external
hostnames, query parameters, URL templates, arbitrary headers, redirects,
vendor cloud, device discovery, GET commands or general request execution.

Each output has a read-only actual-state mapping, explicit JSON PUT/POST
command with one top-level field and an independent manual override mapping.
Each mapping defines distinct same-type on/off values (boolean, 0/1, or a
short literal string). Reads support nested object fields, not arrays or
executable expressions. Use the vendor's documented physical state, not an
echo of the desired command. The driver rechecks device identity and manual
override before each write and the scheduler reads actual state afterward.
Unknown values, wrong identity, timeout, malformed/oversized JSON (16 KiB
maximum) or HTTP failure result in a fault. A 2xx reply is not proof of
actuation. No retry within a request. Paths used for commands cannot also
be used as read paths; state fields cannot alias another output or override.
A shared override selector must have identical on/off semantics across circuits.
Do not configure devices whose APIs require a common read/write path,
challenge-response login, custom authentication, arrays or complex payloads;
use a dedicated adapter or a reviewed local translator instead. The
installer must prevent aliases across protocols and configure a restricted
device account and independent physical safety/override controls. Start
with the local setup and read-only check, then full dry-run observation.
No vendor-specific hardware or physical certification is implied.

### Modbus TCP (including a TCP-to-RTU gateway)

The native Node TCP driver supports only function codes 01 (read coil), 02
(read discrete input), and 05 (write one coil). An output requires a separate
feedback discrete input and an independent maintained override discrete input.
True override blocks automation; output coil and feedback must agree, including
after a write. The feedback must represent the physical contactor's auxiliary
contact, not an echo of the command bit. Confirm active-high semantics and the
manufacturer's zero-based wire addresses during installation; a manual's
one-based reference labels are not necessarily wire addresses. A valid reply
does not authenticate a device or prove the court is illuminated.

Use only approved private IPv4 endpoints on a dedicated isolated lighting
VLAN with restrictive firewall ACLs. Standard Modbus TCP has no encryption
or authentication. Do not expose its TCP port (normally 502) to the internet
or a shared customer network. The explicit `isolatedNetwork: true` setting
acknowledges, but cannot verify, that requirement. Use one controller and
a vendor-approved coil map; do not map arbitrary PLC functions or safety
equipment. Unit IDs 1–247 and 255 are supported; no broadcast. An RTU device
behind a properly configured protocol-converting Modbus TCP gateway can use its
serial unit ID; raw RTU-over-TCP and direct USB/RS-485 serial are unsupported.
Unit ID 255 is for compatible direct TCP devices, not an RTU broadcast.
The driver checks MBAP transaction, unit, protocol, lengths and reply function,
uses bounded timeouts, refuses extra bytes received with the reply, sends no automatic
retries within a request and does not queue offline commands. On mismatch or
timeout, the scheduler reports a fault; local inspection is required.
Device settling may need a later read cycle; no automatic rapid retry or
toggle. Start in dry-run, test each circuit and both override positions with
the qualified installer, and do not enable auto-off without approval.
No generic register writes, scanning, motor/HVAC control, energy metering,
doors, safety PLC logic, authenticated Modbus Security or conformance
certification. See [Modbus protocol specifications](https://www.modbus.org/modbus-specifications).

For MQTT, run a broker on the gateway's loopback address, optionally using a
separate LAN/TLS listener for hardware. The bridge itself does not expose any
listener. Give it a dedicated ACL with read permission only for mapped state and
override topics and write only for mapped command topics. Each file
`/etc/mysenam-edge/mqtt/mosquitto_pub` and `mosquitto_sub` must contain only
two options (separate lines, no whitespace in credentials):

```text
-u edge-venue
-P replace-with-private-password
```

Protect these files (0600 or 0640, not writable by group or readable by others).
No wildcard topics, retained commands, persistent sessions or other config
options. Reads ignore retained messages and require a current non-retained
publication within two seconds. Configure device or a local translator to
publish actual state and override at least once a second on their dedicated
topics (not optimistic desired state or stale cache). An absent or malformed
publication prevents commands. MQTT QoS 1 is a broker acknowledgement, not a
hardware acknowledgement; commands expire after three seconds and a separate
readback is required. QoS 1 can duplicate delivery, so receivers must implement
explicit idempotent state-setting, not toggle, and reject stale commands. Do not
use persistent offline command queues on devices. This is a generic MQTT
adapter, not a tested native integration for every Tasmota, SONOFF, Zigbee2MQTT
or PLC model. A translator may be needed for live state and payload semantics.

Home Assistant is optional; legacy config without a version still works through
`node scripts/iot-bridge.mjs` from the repository root. Do not expose it publicly
or share its token with the cloud. See the [existing HA instructions](../docs/integrations/external-api.md#venue-side-multi-brand-lighting-bridge).

## Site requirements: network, credentials, manual control and failure

Edge switches ordinary court lighting and asks a BMS for cooling. It is never part
of life safety, egress or fire: emergency lighting, exit routes, fire alarms and
their releases, smoke control and door egress must work with the gateway, the
network and MySenam all down, by the venue's own certified equipment.

- **Network.** Put the gateway and every device it talks to on a dedicated IoT
  VLAN with firewall rules allowing only the gateway's own connections: out to
  MySenam over HTTPS, and to each configured device address and port. No inbound
  internet port, no customer or office Wi-Fi on the segment. Modbus TCP and
  BACnet/IP are unauthenticated, Shelly's Digest does not encrypt and plain HTTP
  REST is unauthenticated: their `isolatedNetwork` acknowledgements cannot verify
  any of this.
- **Local credentials.** Each device credential (Shelly password, REST token,
  Home Assistant token, MQTT ACL account) is its own, least-privileged where the
  device allows, kept in the protected service environment or the MQTT client
  files, never in the configuration, Git or the cloud. MySenam's occupancy key
  reads schedules only, a gateway's health key only reports, and neither sends
  commands ([MySenam keys](#mysenam-keys)).
- **Manual control.** Every circuit keeps a physical switch or contactor override
  that works without the gateway; the maintained override Edge reads only pauses
  automation and is not an electrical interlock. Staff know where the switches are.
- **Gateway failure.** If the gateway stops, every output stays as it was: relays
  hold, a BACnet demand persists until the BMS's own loss-of-supervision policy
  acts, and nothing comes on for the next session (unless the optional
  [offline schedule](#loss-of-supervision-and-offline-behaviour) is commissioned and
  the gateway itself is running). A written procedure says who switches lights on
  and off by hand, and who restores the gateway.
- **Independent equipment protection.** Contactors, breakers and thermal
  protection are sized and installed by a qualified electrician; compressor
  minimum run and off times, freeze and high-pressure protection, ventilation and
  thermostat control stay with the BMS and the equipment. Edge's dwell periods are
  demand timing, not protection.

## Loss of supervision and offline behaviour

The decision is [ADR 0107](../docs/architecture/decisions/0107-edge-offline-holds-and-an-on-only-schedule.md).

**The default holds.** Without a fresh snapshot from MySenam (an outage, a
timeout, a malformed or wrong-venue reply, a clock more than two minutes from
MySenam's, a refused key) the scheduler sends nothing: lights on stay on, lights
off stay off until staff use the local control, a BACnet demand stays as it is.
Nothing is ever switched on from a cache unless the schedule below is commissioned.

**Sessions in progress survive a restart.** A session seen in progress keeps its
output from automatic off until the end it had when seen (plus the tail), even if
it is then cancelled, marked a no-show or moved. The end is kept in `holds.json` in
the state directory (written as a new file, synced and renamed over the old, with
a version and SHA-256 checksum), so a restart of the process, a reboot or a lost
connection does not cut the lights of people still playing. A file older than a
day is ignored as stale. The file is read at the first snapshot whose clock agrees
with MySenam's, never by a clock still wrong after a reboot. A file that is unreadable, fails its checksum, is dated
ahead of the clock or holds an implausible end is not trusted: automatic off is
suspended on every output for four hours (logged, the file kept aside as
`holds.untrusted.json`), then the ordinary rule resumes. A hold never switches
anything on.

**Optional on-only offline schedule.** Off by default. A venue that wants lights to
come on for bookings while the internet is down commissions it per output:

```json
"offlineSchedule": { "enabled": true, "ordinaryLightingOnly": true, "maxAgeMinutes": 240, "outputs": ["court1", "court2"] }
```

- **What it is.** The last successful snapshot's sessions on those outputs (with
  the lead time), cached in `offline-schedule.json`: bound to the venue, the
  approved outputs and their courts, the moment it was read, and this boot;
  sealed with an HMAC keyed from the occupancy key in `MYSENAM_IOT_KEY` (the
  gateway's own or the venue-wide one; the health key plays no part, and a new
  occupancy key leaves the old file unusable until the next snapshot); replaced only by a
  newer snapshot; deleted at once when MySenam refuses the key.
- **When it is used.** Only while MySenam is unreachable (a network failure,
  timeout or server error), within `maxAgeMinutes` of the snapshot (15 to 720,
  240 by default), in the same boot, with the clock having moved as boot time did
  since (within a minute). After a reboot it waits until MySenam answers again.
- **What it does.** An approved output whose cached session is under way is
  switched on through the ordinary path (override read twice, one command, read
  back). It never switches anything off, however long the outage. An HVAC zone
  is refused in its list, and outputs are ordinary lighting only (never doors,
  emergency lighting or other equipment).
  Local manual overrides and feedback keep authority. The health report says
  `unavailable` meanwhile; the local log names each command and its cache time.
- **A schedule is a snapshot.** A booking cancelled or moved after the snapshot
  can still light its court while offline; one made or moved after it does not
  light. When MySenam answers again its snapshot rules: a light left on with
  nothing booked goes off after two empty observations where automatic off is
  enabled, otherwise it stays on for staff.
- **Long outages.** Past its maximum age the cache is not used: every output holds.
- **Commissioning.** Before enabling it, check each approved circuit is ordinary
  court lighting, run the [offline rows](VERIFICATION.md#lab-and-venue-commissioning-matrix)
  (CTL-07, CTL-08) on site with the WAN unplugged, confirm NTP is running, and
  record who switches lights off by hand during an outage.

## Booking-driven HVAC demand

Optional HVAC zones use the narrow BACnet/IP non-commandable Binary Value
contract above, never Shelly/relay compressor power, setpoints, fan speed,
ventilation shutdown or safety control. The BMS engineer must expose a
dedicated cooling demand point, independent accepted-demand feedback and
maintained manual override. Feedback represents acceptance of demand, not
actual compressor operation. The BMS owns thermostat, minimum equipment
cycle times, ventilation, freeze/fire protection, local control and its
loss-of-supervision policy (a demand can persist on gateway failure).

Add an `hvac` object with `bmsApproved: true` to an output on a BACnet adapter.
Map all courts in the physical cooling zone, including linked floors. One
zone can serve multiple courts; demand is the union of firm bookings,
classes and competitions. Walk-in resources are refused because bookings
alone cannot establish their occupancy. Pre-cooling defaults to 30 minutes
(0–120), post-cooling 10 (0–60), minimum observed accepted-demand on 10
and off 5 (each 5–120). These are demand dwell periods, not equipment
protection guarantees. Startup, faults, override or a long observation gap
reset dwell; an unchanged state must be observed through the minimum
interval before requesting its opposite. Booking times are reevaluated
before the request, and stale or changed snapshots block a send.
Automatic demand withdrawal is opt-in per zone (`autoOff: true`, separate
from any lighting output's automatic off) and still requires two empty
successful polls; demand for a session seen in progress is kept until that
session's end plus post-cooling even if the booking is then cancelled. The BMS must independently decide what cooling
or ventilation is needed. Unavailable cloud/device state sends no commands.

The wizard creates HVAC zones with automatic withdrawal disabled. Run the
normal read-only check and a full dry-run, including equipment protections,
manual control, and loss of network. `--apply` alone still leaves HVAC
in dry-run; `--apply --hvac-apply` requires explicit operator approval.
The health report uses the existing opaque circuit states, not temperatures,
equipment telemetry or per-output mode. If lighting is in apply mode but
HVAC is not, the gateway's overall report still says apply. The local log
shows dry-run/dwell decisions. No real BMS or equipment has been commissioned.

## Local entry client

`src/access.mjs` and `src/access-cli.mjs` are the edge package's one client of
MySenam's [entry endpoints](../docs/integrations/external-api.md#letting-people-in-the-entry-endpoints)
(ADR 0090). They are not a lighting adapter and not a door controller: they operate
no lock, relay or interlock, keep no credentials or decisions, and never retry.

**Key and configuration.** Use the gateway's *Let people in* key, bound to the reader's
door (or a key *For a door or turnstile* bound to it, made before gateways had keys of
their own); the server then answers for that door only, whatever a
request names. Put it in `MYSENAM_ENTRY_KEY` in the access service's own protected
environment, never in a file, argument or Git; an occupancy (lighting) key or any
other key is refused before anything is asked. Copy `access.example.json` to a
private file: the installation's HTTPS origin, the door (the court or resource id),
the mode, and optionally `timeoutMs` (500 to 5000, default 3000). One file and one
key per door. Run it as its own unprivileged service account, apart from the
lighting process and its environment, and keep the program and file out of the
scanner's reach. It has no listener.

**One message per process.** The trusted integrator pipes one JSON message to
`node src/access-cli.mjs /path/to/private-access.json` and closes stdin:
`{"action":"check","credential":"<scanned>"}` or, after somebody has gone out,
`{"action":"report_exit","credential":"<scanned>"}`. It prints one JSON line and exits
non-zero unless it is a grant (or an accepted exit report). Anything but
`"allow": true` is a refusal. The scan is a personal entry code, a booking's
check-in token, or this installation's own `/checkin/<token>` address, parsed
locally and never visited; anything else (another host, a query, a short booking
code) is `invalid_credential` with no call made. Only the configured origin's two
entry endpoints are ever called, with redirects refused and answers bounded.

**Observe** (the example's default) asks with `record: false` and never grants:
`{"allow":false,"wouldAllow":true,"reason":"observe","basis":"membership"}` is a
supervised preview for commissioning, with no name. **Admit** asks with
`record: true`, so MySenam checks and records the entry before it answers, and
returns `{"allow":true,"reason":…,"validUntil":…,"recorded":…}`: a decision for at
most two seconds (never past the entitlement), to be used at once by one person and
never stored or replayed. A refusal keeps MySenam's reason code; `expired`,
`busy` (a scan already being checked) and `unavailable` (no answer, or MySenam
refused the key or the request) never grant. In admit mode a request that may have
reached MySenam without a usable answer (a timeout, a lost or late or malformed
answer) is `outcome_unknown`: the person may be in on the record without having
passed, so the controller refuses and staff check *Here now*
([doors and turnstiles](../docs/features/venue-operations.md#doors-and-turnstiles)).
A second scan while in is MySenam's `already_in` with `recorded: false`.

**Exits are the hardware's.** `report_exit` is telemetry after somebody has gone out,
admit mode only; its failure never delays an exit. Egress, fire and emergency release
must work with the gateway, the network and MySenam all down, by the venue's own
certified hardware. Offline, nothing is granted: there is no allow-list or cache.

### Before a real lock, turnstile or access-control system

These tests (`edge/tests/access.test.mjs` and the app's `tests/entry-devices.test.ts`)
check MySenam's authorisation decisions against mocked HTTP and its own functions.
They are not evidence that any door is safe or secure, and nothing here is production
ready for physical access. Before a pilot venue relies on it:

- **Any real door, turnstile or gate:** a qualified installer's design with fail-secure
  entry and fail-safe egress in the hardware (free exit, fire-alarm release, power-loss
  behaviour) under local codes; the controller consuming one grant per person within
  its validity, with door-position feedback so a grant that did not open is known;
  anti-passback and tailgating handled by the hardware or its policy; a staffed
  fallback; the reader's key bound to its door; time kept in sync; and the
  [verification matrix](VERIFICATION.md) row AC-01 run on site with synthetic
  credentials.
- **Smart locks and per-person PINs** (TTLock, Igloohome): not built, and
  [blocked on vendor access](../docs/roadmap/roadmap.md). They work offline, which
  this client deliberately does not; they need the vendor's API under a test account,
  a decision on who holds the lock's admin credentials, revocation when a membership
  ends, and an owner's decision on offline entitlements.
- **Commercial access-control systems** (OSDP or Wiegand readers, vendor panels and
  their APIs): nothing is built or tried. A panel should keep its own credential
  database and egress logic and ask MySenam through its integrator, with OSDP Secure
  Channel rather than plain Wiegand where the reader allows, and the vendor's
  certification and installer. Each vendor's integration is new development.
- **Staff reconciliation**: staff can check out an entry recorded without passage,
  but a pass's entry spent that way is not given back
  ([known limitations](../docs/roadmap/known-limitations.md#the-public-api-and-webhooks-for-devices)).

## Tests and limitations

From this directory run `npm test` (Node's built-in test runner, no booking
database). From the repository root, `npm test` runs this package's tests too
(`tests/edge-package.test.ts`), so the release check covers them; root `tests/iot-bridge.test.ts` imports the compatibility entry point.
Mocks test contracts, not actual curl/Mosquitto/device behavior. The gateway reports local cycle success/degradation to its supervisor logs. For optional cloud monitoring, give the gateway *Report health* and put its health key in `MYSENAM_HEALTH_KEY` (or, with a venue-wide occupancy key made before, register that key under API and webhooks → IoT gateway health), and set `reportHealth: true` in its private v2 config ([MySenam keys](#mysenam-keys)). The health key sends a small latest-cycle report; no control commands come back. Use opaque circuit IDs, never names of people, local addresses or secrets. Legacy configs do not report. See [the monitoring contract](../docs/integrations/external-api.md#edge-gateway-monitoring). Failed/stale snapshots send no commands, so every output holds its current
state (lights left on stay on); there is no durable command queue, and the cached
schedule is used only if commissioned, to switch lighting on
([offline behaviour](#loss-of-supervision-and-offline-behaviour)). Each cloud reply must carry an HTTP `Date` within two minutes of
the gateway's clock, or the cycle is refused as a clock fault (keep NTP running).
A session seen in progress keeps its outputs from automatic off until the end it
had when seen, so a booking cancelled, marked a no-show or moved during play does
not cut the lights; it is kept in the state directory and survives a restart. After an
unconfirmed command (once the adapter's read-back settling is spent) the output is reported as a fault; no retry happens within
the cycle, and the next cycle rereads its override and state before any new command.
Read-back settling makes a cycle longer: with many slow circuits the 20-second bound is
reached and the remaining circuits wait for the next poll (the rotation moves the start).
In apply mode the service refuses to start as root or with a configuration file
it owns, and in any mode with one writable by group or others. Circuit checks are sequential with a rotating starting
point and bounded snapshot freshness; large or slow installations need tuning
and load testing. Automatic off is conservative, not proof nobody is present.
The control loop does no firmware updates, remote administration, physical door actuation,
direct HVAC equipment control or metering; energy reading, signage and signed updates are
separate pilot processes described below. Hardware, container and systemd commissioning remain outstanding.

Vendor references: [Shelly RPC](https://shelly-api-docs.shelly.cloud/gen2/General/RPCChannels/),
[authentication](https://shelly-api-docs.shelly.cloud/gen2/General/Authentication/),
[Switch](https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/Switch/),
[Input](https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/Input/),
[Mosquitto publish](https://mosquitto.org/man/mosquitto_pub-1.html),
[subscribe](https://mosquitto.org/man/mosquitto_sub-1.html).


## Read-only energy monitoring (pilot)

Run a separate process, never inside the booking-driven control loop:

```sh
node edge/src/energy-cli.mjs /etc/mysenam-edge/energy.json --once
node edge/src/energy-cli.mjs /etc/mysenam-edge/energy.json
```

Copy `edge/energy.example.json` into a restricted local configuration file, set the indicated secret environment variables without putting credentials in arguments, and confirm physical metering topology, import-only semantics, circuit capacity (maxKw) and court IDs with the installer. Use restricted local network access and dedicated read-only HA credentials where supported; a Shelly device password may itself allow writes, so protect it even though the collector only calls identity and status. Do not treat this as a security boundary for the device credential. No cloud credentials or outbound MySenam connection are needed. Run one collector per configured meter set under a dedicated service account; configure bounded journal/log retention and permissions in the deployment.

Native Shelly Gen2–4 **metered switch** channels with documented `aenergy.total` (Wh), plus Home Assistant cumulative energy sensors with explicit Wh/kWh/MWh units and source timestamps are supported. HA can bridge other metering hardware with suitable sensors; native dedicated EM/3EM, Modbus and BACnet meter mappings are not yet supported. HA sensors must update/report regularly; unavailable and stale values remain unknown. Shelly time is the gateway's observation time, not a device measurement timestamp. Check device counter semantics and calibration before use; generation or brand alone does not guarantee compatibility.

Each JSON line is a versioned local observation with meter ID, venue ID, scope, court IDs, observation time, quality and (when valid) cumulative kWh and an interval. Optional instantaneous powerW is not energy. Only quality=measured has a usable interval; zero is valid consumption, null is unknown. Restart, failed reads, stale/non-advancing timestamps, reset, long gaps and implausible jumps do not generate synthetic consumption. Source quality is conservative, not a revenue-grade certification. Some resets between samples cannot be detected. `--once` is a connectivity/reading check, not an interval measurement. The default 60-second delay follows each complete polling cycle, so actual cadence may vary. Meter failure does not stop other meters.

Venue mains, equipment, court and shared meters may overlap electrically. Never sum them without a verified non-overlapping topology, and never assign a shared zone's entire usage to each court. Duplicate exact source mappings are rejected locally; aliases or overlapping circuits still require commissioning. Local NDJSON is the integration output, not yet a cloud telemetry store. No dashboard ingestion, automatic cost allocation, tariff calculation, durable interval recovery across restarts, or hardware verification is included. Do not use this pilot for customer billing.


### Electricity cost per booking (offline pilot)

```sh
node edge/src/energy-cost-cli.mjs /path/to/report.json /path/to/readings.ndjson
```

See `edge/energy-cost.example.json`. The report requires an explicitly approved non-overlapping subset of metering circuits (never mains plus included submeters) and a complete, de-identified snapshot of eligible booking/occupied-court intervals. Export or prepare this snapshot locally, including bookings that straddle report boundaries and all other occupied intervals that should receive allocation (e.g. classes, competitions); omit cancelled, no-show and test bookings. Use stable opaque IDs, no customer details. There is no automated booking export or cloud ingestion in this pilot. Resolve overlapping activities and linked-floor aliases before reporting; overlapping intervals on a court are refused. Snapshot accuracy, actual use and physical topology are operator responsibilities.

Provide explicit non-overlapping timestamped tariff periods with offsets, one currency and actual energy-only rates per kWh. Time-of-use and effective-date changes can be represented by consecutive periods; no assumed national tariff, tax, demand charge, fixed fee, utility bill, or currency conversion. The example rate is invented. Reports cover at most 31 days; for larger exports partition by date and preserve complete crossing observations, or use smaller windows to stay within the CLI input limits.

Measured energy increments are divided proportionally by time at booking, tariff and report boundaries, assuming uniform draw inside each meter interval. For shared circuits, divide each segment equally across concurrently active mapped courts. Dedicated circuits with one active booking assign the segment to it. No active mapped court means idle/unattributed-to-booking energy (including pre/post cooling); unmapped venue/equipment meters are overhead, not distributed. Never interpret idle as proven waste. All allocated booking values are estimates, not individually metered loads. Reported total consumption is only for the commissioned subset, not necessarily the whole venue. The sum of booking allocations, idle and unallocated overhead conserves input energy within the reporting window, subject to floating point precision. Monetary values are unrounded analysis quantities, not payable currency minor units.

The report also shows energy by meter scope (`byScope`: court circuits, shared
lighting or cooling zones, equipment and venue overhead), each booking's share by
the same scopes, and what each figure is (`basis`): meters' energy is measured, a
booking's share is an estimated allocation, idle means no booking was active (not
waste: pre- and post-cooling is idle by design), venue overhead is not distributed,
and no cost is a charge. A meter that measures others too (a main meter and its
sub-meters, a board and a circuit on it) lists them in `includes`; a report holding
a meter and one it includes, directly or through another, is refused, so the same
energy is never counted twice. Overlaps not declared this way are the operator's,
under `nonOverlappingMetersConfirmed`. Not built: the remainder of a main meter
after its sub-meters (it needs the main meter's intervals aligned with each
sub-meter's and a tolerance for meter accuracy), demand charges, fixed fees and a
utility-bill reconciliation.

Missing meter intervals are not synthesized, duplicate intervals are deduplicated, conflicting or overlapping intervals fail closed, and missing tariffs produce unpriced energy. Each booking reports per-meter coverage of its in-window duration. A completeCost is null when coverage is missing, the booking crosses report boundaries, no meter is mapped, or allocated positive energy is unpriced. Aggregate completeCost additionally requires full report-window coverage for all selected meters. Even full coverage does not establish that all venue loads or actual attendance are measured. The cost field always denotes the known priced portion; never use a partial cost as a full amount. Zero consumption with valid measurement is meaningful. No margin, revenue, pricing recommendation, invoice, savings claim or automated customer charge is generated. Local report only; dashboard and physical validation remain pending.


## Digital court signage (local kiosk pilot)

Run Node 22 on the kiosk host (for example a Raspberry Pi or mini PC attached to a TV). Copy `edge/signage.example.json` to a private local configuration file, set a dedicated venue-owned occupancy key in `MYSENAM_IOT_KEY`, approve public schedule display and explicitly verify each physical court has fixed assignment (not provisional lane assignment, walk-in entry, sensitive/private sessions or other inappropriate displays). Verify linked court mappings. Set an operator-approved public heading, court labels and optional announcement; do not include personal details. Choose en, ms, zh or ta; translations need native speaker review.

```sh
node edge/src/signage-cli.mjs /etc/mysenam-edge/signage.json
# open http://127.0.0.1:8787/ in a local modern browser's kiosk mode
```

The separate loopback-only service fetches adjacent business days of occupancy and bookings using the existing privacy-restricted key. Browser responses contain only court labels and generic time intervals, no credentials, booking IDs, names, contact details, arrival/payment status or staff notes. Blocks/outages take priority, holds/test/no-shows are generic reservations, and linked floor claims are reflected. It is a schedule, not live attendance, admission authorization or availability: closed hours, policy, capacity, holds not exposed by occupancy and actual check-in may differ. The display says no scheduled session rather than available; countdown means next observed schedule boundary, not guaranteed release. On fetch failure or expiry the schedule is hidden and staff consultation shown. No stale booking data is persisted. Clock sync on host is required (a host clock more than two minutes from MySenam's hides the schedule as unavailable); kiosk sleep and browser recovery should be tested.

Loopback prevents direct access from other devices: attach TV by HDMI, or run browser on the same host. Android TVs/tablets without a local Node host, remote pairing, LAN access, HTTPS reverse proxy, remote management, dynamic multilingual announcements and booking/check-in QR are not included; do not expose this service on an untrusted network. No verified public QR target was wired in this pilot. The kiosk cannot perform bookings or check-ins. No cloud changes, physical display testing or browser end-to-end verification yet.


## Signed software updates (operator-controlled Linux pilot)

This is an optional managed installation, not a replacement for the existing
systemd deployment or Docker image workflow. Install a reviewed copy of
`edge/update/install.mjs` and `verify.mjs` outside the replaceable release
directories (e.g. `/usr/local/lib/mysenam-edge-update/`), root-owned and not
writable by the service account. The installer never downloads, executes a
bundle, runs npm, modifies configuration, restarts services or writes hardware.
Use a trusted local operator or separately approved administrative workflow.

### Release build and trust

In a trusted offline release environment generate an Ed25519 signing key with
a protected key-management process; never ship the private key to a venue,
commit it, or pass it as command-line contents. Distribute the authentic
public key out of band. Example signing command:

```sh
node edge/update/pack.mjs edge /secure/release-private.pem pilot 42 2026-12-28T00:00:00.000Z release-42.json
```

Use a fresh UTC expiry (maximum 30 days after issuance), correct channel and
strictly increasing release sequence. The JSON bundle signs the exact UTF-8
manifest, including product, channel, sequence, package version, expiration,
and each relative path, byte length and SHA-256 digest. Payloads are canonical
base64. Only source modules, signage assets and package metadata are installed;
no archives, symlinks, arbitrary paths, dependency installation, unit changes,
or shell hooks. The publisher must sign the entire tested edge release, not
hand-selected partial files. Sequence is authoritative for replay protection;
a signer can deliberately issue older code with a new sequence. A valid
signature proves publisher authorization, not code safety.

On a new trusted Linux gateway, create root-owned mode 0755 directories
`/opt/mysenam-edge-managed` and `/opt/mysenam-edge-managed/releases`.
Install root-owned non-writable-by-group/others `release-public.pem` and
`policy.json` in that root. Policy is e.g.
`{"channel":"pilot","minimumSequence":42}`. Set the minimum acceptable
sequence from a trusted provisioning record; do not derive it from a
downloaded bundle. Keep the system clock synchronized. Initialize once:

```sh
sudo node /usr/local/lib/mysenam-edge-update/install.mjs init --new-install
sudo node /usr/local/lib/mysenam-edge-update/install.mjs verify release-42.json
```

Use separate policies for pilot and stable sites. This is an operator-managed
channel mechanism, not a cloud rollout controller. Key rotation, threshold
signatures, revocation and compromise recovery are not automated; a trusted
operator must handle them out of band. Preserve the state and its high-water
mark when recovering the host; restoring an old disk snapshot or deleting
state defeats local replay protection. Never run init to repair state.

### Maintenance and recovery

Arrange a venue-approved maintenance window, verify independent local BMS,
lighting override and access policy, and stop **all** affected edge services
before installing. The flag acknowledges that the operator did this; it does
not inspect or stop processes.

```sh
sudo node /usr/local/lib/mysenam-edge-update/install.mjs install release-42.json --services-stopped
node /usr/local/lib/mysenam-edge-update/install.mjs active-path
node /usr/local/lib/mysenam-edge-update/install.mjs status
```

Review the selected immutable release directory and run read-only commissioning
with the existing protected local service configuration. Configure reviewed
systemd commands to use that specific path; the original unit continues to
use its original path until changed. Do not run release code as root. Restart
only approved services and monitor health in dry-run before restoring approved
apply mode. Service config/secrets and persistent telemetry remain outside the
release. The installer does not assert compatibility of configuration or
hardware, or that the new release is healthy.

After a failed rollout, stop services and explicitly select the previous
installed release with `rollback --services-stopped`, then repeat validation
and service-path selection. Only one rollback pointer is retained; rollback
does not lower the sequence high-water mark or allow replay of the failed
release. State is replaced atomically after staging and syncing the release,
using a same-filesystem rename; the old release is retained. This is not
automatic service rollback or a guarantee against filesystem failure.

Each release directory keeps the exact signed manifest and signature it was
installed from (`release-manifest.json`). `active-path` and `rollback` check the
directory against it first (every file's size and SHA-256, root ownership, no
links or extra files) and refuse a release that has changed on disk. Releases
installed before this check read as `unrecorded` and are checked for their
structure only.

**After an interrupted install.** The update lock records the installer's process
and boot, and stays behind when an install is cut off (power loss, a killed
process), so a retry is refused with `update-locked`. Then:

1. Check that no installer is running, and run
   `sudo node /usr/local/lib/mysenam-edge-update/install.mjs recover --no-installer-running`.
   It refuses while the lock's installer is still alive in this boot; otherwise it
   clears the lock and removes only temporary staging directories (`.stage-*`) and
   state files (`.state-*`), and prints the release directories the state does not
   name. It never deletes a release directory or changes the state.
2. Run the same `install` again. If the release was already recorded, it says so
   and changes nothing. If it was staged but not recorded, its directory is reused
   only if it matches the signed manifest exactly; otherwise the install is refused
   naming that directory, which (not active or previous, see `status`) the
   operator inspects, removes and installs again. A partly written directory is
   never trusted.

If state is missing or corrupt, stop and recover using a trusted sequence record,
not automatic initialization; never delete active/previous directories or reset
sequence state. Plan disk-space management and preserve active and previous
releases.

**Activation is the operator's.** Installing changes the pointer only; no service
is restarted. Health gating is manual: run the read-only check
(`setup.mjs check`) and a dry-run cycle from the new path before restoring apply
mode, and roll back if either fails. No cloud download, fleet orchestration,
automatic health-gated activation, automatic maintenance scheduling, container
updates, unattended upgrades or on-device deployment testing is included in this
pilot.


## Verification and release gate

See [verification and physical commissioning](VERIFICATION.md) for the
per-site acceptance matrix and evidence template. Run `npm run check` from
`edge/` before release. The added resilience and mixed-brand tests exercise
the scheduler and HA/Shelly/MQTT adapter routing with simulated time and
injected transports; the read-back, local-state and interrupted-install tests
do the same for settling, restart persistence, the offline schedule and the
installer's file steps (against temporary directories and killed processes, not
a gateway or a power cut); physical device compatibility is not established.
Automatic off requires consecutive empty observations within a bounded
monotonic observation gap; clock discontinuities invalidate a snapshot.
Do not enable apply mode based on simulated results alone.
