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

/** Botão do painel: copia as capas para a R2 em lotes (o painel chama até acabar). */
export async function copiarImagensParaR2(offset: number): Promise<
  { ok: true; next: number | null; copied: number; failed: number; total: number } | { ok: false; error: string }
> {
  await requireAdmin();
  if (!isR2Configured) return { ok: false, error: "A Cloudflare R2 não está configurada no servidor." };
  try {
    const { copyImagesBatch } = await import("@/lib/image-copy");
    const r = await copyImagesBatch(offset);
    if (r.next === null) {
      const { updateTag } = await import("next/cache");
      updateTag("catalog");
    }
    return { ok: true, ...r };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "erro" };
  }
}
