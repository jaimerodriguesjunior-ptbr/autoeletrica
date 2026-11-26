export const BELENZIER_RETURN_CNPJ = "81554644000123";
export const BELENZIER_RETURN_CFOP = "5949";

export type BelenzierIcmsCsosn = "400" | "900";

export function isBelenzierReturnSupplier(cnpj?: string | null): boolean {
    return String(cnpj ?? "").replace(/\D/g, "") === BELENZIER_RETURN_CNPJ;
}

/** Builds only the explicitly agreed zero-ICMS group; other taxes are separate. */
export function buildBelenzierIcms(csosn: BelenzierIcmsCsosn, origin: number) {
    if (csosn !== "400" && csosn !== "900") throw new Error("Selecione CSOSN 400 ou 900.");
    if (!Number.isInteger(origin) || origin < 0 || origin > 8) throw new Error("Origem da mercadoria inválida.");
    if (csosn === "400") return { ICMSSN102: { orig: origin, CSOSN: "400" } };
    return { ICMSSN900: { orig: origin, CSOSN: "900", modBC: 3, vBC: "0.00", pICMS: "0.00", vICMS: "0.00" } };
}
