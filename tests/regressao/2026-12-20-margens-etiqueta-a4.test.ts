import { expect, it } from "vitest";
import { A4, TAMANHOS, posicaoUnica, type TamanhoEtiqueta } from "@/lib/etiqueta";

it("etiquetas A4 mantêm margem mínima de 8 mm em todos os tamanhos", () => {
  const tamanhos: TamanhoEtiqueta[] = ["grande", "media", "pequena"];

  for (const tamanho of tamanhos) {
    const posicao = posicaoUnica(tamanho);
    expect(posicao.x).toBeGreaterThanOrEqual(8);
    expect(posicao.y).toBeGreaterThanOrEqual(8);
    expect(A4.w - posicao.x - posicao.w).toBeGreaterThanOrEqual(8);
    expect(A4.h - posicao.y - posicao.h).toBeGreaterThanOrEqual(8);
    expect((A4.w - TAMANHOS[tamanho].w * 2) / 2).toBeGreaterThanOrEqual(8);
  }
});
