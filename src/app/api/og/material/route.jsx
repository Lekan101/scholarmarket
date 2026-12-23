import { ImageResponse } from "next/og";

export const runtime = "edge";

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const title = (searchParams.get("title") || "Educational material").slice(0, 100);
  const author = (searchParams.get("author") || "ScholarMarket").slice(0, 60);
  const price = searchParams.get("price");
  const cover = searchParams.get("cover");
  const safeCover = cover && /^https?:\/\//.test(cover) ? cover : null;

  return new ImageResponse(
    (
      <div
        style={{
          height: "100%",
          width: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "linear-gradient(135deg, #0f172a 0%, #1d4ed8 100%)",
          color: "white",
          padding: 64,
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
          <div style={{ fontSize: 28, opacity: 0.85 }}>ScholarMarket</div>
          {safeCover ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={safeCover} alt="" style={{ width: 130, height: 130, objectFit: "cover", borderRadius: 20 }} />
          ) : null}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ fontSize: 58, fontWeight: 700, lineHeight: 1.05 }}>{title}</div>
          <div style={{ fontSize: 30, opacity: 0.9 }}>by {author}</div>
        </div>
        <div style={{ fontSize: 34, fontWeight: 700 }}>
          {price ? `${price} ${searchParams.get("currency") || "USD"}` : "Explore resource"}
        </div>
      </div>
    ),
    { width: 1200, height: 630 },
  );
}
