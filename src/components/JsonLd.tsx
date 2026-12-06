import { jsonLdText, type JsonLd as Data } from "@/lib/for-venues-seo";

/** schema.org data for search engines, rendered on the server; escaped so nothing in it can close the script. */
export default function JsonLd({ data }: { data: Data }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(data) }} />;
}
