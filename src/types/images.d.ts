/**
 * Images imported by the code (the sales page's screenshots, src/assets): what Next's own `next-env.d.ts` declares,
 * declared here too because that file is generated and not committed, so a fresh checkout typechecks before any build.
 */
declare module "*.webp" {
  const content: { src: string; width: number; height: number; blurDataURL?: string };
  export default content;
}
