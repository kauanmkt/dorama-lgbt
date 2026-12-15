import "server-only";

/**
 * Copia capas/banners para a Cloudflare R2 e troca o endereço no dorama
 * para "/img/...". Fontes, em ordem: R2 (já copiada), o endereço salvo
 * (Storage do Supabase) e, para doramas importados, a capa original.
 */
import { imageKey } from "@/lib/image-url";
import { getObject, putImage } from "@/lib/r2";
import { createAdminClient } from "@/lib/supabase/admin";

async function download(url: string): Promise<{ body: ArrayBuffer; type: string } | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !type.startsWith("image/")) return null;
    return { body: await res.arrayBuffer(), type };
  } catch {
    return null;
  }
}

export async function copyImagesBatch(offset: number, batch = 15) {
  const admin = createAdminClient();
  const { data, error, count } = await admin
    .from("doramas")
    .select("id, poster_url, banner_url, imports(cover_url)", { count: "exact" })
    .order("created_at")
    .range(offset, offset + batch - 1);
  if (error) throw new Error(error.message);

  let copied = 0;
  let failed = 0;
  for (const row of data ?? []) {
    const patch: Record<string, string> = {};
    const original = ((row as { imports?: { cover_url: string | null }[] }).imports ?? []).find((i) => i.cover_url)?.cover_url ?? null;
    for (const col of ["poster_url", "banner_url"] as const) {
      const url = row[col] as string | null;
      if (!url) continue;
      const key = imageKey(url);
      if (!key) continue; // link de fora: deixa como está
      try {
        if (!(await getObject(key))) {
          const sources = [url.startsWith("/") ? null : url, col === "poster_url" ? original : null].filter(Boolean) as string[];
          let got: { body: ArrayBuffer; type: string } | null = null;
          for (const s of sources) {
            got = await download(s);
            if (got) break;
          }
          if (!got) throw new Error("nenhuma fonte disponível");
          await putImage(key, got.body, got.type);
        }
        if (!url.startsWith("/img/")) patch[col] = `/img/${key}`;
        copied++;
      } catch (e) {
        console.error("[copiar imagens]", key, e);
        failed++;
      }
    }
    if (Object.keys(patch).length) await admin.from("doramas").update(patch).eq("id", row.id);
  }
  const total = count ?? 0;
  return { next: offset + batch < total ? offset + batch : null, copied, failed, total };
}
