"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, ExternalLink, ImagePlus, Save, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAdminApi } from "@/components/AdminApi";

// Content studio: brief in, draft social posts out //
// Drafts can be saved with a photo and marked posted. Nothing is posted to
// social media from here: the owner copies the text and posts it herself.

const FACEBOOK_PAGE_URL = process.env.NEXT_PUBLIC_FACEBOOK_PAGE_URL ?? "";

type Platform = "instagram" | "facebook" | "both";
type Tone = "warm" | "playful" | "calm";

interface Post {
  platform: "instagram" | "facebook";
  caption: string;
  hashtags: string[];
  imageIdea: string;
}

interface Content {
  posts: Post[];
  promoBlurb: string;
  checkBeforePosting: string;
}

interface SavedDraft {
  id: string;
  brief: string;
  platform: Platform;
  posts: Post[];
  promoBlurb: string;
  checkBeforePosting: string;
  imageUrl: string | null;
  status: "draft" | "posted";
  createdAt: string;
  postedAt: string | null;
}

const EXAMPLES = [
  "Summer evenings at Pukehina beach",
  "New sunrise sessions at Hamurana",
  "Gift vouchers for Christmas",
];

export function ContentStudio() {
  const { fetch } = useAdminApi();
  const [brief, setBrief] = useState("");
  const [platform, setPlatform] = useState<Platform>("both");
  const [tone, setTone] = useState<Tone>("warm");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [content, setContent] = useState<Content | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [drafts, setDrafts] = useState<SavedDraft[] | null>(null);
  const [draftsError, setDraftsError] = useState<string | null>(null);

  const loadDrafts = useCallback(async () => {
    try {
      const response = await fetch("/api/agent/content-drafts");
      const result = await response.json();
      if (!result.ok) throw new Error(result.error ?? "Could not load saved drafts.");
      setDrafts(result.drafts);
      setDraftsError(null);
    } catch (caught) {
      setDraftsError(caught instanceof Error ? caught.message : "Could not load saved drafts.");
    }
  }, [fetch]);

  useEffect(() => {
    // Load once on mount; the fetch's setState runs after it resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadDrafts();
  }, [loadDrafts]);

  async function save() {
    if (!content) return;
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/agent/content-drafts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brief, platform, tone, ...content }),
      });
      const result = await response.json();
      if (!result.ok) throw new Error(result.error ?? "Could not save the draft.");
      setSavedId(result.id);
      await loadDrafts();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save the draft.");
    } finally {
      setSaving(false);
    }
  }

  async function generate(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/agent/content", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brief, platform, tone }),
      });
      const result = await response.json();
      if (!result.ok) throw new Error(result.error ?? "Something went wrong.");
      setContent(result.content);
      setSavedId(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section aria-labelledby="content-studio-heading" className="mt-14">
      <p className="eyebrow text-ember-700">Marketing</p>
      <h2 id="content-studio-heading" className="mt-3 font-display text-3xl font-extralight text-ink">
        Content studio
      </h2>
      <p className="mt-3 max-w-xl text-sm leading-relaxed text-stone">
        Describe what you want to promote. Claude drafts posts using your real prices and policies,
        and flags anything you need to check before posting.
      </p>

      <form onSubmit={generate} className="mt-8 rounded-3xl border border-clay bg-bone p-6 md:p-8">
        <label htmlFor="content-brief" className="text-sm font-medium text-ink">
          What are we promoting?
        </label>
        <textarea
          id="content-brief"
          value={brief}
          onChange={(event) => setBrief(event.target.value)}
          rows={3}
          maxLength={1000}
          placeholder="e.g. New sunrise sessions at the lake every Sunday in January"
          className="mt-3 w-full rounded-2xl border border-clay bg-bone px-4 py-3 text-sm text-ink placeholder:text-stone focus:border-stone focus:outline-none"
        />
        <div className="mt-3 flex flex-wrap gap-2">
          {EXAMPLES.map((example) => (
            <button
              key={example}
              type="button"
              onClick={() => setBrief(example)}
              className="rounded-full border border-clay px-3 py-1 text-xs text-stone transition-colors hover:border-stone hover:text-ink"
            >
              {example}
            </button>
          ))}
        </div>

        <div className="mt-6 flex flex-wrap items-end gap-4">
          <Choice
            label="Platform"
            value={platform}
            onChange={setPlatform}
            options={[
              { id: "both", label: "Both" },
              { id: "instagram", label: "Instagram" },
              { id: "facebook", label: "Facebook" },
            ]}
          />
          <Choice
            label="Tone"
            value={tone}
            onChange={setTone}
            options={[
              { id: "warm", label: "Warm" },
              { id: "playful", label: "Playful" },
              { id: "calm", label: "Calm" },
            ]}
          />
          <button
            type="submit"
            disabled={loading || brief.trim().length < 3}
            className="ml-auto inline-flex items-center gap-2 rounded-full bg-ember-700 px-5 py-2.5 text-sm font-medium text-bone transition-colors hover:bg-ember-600 disabled:opacity-50"
          >
            <Sparkles className="size-4" strokeWidth={1.75} aria-hidden />
            {loading ? "Writing…" : "Draft posts"}
          </button>
        </div>

        {error && (
          <p role="alert" className="mt-4 text-sm text-ember-700">
            {error}
          </p>
        )}
      </form>

      {content && (
        <div className="mt-8 space-y-6" aria-live="polite">
          <div className="grid gap-6 md:grid-cols-2">
            {content.posts.map((post, index) => (
              <PostCard key={index} post={post} />
            ))}
          </div>
          <div className="rounded-3xl border border-clay bg-bone p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="eyebrow text-stone">Website / newsletter blurb</p>
                <p className="mt-3 text-sm leading-relaxed text-ink">{content.promoBlurb}</p>
              </div>
              <CopyButton text={content.promoBlurb} />
            </div>
          </div>
          <p className="rounded-2xl bg-ink px-5 py-4 text-sm text-bone">
            <span className="font-medium">Check before posting: </span>
            {content.checkBeforePosting}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={save}
              disabled={saving || savedId !== null}
              className="inline-flex items-center gap-2 rounded-full bg-ink px-5 py-2.5 text-sm font-medium text-bone transition-colors hover:bg-stone disabled:opacity-60"
            >
              {savedId ? <Check className="size-4" aria-hidden /> : <Save className="size-4" aria-hidden />}
              {savedId ? "Saved below" : saving ? "Saving…" : "Save draft"}
            </button>
            <FacebookLink />
          </div>
        </div>
      )}

      <SavedDrafts drafts={drafts} error={draftsError} onChange={loadDrafts} />
    </section>
  );
}

function PostCard({ post }: { post: Post }) {
  const full = [post.caption, post.hashtags.join(" ")].filter(Boolean).join("\n\n");
  return (
    <article className="flex flex-col rounded-3xl border border-clay bg-bone p-6">
      <div className="flex items-center justify-between">
        <p className="eyebrow text-stone">{post.platform === "instagram" ? "Instagram" : "Facebook"}</p>
        <CopyButton text={full} />
      </div>
      <p className="mt-4 whitespace-pre-line text-sm leading-relaxed text-ink">{post.caption}</p>
      {post.hashtags.length > 0 && (
        <p className="mt-4 text-sm text-ember-700">{post.hashtags.join(" ")}</p>
      )}
      <p className="mt-auto pt-5 text-xs text-stone">
        <span className="font-medium">Photo idea:</span> {post.imageIdea}
      </p>
    </article>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-clay px-3 py-1.5 text-xs text-stone transition-colors hover:border-stone hover:text-ink"
    >
      {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

function Choice<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: { id: T; label: string }[];
}) {
  return (
    <div>
      <p className="mb-2 text-xs text-stone">{label}</p>
      <div className="flex rounded-full border border-clay p-1" role="radiogroup" aria-label={label}>
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={value === option.id}
            onClick={() => onChange(option.id)}
            className={cn(
              "rounded-full px-4 py-1.5 text-sm transition-colors",
              value === option.id ? "bg-ink text-bone" : "text-stone hover:text-ink",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function FacebookLink() {
  if (!FACEBOOK_PAGE_URL) return null;
  return (
    <a
      href={FACEBOOK_PAGE_URL}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-2 rounded-full border border-clay px-5 py-2.5 text-sm text-stone transition-colors hover:border-stone hover:text-ink"
    >
      <ExternalLink className="size-4" strokeWidth={1.75} aria-hidden />
      Open Facebook page
    </a>
  );
}

function SavedDrafts({
  drafts,
  error,
  onChange,
}: {
  drafts: SavedDraft[] | null;
  error: string | null;
  onChange: () => Promise<void>;
}) {
  return (
    <div className="mt-12">
      <h3 className="eyebrow text-stone">Saved drafts</h3>
      {error ? (
        <p className="mt-4 text-sm text-ember-700">{error}</p>
      ) : drafts === null ? (
        <p className="mt-4 text-sm text-stone">Loading…</p>
      ) : drafts.length === 0 ? (
        <p className="mt-4 rounded-2xl border border-clay px-5 py-4 text-sm text-stone">
          Nothing saved yet. Draft some posts above and save the ones you like.
        </p>
      ) : (
        <ul className="mt-4 grid gap-6 md:grid-cols-2">
          {drafts.map((draft) => (
            <SavedDraftCard key={draft.id} draft={draft} onChange={onChange} />
          ))}
        </ul>
      )}
    </div>
  );
}

function SavedDraftCard({ draft, onChange }: { draft: SavedDraft; onChange: () => Promise<void> }) {
  const { fetch } = useAdminApi();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const posted = draft.status === "posted";
  const first = draft.posts[0];
  const firstText = first ? [first.caption, first.hashtags.join(" ")].filter(Boolean).join("\n\n") : "";

  async function run(task: () => Promise<Response>) {
    setBusy(true);
    setProblem(null);
    try {
      const result = await (await task()).json();
      if (!result.ok) throw new Error(result.error ?? "That did not go through.");
      await onChange();
    } catch (caught) {
      setProblem(caught instanceof Error ? caught.message : "That did not go through.");
    } finally {
      setBusy(false);
    }
  }

  function toggleStatus() {
    return run(() =>
      fetch("/api/agent/content-drafts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: draft.id, status: posted ? "draft" : "posted" }),
      }),
    );
  }

  function upload(file: File) {
    const form = new FormData();
    form.set("id", draft.id);
    form.set("file", file);
    return run(() => fetch("/api/agent/content-drafts/image", { method: "POST", body: form }));
  }

  return (
    <li className={cn("flex flex-col overflow-hidden rounded-3xl border border-clay bg-bone", posted && "opacity-70")}>
      {draft.imageUrl ? (
        // Signed Supabase URLs change every load, so next/image caching does not help here.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={draft.imageUrl} alt={`Photo for: ${draft.brief}`} className="aspect-[4/3] w-full object-cover" />
      ) : (
        <div className="flex aspect-[4/3] w-full items-center justify-center bg-clay/40 px-6 text-center text-xs text-stone">
          {first?.imageIdea ? `Photo idea: ${first.imageIdea}` : "No photo yet"}
        </div>
      )}

      <div className="flex flex-1 flex-col p-6">
        <div className="flex items-center justify-between gap-3">
          <p className="eyebrow text-stone">
            {posted ? "Posted" : "Draft"} · {new Date(draft.createdAt).toLocaleDateString("en-NZ")}
          </p>
          {firstText && <CopyButton text={firstText} />}
        </div>
        <p className="mt-3 text-sm font-medium text-ink">{draft.brief}</p>
        {first && <p className="mt-2 line-clamp-4 whitespace-pre-line text-sm text-stone">{first.caption}</p>}
        {draft.posts.length > 1 && (
          <p className="mt-2 text-xs text-stone">+ {draft.posts.length - 1} more post(s)</p>
        )}

        <div className="mt-auto flex flex-wrap items-center gap-2 pt-5">
          <label
            className={cn(
              "inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-clay px-3 py-1.5 text-xs text-stone transition-colors hover:border-stone hover:text-ink",
              busy && "pointer-events-none opacity-50",
            )}
          >
            <ImagePlus className="size-3.5" aria-hidden />
            {draft.imageUrl ? "Change photo" : "Add photo"}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void upload(file);
              }}
            />
          </label>
          <button
            type="button"
            onClick={toggleStatus}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-full border border-clay px-3 py-1.5 text-xs text-stone transition-colors hover:border-stone hover:text-ink disabled:opacity-50"
          >
            <Check className="size-3.5" aria-hidden />
            {posted ? "Move back to drafts" : "Mark posted"}
          </button>
        </div>
        {problem && (
          <p role="alert" className="mt-3 text-xs text-ember-700">
            {problem}
          </p>
        )}
      </div>
    </li>
  );
}
