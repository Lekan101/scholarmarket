import { headers } from "next/headers";

async function getMaterial(id) {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") || requestHeaders.get("host");
  if (!host) return null;

  const protocol = requestHeaders.get("x-forwarded-proto") || "http";
  const response = await fetch(`${protocol}://${host}/api/market-materials?id=${encodeURIComponent(id)}`, {
    cache: "no-store",
  });
  if (!response.ok) return null;
  return response.json();
}

function absoluteUrl(value, origin) {
  if (!value) return undefined;
  return value.startsWith("http") ? value : new URL(value, origin).toString();
}

export async function generateMetadata({ params }) {
  const { id } = await params;
  const material = await getMaterial(id);
  if (!material) return {};

  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") || requestHeaders.get("host");
  const protocol = requestHeaders.get("x-forwarded-proto") || "http";
  const origin = host ? `${protocol}://${host}` : "";
  const title = material.title || "Educational material";
  const description = material.description || "Explore this educational resource on ScholarMarket.";
  const ogImage = `${origin}/api/og/material?title=${encodeURIComponent(title)}&author=${encodeURIComponent(material.author?.name || material.creator || "ScholarMarket")}&price=${encodeURIComponent(material.price ?? "")}&currency=${encodeURIComponent(material.currency || "USD")}&cover=${encodeURIComponent(material.coverImage || material.thumbnail || "")}`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "website",
      images: [{ url: ogImage, width: 1200, height: 630, alt: title }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImage],
    },
  };
}

export default async function MaterialLayout({ children, params }) {
  const { id } = await params;
  const material = await getMaterial(id);
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") || requestHeaders.get("host");
  const protocol = requestHeaders.get("x-forwarded-proto") || "http";
  const origin = host ? `${protocol}://${host}` : "";

  const schema = material ? {
    "@context": "https://schema.org",
    "@type": "LearningResource",
    name: material.title,
    description: material.description,
    image: absoluteUrl(material.coverImage || material.thumbnail, origin),
    educationalLevel: material.level,
    url: `${origin}/marketplace/${id}`,
    offers: {
      "@type": "Offer",
      price: material.price,
      priceCurrency: material.currency || "USD",
      availability: "https://schema.org/InStock",
    },
  } : null;

  return (
    <>
      {schema ? (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, "\\u003c") }} />
      ) : null}
      {children}
    </>
  );
}
