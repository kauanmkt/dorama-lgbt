/**
 * Endereço das imagens (capas e banners).
 *
 * As imagens são servidas pelo NOSSO servidor em /img/..., que busca na
 * Cloudflare R2 (envio de dados grátis), reduz para o tamanho da tela e
 * guarda a versão pronta. Endereços antigos do Supabase continuam
 * funcionando: são convertidos aqui e copiados para a R2 no 1º acesso.
 */
const SUPABASE_PUBLIC =
  /^https:\/\/[a-z0-9]+\.supabase\.co\/storage\/v1\/object\/public\/(imagens\/[^?#]+)/;

/** Tamanhos que o servidor gera (o resto é arredondado para o mais próximo acima). */
export const IMAGE_WIDTHS = [160, 240, 360, 540, 720, 960, 1280, 1920] as const;

/** Chave na R2 ("imagens/...") de uma imagem nossa; null para links de fora. */
export function imageKey(url?: string | null): string | null {
  if (!url) return null;
  const m = SUPABASE_PUBLIC.exec(url);
  if (m) return decodeURI(m[1]);
  if (url.startsWith("/img/")) return decodeURI(url.slice(5).split(/[?#]/)[0]);
  return null;
}

/** Link da imagem na largura pedida (links de fora voltam como estão). */
export function imageSrc(
  url: string | undefined | null,
  width: number,
): string | undefined {
  if (!url) return undefined;
  const key = imageKey(url);
  if (!key) return url;
  const w =
    IMAGE_WIDTHS.find((x) => x >= width) ??
    IMAGE_WIDTHS[IMAGE_WIDTHS.length - 1];
  return `/img/${key.split("/").map(encodeURIComponent).join("/")}?w=${w}`;
}

/** srcSet com algumas larguras (o navegador escolhe pela tela). */
export function imageSrcSet(
  url: string | undefined | null,
  widths: number[],
): string | undefined {
  if (!url || !imageKey(url)) return undefined;
  return widths.map((w) => `${imageSrc(url, w)} ${w}w`).join(", ");
}

/** Link completo (para notificações e prévias de compartilhamento). */
export function absoluteImage(
  url: string | undefined | null,
  width = 540,
  site = "https://amoradramas.app",
): string | undefined {
  const src = imageSrc(url, width);
  return src?.startsWith("/") ? `${site}${src}` : src;
}
