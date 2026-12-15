import { platforms, release, repository, tag, version } from "./release";

interface Page {
  url: string;
  title: string;
  description: string;
  image: string;
  article: boolean;
}

export function structuredData({ url, title, description, image, article }: Page) {
  const home = new URL("/", url).href;
  const siteId = home + "#website";
  const appId = home + "#software";
  const context = "https://schema.org";

  if (article) {
    return {
      "@context": context,
      "@type": "TechArticle",
      url,
      headline: title,
      description,
      image,
      inLanguage: "en",
      isPartOf: { "@id": siteId },
      about: { "@id": appId },
    };
  }

  return {
    "@context": context,
    "@graph": [
      { "@type": "WebSite", "@id": siteId, name: "frost", url: home, inLanguage: "en" },
      {
        "@type": "SoftwareApplication",
        "@id": appId,
        name: "frost",
        url,
        description,
        image,
        applicationCategory: "BrowserApplication",
        operatingSystem: platforms.map(p => p.name),
        softwareVersion: version,
        isAccessibleForFree: true,
        offers: { "@type": "Offer", price: 0, priceCurrency: "USD", url: home + "docs/#getting-started" },
        license: `${repository}/blob/${tag}/LICENSE`,
        downloadUrl: platforms.flatMap(p => [p.primary.url, p.alternate.url]),
        releaseNotes: release,
      },
    ],
  };
}
