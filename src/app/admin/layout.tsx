/**
 * The staff dashboard, every page of it: its sport pictures drawn plain, in the
 * text's colour, as befits a screen read all day (ADR 0084; src/app/globals.css),
 * and its controls 44 px on a touch screen (`data-staff-surface`, B97).
 */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="glyph-plain" data-staff-surface>
      {children}
    </div>
  );
}
