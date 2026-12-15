# ADR 0107: Edge remembers sessions in progress across restarts, and may switch lighting on offline only from a commissioned schedule

- **Status:** current, decided 2026-12-15 (the owner's decision D7 of the
  [refinement round](../../audits/refinement-2026-12-15.md#owner-decisions)).
  How an installer meets it is
  [loss of supervision and offline behaviour](../../../edge/README.md#loss-of-supervision-and-offline-behaviour)
  and the [commissioning gates](../../../edge/VERIFICATION.md#physical-commissioning-gates).
- **Context:** the Edge scheduler polls MySenam for what is booked and
  switches approved lighting (and asks a BMS for cooling). When it cannot
  read a fresh snapshot it sends nothing, so every output holds as it is:
  lights on stay on, lights off stay off until staff use the local control.
  A session seen in progress kept its circuit from automatic off until its
  end, even if the booking was cancelled during play, but only in memory: a
  restart of the process forgot it, and two empty observations later the
  lights went off on people still playing. Venues asked whether lights could
  come on for a booking while the internet is down.
- **Decision:**
  - **Holding is the default.** Without a fresh, authenticated snapshot whose
    clock agrees with MySenam's, nothing is switched off and nothing is
    switched on from a cache. This stays the behaviour unless a venue
    commissions the schedule below.
  - **Sessions in progress survive a restart.** The scheduler keeps them in
    `holds.json` in its own state directory (`StateDirectory=` of the systemd
    unit, `stateDir` in the configuration, or the container's volume): a
    version, the venue, when it was written, each output's hold end, and a
    SHA-256 checksum, written as a new file, synced and renamed over the old.
    A hold only ever keeps an output from being switched off automatically;
    it never switches anything on. A file older than a day is stale and
    ignored (its sessions are over). A file that cannot be read, fails its
    checksum or version, is dated more than two minutes ahead, or holds an
    end more than a day past its writing is not trusted: the scheduler cannot
    tell whether a session was in progress, so it suspends automatic off on
    every output for four hours, keeps the file aside once for inspection and
    logs it. Apply mode with any automatic off refuses to start without a
    private state directory (owned by the service, not writable by others).
  - **An offline schedule is optional, on-only and commissioned.** It is off
    unless the configuration has `offlineSchedule` with `enabled: true`,
    `ordinaryLightingOnly: true` and the outputs it covers by id; an HVAC
    zone, or anything not a configured output, is refused. Each successful
    snapshot is cached for those outputs: the sessions (with the lead time)
    ending after it and starting before its expiry, bound to the venue and a
    digest of the approved outputs and their courts, with the time it was
    read and the boot identity and boot time at that moment, sealed with an
    HMAC whose key is derived from the gateway's occupancy key, and written
    atomically. It is never replaced by an older snapshot, and a refused key
    (401 or 403) deletes it.
  - **It is used only while MySenam is unreachable and the clock is
    trusted:** a network failure, a timeout or a server error, never a clock
    fault, a malformed or wrong-venue reply or a refused key; within its
    maximum age (`maxAgeMinutes`, 240 by default, 15 to 720); in the same
    boot as it was read, with the wall clock having moved as boot time did
    (within a minute). Then an approved output whose cached session is under
    way is switched on, through the ordinary path: the override read before
    and again just before the command, one command, the state read back. It
    never switches anything off, and never touches HVAC, doors, emergency
    lighting or any other equipment. When MySenam answers again, the
    ordinary rules apply (two empty observations before automatic off).
  - **Read-back waits for a slow device and never repeats a command
    (B179).** Each adapter has bounded settling delays (`readBackDelaysMs`:
    at most three waits of 100 ms to 5 s, 8 s in all; Home Assistant and MQTT
    1 s and 2 s by default, the others none). Between waits the cycle's time
    bound and the manual override are checked again; an override switched on
    meanwhile ends the read-back as an override. The log says what happened:
    the command submitted or acknowledged by its protocol, confirmed by the
    device's reported state or by independent feedback, or not confirmed or
    unknown, which is a visible fault. The report to MySenam keeps its fixed
    shape.
- **Consequences:**
  - A schedule is a snapshot. A booking cancelled or moved after it was read
    can still light its court while offline (a cost, not a hazard), and one
    made or moved later does not light (staff use the local control). Both
    are [B195](../../roadmap/known-limitations.md#booking-and-availability-b).
  - After a reboot the schedule waits for MySenam to be reached again, so a
    power cut that also takes the internet down leaves lights as staff set
    them (B196). A process restart within the same boot keeps using it.
  - A corrupt hold file can leave lights on for up to four hours with
    nothing booked (B197); staff can switch them off locally.
  - The schedule's seal proves the file was written by a process holding the
    gateway's key; it is not a signature from MySenam, and somebody who can
    run code as the service account can forge it. The state directory is the
    service's alone.
  - Loss of supervision is the equipment's: a BACnet demand persists if the
    gateway is lost, and the BMS's own policy must handle it.
- **Not decided here:** a schedule signed by MySenam itself, and a key bound
  to one gateway (workstream A's server key model), would let the cache be
  verified independently of the gateway's key.
