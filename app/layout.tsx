import "@radix-ui/themes/styles.css";
import "./globals.css";
import { SmoothScroll } from "@/components/smooth-scroll";
import { SitePreferencesProvider, SiteTheme } from "@/lib/site-preferences";

export const metadata = {
  title: "NAU | North American Private University",
  description:
    "Découvrez les formations, les campus et les parcours de l’IIT et de l’ISB au sein de North American Private University, à Sfax.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <body>
        <SitePreferencesProvider>
          <SiteTheme>
            <SmoothScroll>{children}</SmoothScroll>
          </SiteTheme>
        </SitePreferencesProvider>
      </body>
    </html>
  );
}
