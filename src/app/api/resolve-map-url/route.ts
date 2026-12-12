import { NextResponse } from 'next/server';

function extractCoords(text: string): { lat: number; lng: number } | null {
  const patterns = [
    /@(-?\d+\.\d+),(-?\d+\.\d+)/,
    /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/,
    /[?&](?:q|ll)=(-?\d+\.\d+),(-?\d+\.\d+)/,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m) {
      const lat = Number(m[1]);
      const lng = Number(m[2]);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        return { lat, lng };
      }
    }
  }
  return null;
}

export async function POST(req: Request) {
  try {
    const { url } = (await req.json()) as { url?: string };
    if (!url || typeof url !== 'string') {
      return NextResponse.json({ error: 'URL is required' }, { status: 400 });
    }

    const direct = extractCoords(url);
    if (direct) return NextResponse.json(direct);

    const res = await fetch(url, { redirect: 'follow' });
    const finalUrl = res.url;
    const fromFinal = extractCoords(finalUrl);
    if (fromFinal) return NextResponse.json(fromFinal);

    const html = await res.text();
    const fromHtml = extractCoords(html);
    if (fromHtml) return NextResponse.json(fromHtml);

    return NextResponse.json(
      { error: 'Could not extract coordinates from this Google Maps URL' },
      { status: 422 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to resolve URL' },
      { status: 500 }
    );
  }
}
