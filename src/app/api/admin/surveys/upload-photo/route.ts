import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth/dal';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB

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

    const supabase = await createClient();
    const ext = file.name.includes('.') ? file.name.split('.').pop() : 'jpg';
    const fileName = `survey_${surveyId}_${Date.now()}.${ext}`;
    const mimeType = file.type || 'image/jpeg';
    const fileBuf = Buffer.from(await file.arrayBuffer());

    // 1. Create Google Drive resumable upload session via existing Supabase Edge Function
    const { data: sessionData, error: sessionErr } = await supabase.functions.invoke(
      'create-upload-session',
      {
        body: {
          entityType: 'survey',
          entityId: surveyId,
          fileName,
          mimeType,
          fileSize: fileBuf.length,
        },
      }
    );

    const uploadUrl = (sessionData as { uploadUrl?: string } | null)?.uploadUrl;
    if (sessionErr || !uploadUrl) {
      return NextResponse.json(
        { error: sessionErr?.message || 'Google Drive upload session was not created.' },
        { status: 502 }
      );
    }

    // 2. Upload image bytes directly to Google Drive session URL
    const putRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': mimeType,
        'Content-Length': String(fileBuf.length),
      },
      body: fileBuf,
    });

    if (!putRes.ok) {
      const errText = await putRes.text();
      return NextResponse.json(
        { error: `Google Drive upload failed: ${errText}` },
        { status: 502 }
      );
    }

    const uploaded = (await putRes.json()) as { id?: string };
    const driveFileId = uploaded.id;
    if (!driveFileId) {
      return NextResponse.json(
        { error: 'Google Drive did not return a file ID.' },
        { status: 502 }
      );
    }

    // 3. Finalize upload & make public via existing Supabase Edge Function
    const { error: finErr } = await supabase.functions.invoke('finalize-upload', {
      body: {
        entityType: 'survey',
        entityId: surveyId,
        driveFileId,
        fileName,
        fileSize: fileBuf.length,
        makePublic: true,
      },
    });
    if (finErr) {
      return NextResponse.json(
        { error: `Failed to finalize upload: ${finErr.message}` },
        { status: 502 }
      );
    }

    // 4. Replace existing survey_media row or insert new one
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
