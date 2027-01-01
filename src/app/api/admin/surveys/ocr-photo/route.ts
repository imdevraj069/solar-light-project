import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth/dal';

export const dynamic = 'force-dynamic';

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB

export interface OcrSurveySuggestion {
  latitude: number | null;
  longitude: number | null;
  site_name: string | null;
  village_name: string | null;
  address: string | null;
  captured_at: string | null;
  raw_text: string | null;
  confidence: 'high' | 'medium' | 'low';
}

export async function POST(req: Request) {
  try {
    await requireAdmin();

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json({
        suggestion: null,
        warning: 'OCR is not configured (GEMINI_API_KEY missing). Enter details manually.',
      });
    }

    const formData = await req.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Image file is required' }, { status: 400 });
    }
    if (!file.type.startsWith('image/')) {
      return NextResponse.json({ error: 'Only image files are allowed' }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: 'Image must be 10 MB or smaller' }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const base64Data = buffer.toString('base64');
    const mimeType = file.type || 'image/jpeg';

    const prompt = [
      'You are an OCR extractor for geotagged field survey photos (often GPS Map Camera watermarks).',
      'Read any visible overlay text on the image and extract structured fields.',
      'Return ONLY valid JSON matching this exact shape (use null when not clearly visible):',
      '{',
      '  "latitude": number | null,',
      '  "longitude": number | null,',
      '  "site_name": string | null,',
      '  "village_name": string | null,',
      '  "address": string | null,',
      '  "captured_at": string | null,',
      '  "raw_text": string | null,',
      '  "confidence": "high" | "medium" | "low"',
      '}',
      'Rules: latitude must be -90..90, longitude must be -180..180, captured_at should be ISO 8601 if a date/time is visible.',
    ].join('\n');

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                { inline_data: { mime_type: mimeType, data: base64Data } },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json',
          },
        }),
      }
    );

    if (!geminiRes.ok) {
      return NextResponse.json({
        suggestion: null,
        warning: 'Could not scan photo with OCR right now. Enter details manually.',
      });
    }

    const payload = (await geminiRes.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawJson = payload?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    if (!rawJson) {
      return NextResponse.json({
        suggestion: null,
        warning: 'No readable geotag text detected in this photo.',
      });
    }

    let parsed: Partial<OcrSurveySuggestion> | null = null;
    try {
      parsed = JSON.parse(rawJson) as Partial<OcrSurveySuggestion>;
    } catch {
      return NextResponse.json({
        suggestion: null,
        warning: 'OCR returned unreadable output. Enter details manually.',
      });
    }

    const lat =
      typeof parsed?.latitude === 'number' &&
      Number.isFinite(parsed.latitude) &&
      parsed.latitude >= -90 &&
      parsed.latitude <= 90
        ? parsed.latitude
        : null;
    const lng =
      typeof parsed?.longitude === 'number' &&
      Number.isFinite(parsed.longitude) &&
      parsed.longitude >= -180 &&
      parsed.longitude <= 180
        ? parsed.longitude
        : null;

    const suggestion: OcrSurveySuggestion = {
      latitude: lat,
      longitude: lng,
      site_name: typeof parsed?.site_name === 'string' && parsed.site_name.trim() ? parsed.site_name.trim() : null,
      village_name:
        typeof parsed?.village_name === 'string' && parsed.village_name.trim()
          ? parsed.village_name.trim()
          : null,
      address: typeof parsed?.address === 'string' && parsed.address.trim() ? parsed.address.trim() : null,
      captured_at:
        typeof parsed?.captured_at === 'string' && parsed.captured_at.trim()
          ? parsed.captured_at.trim()
          : null,
      raw_text: typeof parsed?.raw_text === 'string' && parsed.raw_text.trim() ? parsed.raw_text.trim() : null,
      confidence:
        parsed?.confidence === 'high' || parsed?.confidence === 'medium' || parsed?.confidence === 'low'
          ? parsed.confidence
          : 'medium',
    };

    const hasUsefulData =
      suggestion.latitude !== null ||
      suggestion.longitude !== null ||
      suggestion.site_name !== null ||
      suggestion.village_name !== null ||
      suggestion.address !== null ||
      suggestion.captured_at !== null;

    if (!hasUsefulData) {
      return NextResponse.json({
        suggestion: null,
        warning: 'No geotag coordinates or location text detected in this photo.',
      });
    }

    return NextResponse.json({ suggestion });
  } catch (err) {
    return NextResponse.json(
      {
        suggestion: null,
        warning: err instanceof Error ? err.message : 'OCR scan failed. Enter details manually.',
      },
      { status: 500 }
    );
  }
}
