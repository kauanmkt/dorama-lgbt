"use server";

/** Link para o painel enviar uma imagem (capa/banner) direto para a Cloudflare R2. */
import { requireAdmin } from "@/lib/auth";
import { isR2Configured, presignImageUpload } from "@/lib/r2";

export async function linkEnvioImagem(input: {
  folder: string;
  kind: "poster" | "banner";
  ext: string;
}): Promise<
  { ok: true; uploadUrl: string; url: string } | { ok: false; error: string }
> {
  await requireAdmin();
  if (!isR2Configured)
    return {
      ok: false,
      error: "A Cloudflare R2 não está configurada no servidor.",
    };
  const folder = input.folder
    .replace(/[^a-z0-9/_-]/gi, "-")
    .replace(/\.\.+/g, "")
    .slice(0, 120);
  const ext = /^(webp|jpe?g|png|avif)$/i.test(input.ext)
    ? input.ext.toLowerCase()
    : "jpg";
  const key = `imagens/${folder}/${input.kind}-${Date.now().toString(36)}.${ext}`;
  return {
    ok: true,
    uploadUrl: await presignImageUpload(key),
    url: `/img/${key}`,
  };
}

/**
 * Copia as capas/banners que ainda estão no Supabase para a R2 e troca o
 * endereço no cadastro do dorama. Roda em lotes (o painel chama até acabar).
 */
export async function copiarImagensParaR2(
  offset: number,
): Promise<
  | {
      ok: true;
      next: number | null;
      copied: number;
      failed: number;
      total: number;
    }
  | { ok: false; error: string }
> {
  await requireAdmin();
  if (!isR2Configured)
    return {
      ok: false,
      error: "A Cloudflare R2 não está configurada no servidor.",
    };
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const { getObject, putImage } = await import("@/lib/r2");
  const { imageKey } = await import("@/lib/image-url");
  const admin = createAdminClient();
  const BATCH = 15;

  const { data, error, count } = await admin
    .from("doramas")
    .select("id, poster_url, banner_url", { count: "exact" })
    .order("created_at")
    .range(offset, offset + BATCH - 1);
  if (error) return { ok: false, error: error.message };

  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
  let copied = 0;
  let failed = 0;
  for (const row of data ?? []) {
    const patch: Record<string, string> = {};
    for (const col of ["poster_url", "banner_url"] as const) {
      const url = row[col] as string | null;
      if (!url || url.startsWith("/img/")) continue;
      const key = imageKey(url);
      if (!key) continue; // link de fora: deixa como está
      try {
        if (!(await getObject(key))) {
          const res = await fetch(
            `${base}/storage/v1/object/public/${key.split("/").map(encodeURIComponent).join("/")}`,
          );
          if (!res.ok) throw new Error(String(res.status));
          await putImage(
            key,
            await res.arrayBuffer(),
            res.headers.get("content-type") ?? "image/jpeg",
          );
        }
        patch[col] = `/img/${key}`;
        copied++;
      } catch (e) {
        console.error("[copiar imagens]", key, e);
        failed++;
      }
    }
    if (Object.keys(patch).length)
      await admin.from("doramas").update(patch).eq("id", row.id);
  }

  const total = count ?? 0;
  const next = offset + BATCH < total ? offset + BATCH : null;
  if (next === null) {
    const { updateTag } = await import("next/cache");
    updateTag("catalog");
  }
  return { ok: true, next, copied, failed, total };
}
