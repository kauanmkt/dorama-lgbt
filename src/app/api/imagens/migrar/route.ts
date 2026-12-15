/**
 * Copia TODAS as capas para a Cloudflare R2 de uma vez (mesmo que o botão
 * do painel). Chamado pelo próprio banco com o token de importação.
 */
import { timingSafeEqual } from "node:crypto";
import { revalidateTag } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { copyImagesBatch } from "@/lib/image-copy";

export const maxDuration = 300;

function tokenOk(req: NextRequest) {
  const expected = (process.env.IMPORT_TOKEN ?? "").trim();
  const given = (req.nextUrl.searchParams.get("token") ?? "").trim();
  return Boolean(expected) && given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

export async function GET(req: NextRequest) {
  if (!tokenOk(req)) return NextResponse.json({ error: "Token inválido" }, { status: 401 });
  let offset: number | null = 0;
  let copied = 0;
  let failed = 0;
  let total = 0;
  try {
    while (offset !== null) {
      const r = await copyImagesBatch(offset, 20);
      copied += r.copied;
      failed += r.failed;
      total = r.total;
      offset = r.next;
    }
    revalidateTag("catalog", "max");
    return NextResponse.json({ ok: true, total, copied, failed });
  } catch (e) {
    console.error("[imagens/migrar]", e);
    return NextResponse.json({ ok: false, copied, failed, error: e instanceof Error ? e.message : "erro" }, { status: 502 });
  }
}
