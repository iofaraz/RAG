import { Fraunces, Inter_Tight } from "next/font/google";
import "./globals.css";

const display = Fraunces({
  subsets: ["latin"],
  variable: "--font-display",
  style: ["normal", "italic"],
  axes: ["opsz", "SOFT"],
});
const sans = Inter_Tight({ subsets: ["latin"], variable: "--font-sans-src" });

export const metadata = {
  title: "NutriX: every number has a source",
  description:
    "Ask about food. NutriX answers from 13,694 USDA records and rejects any number it can't trace.",
  icons: { icon: "/favicon.svg" },
};

export const viewport = { themeColor: "#1a0805" };

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable}`}>
      <body>
        {children}
        <div className="nx-grain" aria-hidden="true" />
      </body>
    </html>
  );
}
