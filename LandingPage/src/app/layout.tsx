import type { Metadata } from "next";
import { Manrope, JetBrains_Mono, Noto_Sans_JP, Dela_Gothic_One } from "next/font/google";
import "./globals.css";

const SITE_URL = "https://okabe-shota.github.io/SlopShield";
const BASE_PATH = "/SlopShield";

const manrope = Manrope({
  subsets: ["latin"],
  variable: "--font-heading",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

const notoSansJP = Noto_Sans_JP({
  subsets: ["latin"],
  variable: "--font-noto",
  display: "swap",
});

const delaGothicOne = Dela_Gothic_One({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
});

export const metadata: Metadata = {
  title: "SlopShield — Stop wasting time on low-quality PRs",
  description:
    "SlopShield is a GitHub App that auto-scores every Pull Request in 2 seconds. Detects security issues, dependency risks, breaking changes. Low-quality PRs get drafted automatically.",
  keywords: [
    "GitHub App",
    "pull request",
    "code review",
    "PR quality",
    "slop detection",
    "AI code review",
    "security scanning",
    "dependency risk",
    "open source",
    "developer tools",
    "GitHub Marketplace",
    "code quality",
    "PR triage",
    "automated review",
  ],
  authors: [{ name: "SlopShield", url: SITE_URL }],
  creator: "SlopShield",
  metadataBase: new URL(SITE_URL),
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: SITE_URL,
    siteName: "SlopShield",
    title: "SlopShield — Stop wasting time on low-quality PRs",
    description:
      "Auto-score every PR in 2 seconds. Security detection, dependency risks, breaking changes, complexity analysis. Free for open source.",
    images: [
      {
        url: `${SITE_URL}/og-image.png`,
        width: 1200,
        height: 630,
        alt: "SlopShield — Quality gate for GitHub Pull Requests",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "SlopShield — Stop reviewing slop",
    description:
      "Auto-score every PR in 2 seconds. Security, dependency risks, breaking changes. Free GitHub App.",
    images: [`${SITE_URL}/og-image.png`],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "SlopShield",
    applicationCategory: "DeveloperApplication",
    operatingSystem: "Web",
    description:
      "GitHub App that auto-scores Pull Requests for quality, security, and dependency risks.",
    url: SITE_URL,
    offers: [
      {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD",
        name: "Free",
        description: "50 PRs/month, static analysis, security scan, dependency risk detection",
      },
      {
        "@type": "Offer",
        price: "9",
        priceCurrency: "USD",
        name: "Pro",
        description: "Unlimited PRs, LLM context analysis, trust scoring, feedback learning",
      },
    ],
    featureList: [
      "PR quality scoring (0-100)",
      "Security pattern detection",
      "Dependency risk analysis",
      "Breaking change detection",
      "Diff complexity rating",
      "LLM context analysis",
      "Contributor trust scoring",
      "Slack/Discord notifications",
      "Auto-draft gatekeeper",
    ],
  };

  return (
    <html lang="en" className={`${manrope.variable} ${jetbrainsMono.variable} ${notoSansJP.variable} ${delaGothicOne.variable}`}>
      <head>
        <link rel="icon" href={`${BASE_PATH}/favicon.svg`} type="image/svg+xml" />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
      </head>
      <body className={`${manrope.className} antialiased`}>
        {children}
      </body>
    </html>
  );
}
