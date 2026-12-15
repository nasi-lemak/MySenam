import { getDb } from "./db";
import { addDays } from "./time";
import type { CompetitionActivity, CompetitionAttendanceReport, BookingAttendance, RegisterActivity } from "./competition-report-math";

/** Competitions/seasons starting in the selected window, their current
 * retained records over the whole event. Not results dated within the window.
 * Each entry is a singles/pair/team record, not an individual or unique person.
 * Preaggregate child tables via lateral joins to avoid multiplying counts. */
export async function competitionAttendanceReport(venueId: number, from: string, to: string, today: string): Promise<CompetitionAttendanceReport> {
  const db = getDb();
  const competitions = (await db.prepare(`
    WITH events AS (
      SELECT 'tournament' AS kind, t.sport, (t.status = 'cancelled')::int AS cancelled,
        CASE WHEN t.status = 'cancelled' THEN 0 ELSE e.entries END AS entries,
        CASE WHEN t.status = 'cancelled' THEN 0 ELSE e.waiting END AS waiting,
        CASE WHEN t.status = 'cancelled' THEN 0 ELSE e.withdrawn END AS withdrawn,
        CASE WHEN t.status = 'cancelled' THEN 0 ELSE m.fixtures END AS fixtures,
        CASE WHEN t.status = 'cancelled' THEN 0 ELSE m.results END AS results,
        CASE WHEN t.status = 'cancelled' THEN 0 ELSE m.administrative END AS administrative,
        CASE WHEN t.status = 'cancelled' THEN 0 ELSE m.pending END AS pending,
        0 AS disputed
      FROM tournaments t
      CROSS JOIN LATERAL (SELECT COUNT(*) FILTER (WHERE status='entered')::int AS entries,
        COUNT(*) FILTER (WHERE status='waitlisted')::int AS waiting,
        COUNT(*) FILTER (WHERE status='withdrawn')::int AS withdrawn
        FROM tournament_entries WHERE tournament_id=t.id) e
      CROSS JOIN LATERAL (SELECT COUNT(*) FILTER (WHERE status<>'bye')::int AS fixtures,
        COUNT(*) FILTER (WHERE status='done')::int AS results,
        COUNT(*) FILTER (WHERE status IN ('walkover','retired'))::int AS administrative,
        COUNT(*) FILTER (WHERE status='scheduled')::int AS pending
        FROM tournament_matches WHERE tournament_id=t.id) m
      WHERE t.venue_id=? AND t.starts_on BETWEEN ? AND ?
      UNION ALL
      SELECT 'box', l.sport, 0, e.entries, 0, e.withdrawn, m.fixtures, m.results, m.administrative, m.pending, m.disputed
      FROM league_seasons s JOIN leagues l ON l.id=s.league_id
      CROSS JOIN LATERAL (SELECT COUNT(*) FILTER (WHERE withdrawn_at IS NULL)::int AS entries,
        COUNT(*) FILTER (WHERE withdrawn_at IS NOT NULL)::int AS withdrawn
        FROM league_places WHERE season_id=s.id) e
      CROSS JOIN LATERAL (SELECT COUNT(*) FILTER (WHERE status<>'void')::int AS fixtures,
        COUNT(*) FILTER (WHERE status='confirmed')::int AS results,
        COUNT(*) FILTER (WHERE status='walkover')::int AS administrative,
        COUNT(*) FILTER (WHERE status IN ('unplayed','reported'))::int AS pending,
        COUNT(*) FILTER (WHERE status='disputed')::int AS disputed
        FROM league_matches WHERE season_id=s.id) m
      WHERE l.venue_id=? AND s.starts_on BETWEEN ? AND ?
      UNION ALL
      SELECT 'team', l.sport, 0, e.entries, 0, e.withdrawn, m.fixtures, m.results, m.administrative, m.pending, m.disputed
      FROM team_leagues l
      CROSS JOIN LATERAL (SELECT COUNT(*) FILTER (WHERE status='entered')::int AS entries,
        COUNT(*) FILTER (WHERE status='withdrawn')::int AS withdrawn
        FROM team_league_teams WHERE league_id=l.id) e
      CROSS JOIN LATERAL (SELECT COUNT(*) FILTER (WHERE status<>'void')::int AS fixtures,
        COUNT(*) FILTER (WHERE status='confirmed')::int AS results,
        COUNT(*) FILTER (WHERE status='forfeit')::int AS administrative,
        COUNT(*) FILTER (WHERE status IN ('scheduled','reported'))::int AS pending,
        COUNT(*) FILTER (WHERE status='disputed')::int AS disputed
        FROM team_fixtures WHERE league_id=l.id) m
      WHERE l.venue_id=? AND l.starts_on BETWEEN ? AND ?
    )
    SELECT kind,sport,COUNT(*)::int AS events,SUM(cancelled)::int AS cancelled,
      SUM(entries)::int AS entries,SUM(waiting)::int AS waiting,SUM(withdrawn)::int AS withdrawn,
      SUM(fixtures)::int AS fixtures,SUM(results)::int AS results,SUM(administrative)::int AS administrative,
      SUM(pending)::int AS pending,SUM(disputed)::int AS disputed
    FROM events GROUP BY kind,sport ORDER BY kind,sport
  `).all(venueId,from,to,venueId,from,to,venueId,from,to)) as CompetitionActivity[];
  const end = to < today ? to : addDays(today,-1);
  if (end < from) return { competitions, attendanceThrough:null, bookings:[], registers:[] };
  // A check-in is booking-level evidence of at least one arrival, not a headcount.
  // Explicit no-show takes precedence if contradictory retained flags exist.
  const bookingRows = (await db.prepare(`
    SELECT b.sport,COUNT(*)::int AS bookings,
      COUNT(*) FILTER (WHERE b.no_show=0 AND ci.id IS NOT NULL)::int AS checked_in,
      COUNT(*) FILTER (WHERE b.no_show=1)::int AS no_show,
      COUNT(*) FILTER (WHERE b.no_show=0 AND ci.id IS NULL)::int AS unrecorded
    FROM bookings b LEFT JOIN check_ins ci ON ci.booking_id=b.id
    WHERE b.court_id IN (SELECT id FROM courts WHERE venue_id=?)
      AND b.date BETWEEN ? AND ? AND b.status='confirmed' AND NOT b.test
    GROUP BY b.sport ORDER BY b.sport
  `).all(venueId,from,end)) as {sport:string;bookings:number;checked_in:number;no_show:number;unrecorded:number}[];
  const bookings: BookingAttendance[] = bookingRows.map(r=>({sport:r.sport,bookings:r.bookings,checkedIn:r.checked_in,noShow:r.no_show,unrecorded:r.unrecorded}));
  // Join to the current session and its venue/date, not the potentially
  // historical date on a mark after a move. Marks are declarations, not verification.
  const marks = (await db.prepare(`
    WITH sessions AS (
      SELECT 'class' AS kind,cl.id,cl.sport
      FROM classes cl WHERE cl.court_id IN (SELECT id FROM courts WHERE venue_id=?)
        AND cl.date BETWEEN ? AND ? AND cl.status='scheduled'
      UNION ALL
      SELECT 'lesson',b.id,b.sport
      FROM bookings b WHERE b.court_id IN (SELECT id FROM courts WHERE venue_id=?)
        AND b.date BETWEEN ? AND ? AND b.status='confirmed' AND NOT b.test AND b.coach_id IS NOT NULL AND b.class_id IS NULL
    ), per_session AS (
      SELECT s.kind,s.id,s.sport,COUNT(m.id)::int AS marks,
        COUNT(m.id) FILTER (WHERE m.mark='present' AND m.marked_by_kind IN ('staff','coach'))::int AS present,
        COUNT(m.id) FILTER (WHERE m.mark='late' AND m.marked_by_kind IN ('staff','coach'))::int AS late,
        COUNT(m.id) FILTER (WHERE m.mark='absent' AND m.marked_by_kind IN ('staff','coach'))::int AS absent,
        COUNT(m.id) FILTER (WHERE m.mark='excused' AND m.marked_by_kind IN ('staff','coach'))::int AS excused,
        COUNT(m.id) FILTER (WHERE m.mark='excused' AND m.marked_by_kind='customer')::int AS customer_excused
      FROM sessions s LEFT JOIN attendance_marks m ON m.kind=s.kind AND m.session_id=s.id AND m.venue_id=?
        AND NOT EXISTS (SELECT 1 FROM bookings test_booking WHERE test_booking.id=m.booking_id AND test_booking.test)
      GROUP BY s.kind,s.id,s.sport
    )
    SELECT kind,sport,COUNT(*)::int AS sessions,COUNT(*) FILTER (WHERE marks>0)::int AS marked_sessions,
      SUM(present)::int AS present,SUM(late)::int AS late,SUM(absent)::int AS absent,
      SUM(excused)::int AS excused,SUM(customer_excused)::int AS customer_excused
    FROM per_session GROUP BY kind,sport ORDER BY kind,sport
  `).all(venueId,from,end,venueId,from,end,venueId)) as {kind:"class"|"lesson";sport:string;sessions:number;marked_sessions:number;present:number;late:number;absent:number;excused:number;customer_excused:number}[];
  const registers: RegisterActivity[] = marks.map(r=>({kind:r.kind,sport:r.sport,sessions:r.sessions,markedSessions:r.marked_sessions,present:r.present,late:r.late,absent:r.absent,excused:r.excused,customerExcused:r.customer_excused}));
  return { competitions, attendanceThrough:end, bookings, registers };
}
