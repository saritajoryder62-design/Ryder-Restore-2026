import type { Metadata } from "next";
import { Inter, Manrope } from "next/font/google";
import "./globals.css";
import { BookingProvider } from "@/components/BookingProvider";
import { getRoster } from "@/lib/roster";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { SiteAnalytics } from "@/components/SiteAnalytics";
import { PageViewBeacon } from "@/components/PageViewBeacon";
import { DemoBanner } from "@/components/DemoBanner";
import { demoMode } from "@/lib/demo";

const manrope = Manrope({
  variable: "--font-manrope",
  subsets: ["latin"],
  weight: ["200", "300", "400", "500"],
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500"],
});

export const metadata: Metadata = {
  title: "Ryder Restore — Mobile wood-fired sauna, Aotearoa",
  description:
    "One-hour, eight-seat community sauna sessions from a mobile wood-fired trailer touring Ngākuru, Hamurana Reserve and Pukehina Beach.",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const roster = await getRoster();

  return (
    <html lang="en-NZ" className={`${manrope.variable} ${inter.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-bone">
        <BookingProvider
          locations={roster.locations}
          sessions={roster.sessions}
          seatsTaken={roster.seatsTaken}
          configured={roster.configured}
        >
          <a
            href="#main"
            className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[60] focus:rounded-full focus:bg-ink focus:px-5 focus:py-3 focus:text-sm focus:text-bone"
          >
            Skip to content
          </a>
          <Navbar />
          <main id="main" className="flex-1">
            {children}
          </main>
          <Footer locations={roster.locations} />
        </BookingProvider>
        {demoMode() && <DemoBanner />}
        <SiteAnalytics />
        <PageViewBeacon />
      </body>
    </html>
  );
}
