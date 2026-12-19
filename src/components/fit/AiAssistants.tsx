import type { T } from "@/lib/i18n";
import { ScrollRegion } from "@/components/ui/ScrollRegion";

/**
 * Using MySenam from an AI assistant, said briefly near the foot of the venue
 * pages (docs/integrations/mcp.md#connecting): what an assistant can do, and,
 * folded, the MCP server's address, that its public tools need no key, and that
 * a venue's own tools take the venue's API key, kept in an environment
 * variable. Server-rendered; writes nothing. Its anchor (`#ai`) is the one
 * links already use.
 */
export default function AiAssistants({ t, url }: { t: T; url: string }) {
  return (
    <section id="ai" aria-labelledby="ai-h" className="scroll-mt-20 rounded-2xl border border-slate-200 bg-white p-5">
      <h2 id="ai-h" className="text-xl font-bold text-slate-900">
        {t("fv.ai.title")}
      </h2>
      <p className="mt-1 text-slate-700">{t("fv.ai.lead")}</p>
      <details className="mt-3">
        <summary className="inline-flex min-h-9 pointer-coarse:min-h-11 cursor-pointer items-center font-medium text-brand-800">{t("fv.ai.how")}</summary>
        <p className="mt-2 text-slate-700">{t("mcp.body", { url })}</p>
        <p className="mt-2 text-slate-700">{t("mcp.venue")}</p>
        <p className="mt-2 text-sm text-slate-600">{t("mcp.example")}</p>
        {/* A command as typed, the same in every language. */}
        <ScrollRegion label={t("mcp.example")} as="pre" className="mt-1 rounded bg-slate-100 p-2 text-xs">
          <code>{`claude mcp add --transport http mysenam ${url}`}</code>
        </ScrollRegion>
      </details>
    </section>
  );
}
