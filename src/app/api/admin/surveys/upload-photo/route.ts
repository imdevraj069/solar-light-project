import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth/dal';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB

async function getDriveAccessToken(): Promise<string> {
  const clientId = process.env.GOOGLE_DRIVE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_DRIVE_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_DRIVE_REFRESH_TOKEN;

  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error(
      'Missing Google Drive OAuth env vars (GOOGLE_DRIVE_CLIENT_ID, GOOGLE_DRIVE_CLIENT_SECRET, GOOGLE_DRIVE_REFRESH_TOKEN)'
    );
  }

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google OAuth token refresh failed: ${errText}`);
  }

  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) {
    throw new Error('Google OAuth response did not include access_token');
  }
  return data.access_token;
}

export async function POST(req: Request) {
  try {
    const session = await requireAdmin();
    const formData = await req.formData();
    const surveyId = String(formData.get('survey_id') ?? '').trim();
    const file = formData.get('file');

    if (!surveyId) {
      return NextResponse.json({ error: 'survey_id is required' }, { status: 400 });
    }
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Image file is required' }, { status: 400 });
    }
    if (!file.type.startsWith('image/')) {
      return NextResponse.json({ error: 'Only image files are allowed' }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: 'Image must be 10 MB or smaller' }, { status: 400 });
    }

    const accessToken = await getDriveAccessToken();
    const folderId = process.env.GOOGLE_DRIVE_FOLDER_ID;
    const ext = file.name.includes('.') ? file.name.split('.').pop() : 'jpg';
    const metadata: Record<string, unknown> = {
      name: `survey_${surveyId}_${Date.now()}.${ext}`,
    };
    if (folderId) {
      metadata.parents = [folderId];
    }

    const boundary = `survey_upload_${Date.now()}`;
    const fileBuf = Buffer.from(await file.arrayBuffer());
    const metaPart = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(
        metadata
      )}\r\n--${boundary}\r\nContent-Type: ${file.type || 'image/jpeg'}\r\n\r\n`
    );
    const endPart = Buffer.from(`\r\n--${boundary}--`);
    const multipartBody = Buffer.concat([metaPart, fileBuf, endPart]);

    const uploadRes = await fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body: multipartBody,
      }
    );

    if (!uploadRes.ok) {
      const errText = await uploadRes.text();
      return NextResponse.json(
        { error: `Google Drive upload failed: ${errText}` },
        { status: 502 }
      );
    }

    const uploaded = (await uploadRes.json()) as { id?: string };
    const driveFileId = uploaded.id;
    if (!driveFileId) {
      return NextResponse.json(
        { error: 'Google Drive did not return a file ID' },
        { status: 502 }
      );
    }

    // Make file publicly viewable
    await fetch(`https://www.googleapis.com/drive/v3/files/${driveFileId}/permissions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ role: 'reader', type: 'anyone' }),
    });

    const supabase = await createClient();
    const { data: existingMedia } = await supabase
      .from('survey_media')
      .select('id')
      .eq('survey_id', surveyId)
      .limit(1)
      .maybeSingle();

    if (existingMedia?.id) {
      const { error: updErr } = await supabase
        .from('survey_media')
        .update({ drive_file_id: driveFileId })
        .eq('id', existingMedia.id);
      if (updErr) {
        return NextResponse.json({ error: updErr.message }, { status: 500 });
      }
    } else {
      const { error: insErr } = await supabase
        .from('survey_media')
        .insert({ survey_id: surveyId, drive_file_id: driveFileId });
      if (insErr) {
        return NextResponse.json({ error: insErr.message }, { status: 500 });
      }
    }

    await supabase.from('audit_logs').insert({
      actor_id: session.userId,
      action: 'UPDATE_SURVEY_PHOTO',
      entity_type: 'survey',
      entity_id: surveyId,
    });

    return NextResponse.json({
      drive_file_id: driveFileId,
      view_url: `https://drive.google.com/file/d/${driveFileId}/view`,
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Unexpected upload error' },
      { status: 500 }
    );
  }
}
