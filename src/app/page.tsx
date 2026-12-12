"use client";

import dynamic from "next/dynamic";

const Editor = dynamic(() => import("@/tool/App"), {
  ssr: false,
  loading: () => (
    <div className="fixed inset-0 flex items-center justify-center bg-stone-950 text-amber-100" style={{ fontFamily: "Georgia, serif" }}>
      Строим мир…
    </div>
  ),
});

export default function HomePage() {
  return <Editor />;
}
