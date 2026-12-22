import type { Metadata } from "next";

// Staff-only. Hidden from search engines here, in robots.txt and by an
// X-Robots-Tag header (next.config.ts).
export const metadata: Metadata = {
  title: "Orders",
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-[60vh] bg-secondary/30">{children}</div>;
}
