import "server-only";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";

// Saved content drafts: read, save, mark posted, attach a photo //
// Every function here uses the service role key, so callers must check for an
// admin first (see app/api/agent/content-drafts).

export const IMAGE_BUCKET = "content-images";
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

const PostSchema = z.object({
  platform: z.enum(["instagram", "facebook"]),
  caption: z.string().max(5000),
  hashtags: z.array(z.string().max(100)).max(30),
  imageIdea: z.string().max(1000),
});

export const SaveDraftSchema = z.object({
  brief: z.string().trim().min(3).max(1000),
  platform: z.enum(["instagram", "facebook", "both"]),
  tone: z.enum(["warm", "playful", "calm"]),
  posts: z.array(PostSchema).min(1).max(4),
  promoBlurb: z.string().max(2000),
  checkBeforePosting: z.string().max(2000),
});

export const UpdateDraftSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["draft", "posted"]),
});

export interface SavedDraft {
  id: string;
  brief: string;
  platform: "instagram" | "facebook" | "both";
  posts: z.infer<typeof PostSchema>[];
  promoBlurb: string;
  checkBeforePosting: string;
  imageUrl: string | null;
  status: "draft" | "posted";
  createdAt: string;
  postedAt: string | null;
}

interface DraftRow {
  id: string;
  brief: string;
  platform: SavedDraft["platform"];
  posts: SavedDraft["posts"];
  promo_blurb: string;
  check_note: string;
  image_path: string | null;
  status: SavedDraft["status"];
  created_at: string;
  posted_at: string | null;
}

export async function listDrafts(): Promise<SavedDraft[]> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("content_drafts")
    .select("id, brief, platform, posts, promo_blurb, check_note, image_path, status, created_at, posted_at")
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) throw new Error("Could not load saved drafts. Has content_drafts.sql been run?");

  const rows = (data ?? []) as DraftRow[];
  const paths = rows.map((row) => row.image_path).filter((path): path is string => Boolean(path));

  // One request for every photo's link. Links last an hour; the page refetches.
  const urls = new Map<string, string>();
  if (paths.length > 0) {
    const { data: signed } = await admin.storage.from(IMAGE_BUCKET).createSignedUrls(paths, 3600);
    for (const item of signed ?? []) {
      if (item.path && item.signedUrl) urls.set(item.path, item.signedUrl);
    }
  }

  return rows.map((row) => ({
    id: row.id,
    brief: row.brief,
    platform: row.platform,
    posts: row.posts,
    promoBlurb: row.promo_blurb,
    checkBeforePosting: row.check_note,
    imageUrl: row.image_path ? (urls.get(row.image_path) ?? null) : null,
    status: row.status,
    createdAt: row.created_at,
    postedAt: row.posted_at,
  }));
}

export async function saveDraft(draft: z.infer<typeof SaveDraftSchema>, userId: string) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("content_drafts")
    .insert({
      brief: draft.brief,
      platform: draft.platform,
      tone: draft.tone,
      posts: draft.posts,
      promo_blurb: draft.promoBlurb,
      check_note: draft.checkBeforePosting,
      created_by: userId,
    })
    .select("id")
    .single();
  if (error) throw new Error("Could not save the draft.");
  return data.id as string;
}

export async function setDraftStatus(id: string, status: "draft" | "posted") {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("content_drafts")
    .update({ status, posted_at: status === "posted" ? new Date().toISOString() : null })
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) throw new Error("Could not update that draft.");
  return Boolean(data);
}

export async function attachImage(id: string, file: File) {
  const admin = createAdminClient();

  const { data: existing } = await admin
    .from("content_drafts")
    .select("image_path")
    .eq("id", id)
    .maybeSingle();
  if (!existing) return false;

  // The file name comes from the browser, so it is never used in the path.
  const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = `${id}/${Date.now()}.${extension}`;

  const { error: uploadError } = await admin.storage
    .from(IMAGE_BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false });
  if (uploadError) throw new Error("Could not upload the photo.");

  const { error } = await admin.from("content_drafts").update({ image_path: path }).eq("id", id);
  if (error) throw new Error("Uploaded, but could not link the photo to the draft.");

  // Replacing a photo: tidy up the old file. A failure here only leaves a stray file.
  if (existing.image_path) await admin.storage.from(IMAGE_BUCKET).remove([existing.image_path]);
  return true;
}
