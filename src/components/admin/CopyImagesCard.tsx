"use client";

import { useState } from "react";
import { CloudUpload, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { copiarImagensParaR2 } from "@/lib/image-actions";

/** Botão "Mover capas para a Cloudflare" (copia tudo de uma vez, em lotes). */
export function CopyImagesCard() {
  const [running, setRunning] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const run = async () => {
    setRunning(true);
    setMsg("Começando…");
    let offset: number | null = 0;
    let copied = 0;
    let failed = 0;
    while (offset !== null) {
      const r = await copiarImagensParaR2(offset);
      if (!r.ok) {
        setMsg(`Parou: ${r.error}`);
        setRunning(false);
        return;
      }
      copied += r.copied;
      failed += r.failed;
      offset = r.next;
      setMsg(
        `${Math.min(r.next ?? r.total, r.total)} de ${r.total} doramas conferidos · ${copied} imagens movidas`,
      );
    }
    setMsg(
      `Pronto! ${copied} imagens movidas para a Cloudflare${failed ? ` · ${failed} não puderam ser copiadas (tente de novo mais tarde)` : ""}.`,
    );
    setRunning(false);
  };

  return (
    <section className="mb-6 rounded-2xl border border-line bg-ink-900/60 p-5">
      <div className="flex flex-wrap items-center gap-4">
        <CloudUpload className="size-6 text-brand-300" />
        <div className="min-w-0 flex-1">
          <h2 className="font-bold">Capas na Cloudflare</h2>
          <p className="text-sm text-fg-muted">
            Copia as capas e banners antigos do Supabase para a Cloudflare R2
            (envio grátis). As novas já vão direto para lá. Pode rodar quantas
            vezes quiser.
          </p>
          {msg && (
            <p className="mt-2 text-sm font-semibold text-brand-200">{msg}</p>
          )}
        </div>
        <Button onClick={run} disabled={running}>
          {running ? <Loader2 className="animate-spin" /> : <CloudUpload />}{" "}
          Mover capas
        </Button>
      </div>
    </section>
  );
}
