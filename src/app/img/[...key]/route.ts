/**
 * /img/imagens/...?w=360 — capas e banners.
 *
 * 1) Procura a versão pronta (reduzida, WebP) na memória e depois na R2.
 * 2) Se não houver, pega o original na R2. Se nem o original estiver na
 *    R2 (imagens antigas), copia do Supabase uma única vez.
 * 3) Reduz para a largura pedida, guarda na R2 e entrega com cache de 1 ano.
 */
import { IMAGE_WIDTHS } from "@/lib/image-url";
import { getObject, isR2Configured, putImage } from "@/lib/r2";

const YEAR = "public, max-age=31536000, immutable";

// Memória do servidor: as capas mais vistas saem direto daqui (até ~40 MB)
const memory = new Map<string, { body: Uint8Array; type: string }>();
let memoryBytes = 0;
const MEMORY_LIMIT = 40 * 1024 * 1024;
function remember(key: string, body: Uint8Array, type: string) {
  if (memory.has(key)) return;
  memory.set(key, { body, type });
  memoryBytes += body.byteLength;
  for (const [k, v] of memory) {
    if (memoryBytes <= MEMORY_LIMIT) break;
    memory.delete(k);
    memoryBytes -= v.body.byteLength;
  }
}

// Evita processar a mesma imagem duas vezes ao mesmo tempo
const inflight = new Map<
  string,
  Promise<{ body: Uint8Array; type: string } | null>
>();

async function original(
  key: string,
): Promise<{ body: ArrayBuffer; contentType: string } | null> {
  const fromR2 = await getObject(key);
  if (fromR2) return fromR2;
  // Imagem antiga, ainda só no Supabase: copia para a R2 (uma vez)
  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
  if (!base) return null;
  const res = await fetch(
    `${base}/storage/v1/object/public/${key.split("/").map(encodeURIComponent).join("/")}`,
  );
  if (!res.ok) return null;
  const body = await res.arrayBuffer();
  const contentType = res.headers.get("content-type") ?? "image/jpeg";
  await putImage(key, body, contentType).catch((e) =>
    console.error("[img] copiar para R2:", e),
  );
  return { body, contentType };
}

async function build(
  key: string,
  width: number,
): Promise<{ body: Uint8Array; type: string } | null> {
  const variantKey = `imagens-cache/w${width}/${key.replace(/^imagens\//, "")}.webp`;
  const ready = await getObject(variantKey);
  if (ready) return { body: new Uint8Array(ready.body), type: "image/webp" };

  const src = await original(key);
  if (!src) return null;
  try {
    const sharp = (await import("sharp")).default;
    const out = await sharp(Buffer.from(src.body), { failOn: "none" })
      .rotate()
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 78 })
      .toBuffer();
    const body = new Uint8Array(out);
    await putImage(variantKey, body, "image/webp").catch((e) =>
      console.error("[img] guardar versão:", e),
    );
    return { body, type: "image/webp" };
  } catch (e) {
    // Formato que o sharp não lê: entrega o original
    console.error("[img] reduzir:", e);
    return { body: new Uint8Array(src.body), type: src.contentType };
  }
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ key: string[] }> },
) {
  const { key: parts } = await params;
  const key = parts.map((p) => decodeURIComponent(p)).join("/");
  if (!key.startsWith("imagens/") || key.includes("..") || key.length > 400) {
    return new Response("Não encontrado", { status: 404 });
  }
  if (!isR2Configured)
    return new Response("Imagens indisponíveis", { status: 503 });

  const asked = Number(new URL(req.url).searchParams.get("w")) || 540;
  const width =
    IMAGE_WIDTHS.find((w) => w >= asked) ??
    IMAGE_WIDTHS[IMAGE_WIDTHS.length - 1];
  const cacheKey = `${width}:${key}`;

  let hit = memory.get(cacheKey) ?? null;
  if (!hit) {
    let job = inflight.get(cacheKey);
    if (!job) {
      job = build(key, width).finally(() => inflight.delete(cacheKey));
      inflight.set(cacheKey, job);
    }
    try {
      hit = await job;
    } catch (e) {
      console.error("[img]", key, e);
      return new Response("Erro ao carregar a imagem", {
        status: 502,
        headers: { "cache-control": "no-store" },
      });
    }
    if (!hit)
      return new Response("Não encontrado", {
        status: 404,
        headers: { "cache-control": "public, max-age=300" },
      });
    remember(cacheKey, hit.body, hit.type);
  }

  return new Response(hit.body as BodyInit, {
    headers: {
      "content-type": hit.type,
      "cache-control": YEAR,
      "x-content-type-options": "nosniff",
    },
  });
}
