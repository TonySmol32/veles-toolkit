// Только для сборки на Vite: в Next.js `process.env.NEXT_PUBLIC_*` подставляется сам.
const g = globalThis as unknown as { process?: { env: Record<string, string | undefined> } };
if (!g.process) g.process = { env: {} };
export {};
