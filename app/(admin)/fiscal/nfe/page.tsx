"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import Link from "next/link";
import {
    AlertCircle,
    ArrowLeft,
    Building2,
    CheckCircle,
    ChevronLeft,
    ChevronRight,
    Copy,
    FileCheck2,
    FileText,
    Gift,
    Loader2,
    MapPin,
    Package,
    Repeat2,
    RotateCcw,
    Search,
    Send,
    ShieldCheck,
    Truck,
    UserPlus,
    Warehouse,
    MessageCircle,
} from "lucide-react";
import { useAuth } from "@/src/contexts/AuthContext";
import { isImpartsReturnSupplier } from "@/src/lib/imparts-return";
import { isBelenzierReturnSupplier } from "@/src/lib/belenzier-return";
import { createClient } from "@/src/lib/supabase";
import { auditarNFeAssistidaComIaAction } from "@/src/actions/fiscal_ai_audit";
import { emitirNFeAssistidaUiAction, emitirNFeBonificacaoDoacaoUiAction, emitirNFeDevolucaoAction, emitirNFeRemessaConsertoUiAction, emitirNFeRemessaGarantiaUiAction, emitirNFeRetornoConsertoUiAction, emitirNFeRetornoGarantiaUiAction, emitirNFeTransferenciaUiAction, emitirNFeVendaAction } from "@/src/actions/fiscal_emission_actions";
import { getEntryInvoiceWithItemsAction, getNFeInvoiceWithItemsAction, searchCloneableNFeInvoicesAction, searchProducts, type ParsedNFeItem } from "@/src/actions/fiscal_db";
import { resolveEntryInvoiceByAccessKeyWithItemsAction } from "@/src/actions/nfe_origin_lookup";
import { useBillingEmissionBlock } from "@/src/lib/useBillingEmissionBlock";

type OperationGroup = "sale" | "return" | "shipment" | "transfer" | "bonus" | "advanced";
type StepId = "operation" | "participant" | "items" | "transport" | "review";

type ClientResult = {
    id: string;
    nome: string;
    cpf_cnpj?: string | null;
    whatsapp?: string | null;
    email?: string | null;
    endereco?: any;
};

type Participant = {
    id?: string;
    nome: string;
    cpf_cnpj: string;
    inscricao_estadual: string;
    ind_ie_dest: "1" | "2" | "9";
    email: string;
    telefone: string;
    cep: string;
    logradouro: string;
    numero: string;
    bairro: string;
    cidade: string;
    uf: string;
    codigo_municipio: string;
};

type DraftItem = {
    id: string;
    codigo: string;
    descricao: string;
    ncm: string;
    cest?: string;
    unidade: string;
    quantidade: number;
    valor_unitario: number;
    origem: string;
    cfop: string;
    csosn: string;
    cbenef?: string;
    ipi_cst?: string;
    ipi_cenq?: string;
    ipi_base?: number;
    ipi_aliquota?: number;
    ipi_valor?: number;
    pis_cst?: string;
    pis_base?: number;
    pis_aliquota?: number;
    pis_valor?: number;
    cofins_cst?: string;
    cofins_base?: number;
    cofins_aliquota?: number;
    cofins_valor?: number;
};

type ProductResult = {
    id: string;
    nome: string;
    marca?: string | null;
    preco_venda?: number | null;
    ncm?: string | null;
    cfop?: string | null;
    unidade?: string | null;
};

type EntryInvoiceSummary = {
    id: string;
    numero: string | null;
    emitente_nome: string | null;
    emitente_cnpj: string | null;
    destinatario_nome?: string | null;
    destinatario_cnpj?: string | null;
    valor_total: number | null;
    data_emissao: string | null;
    chave_acesso: string | null;
    direction?: string | null;
    payload_json?: any;
};

type CloneInvoiceSummary = EntryInvoiceSummary & {
    serie?: string | number | null;
    status?: string | null;
    environment?: "production" | "homologation" | string | null;
};

type ReturnItemState = ParsedNFeItem & {
    selected: boolean;
    qtd_devolver: number;
    cfop_manual?: boolean;
};

const STEPS: { id: StepId; label: string }[] = [
    { id: "operation", label: "Operação" },
    { id: "participant", label: "Participante" },
    { id: "items", label: "Itens" },
    { id: "transport", label: "Transporte" },
    { id: "review", label: "Revisão" },
];

const OPERATIONS: {
    id: OperationGroup;
    title: string;
    subtitle: string;
    icon: typeof FileText;
    purposes: string[];
}[] = [
    {
        id: "sale",
        title: "Venda",
        subtitle: "Venda interna ou interestadual",
        icon: FileCheck2,
        purposes: ["Venda comum", "Venda para entrega futura", "Venda a ordem"],
    },
    {
        id: "return",
        title: "Devolução",
        subtitle: "Devolução de compra ou venda",
        icon: RotateCcw,
        purposes: ["Devolução de compra", "Devolução – Imparts", "Devolução – Belenzier", "Devolução de venda"],
    },
    {
        id: "shipment",
        title: "Remessa/Retorno",
        subtitle: "Garantia, conserto, demonstração ou industrialização",
        icon: Repeat2,
        purposes: [
            "Remessa para conserto",
            "Retorno de conserto",
            "Remessa em garantia",
            "Retorno de garantia",
            "Remessa para demonstração",
            "Retorno de demonstração",
            "Remessa para industrialização",
            "Retorno de industrialização",
        ],
    },
    {
        id: "transfer",
        title: "Transferência",
        subtitle: "Entre filiais ou depósitos",
        icon: Warehouse,
        purposes: ["Transferência entre filiais", "Transferência para depósito", "Retorno de depósito"],
    },
    {
        id: "bonus",
        title: "Bonificação/Doação",
        subtitle: "Bonificação, brinde ou doação",
        icon: Gift,
        purposes: ["Bonificação", "Brinde", "Doação"],
    },
    {
        id: "advanced",
        title: "Outra operação",
        subtitle: "Modo avançado com validações",
        icon: ShieldCheck,
        purposes: ["Operação avançada"],
    },
];

const emptyParticipant: Participant = {
    nome: "",
    cpf_cnpj: "",
    inscricao_estadual: "",
    ind_ie_dest: "9",
    email: "",
    telefone: "",
    cep: "",
    logradouro: "",
    numero: "",
    bairro: "",
    cidade: "",
    uf: "",
    codigo_municipio: "",
};

function digits(value: string) {
    return value.replace(/\D/g, "");
}

function isValidDoc(value: string) {
    const clean = digits(value);
    return clean.length === 11 || clean.length === 14;
}

function cnpjBase(value: string) {
    const clean = digits(value);
    if (clean.length !== 14) return "";
    return clean.slice(0, 8);
}

function normalizeAddress(raw: any) {
    return {
        cep: raw?.cep || "",
        logradouro: raw?.logradouro || raw?.rua || "",
        numero: raw?.numero || "",
        bairro: raw?.bairro || "",
        cidade: raw?.cidade || "",
        uf: String(raw?.uf || "").toUpperCase(),
        codigo_municipio: raw?.codigo_municipio || raw?.codigo_municipio_ibge || "",
    };
}

function participantFromNFeDest(dest: any): Participant {
    const end = dest?.enderDest || {};
    return {
        nome: dest?.xNome || "",
        cpf_cnpj: dest?.CNPJ || dest?.CPF || "",
        inscricao_estadual: dest?.IE || "",
        ind_ie_dest: dest?.IE ? "1" : "9",
        email: dest?.email || "",
        telefone: "",
        cep: end?.CEP || "",
        logradouro: end?.xLgr || "",
        numero: end?.nro || "",
        bairro: end?.xBairro || "",
        cidade: end?.xMun || "",
        uf: String(end?.UF || "").toUpperCase(),
        codigo_municipio: String(end?.cMun || ""),
    };
}

function participantFromNFeEmit(emit: any): Participant {
    const end = emit?.enderEmit || {};
    return {
        nome: emit?.xNome ? String(emit.xNome) : "",
        cpf_cnpj: emit?.CNPJ || emit?.CPF ? String(emit.CNPJ || emit.CPF) : "",
        inscricao_estadual: emit?.IE ? String(emit.IE) : "",
        ind_ie_dest: emit?.IE ? "1" : "9",
        email: emit?.email ? String(emit.email) : "",
        telefone: end?.fone ? String(end.fone) : "",
        cep: end?.CEP ? String(end.CEP) : "",
        logradouro: end?.xLgr ? String(end.xLgr) : "",
        numero: end?.nro ? String(end.nro) : "",
        bairro: end?.xBairro ? String(end.xBairro) : "",
        cidade: end?.xMun ? String(end.xMun) : "",
        uf: end?.UF ? String(end.UF).toUpperCase() : "",
        codigo_municipio: end?.cMun ? String(end.cMun) : "",
    };
}

function toArray<T>(value: T | T[] | undefined | null): T[] {
    if (!value) return [];
    return Array.isArray(value) ? value : [value];
}

function cloneItemFromDet(det: any): DraftItem {
    const prod = det?.prod || {};
    const icms = det?.imposto?.ICMS || {};
    const ipi = det?.imposto?.IPI || {};
    const ipiTrib = ipi?.IPITrib || {};
    const ipiNt = ipi?.IPINT || {};
    const pisOutr = det?.imposto?.PIS?.PISOutr || {};
    const cofinsOutr = det?.imposto?.COFINS?.COFINSOutr || {};
    const icmsKey = Object.keys(icms)[0] || "";
    const icmsPayload = icmsKey ? (icms[icmsKey] || {}) : {};
    return {
        id: crypto.randomUUID(),
        codigo: String(prod.cProd || ""),
        descricao: String(prod.xProd || ""),
        ncm: String(prod.NCM || ""),
        unidade: String(prod.uCom || "UN"),
        quantidade: Number(prod.qCom || 1),
        valor_unitario: Number(prod.vUnCom || 0),
        origem: String(icmsPayload.orig ?? "0"),
        cfop: String(prod.CFOP || ""),
        csosn: String(icmsPayload.CSOSN || icmsPayload.CST || "102"),
        cest: String(prod.CEST || ""),
        cbenef: String(prod.cBenef || ""),
        ipi_cst: String(ipiTrib.CST || ipiNt.CST || ""),
        ipi_cenq: String(ipi?.cEnq || ""),
        ipi_base: Number(ipiTrib.vBC || 0),
        ipi_aliquota: Number(ipiTrib.pIPI || 0),
        ipi_valor: Number(ipiTrib.vIPI || 0),
        pis_cst: String(pisOutr.CST || "99"),
        pis_base: Number(pisOutr.vBC || 0),
        pis_aliquota: Number(pisOutr.pPIS || 0),
        pis_valor: Number(pisOutr.vPIS || 0),
        cofins_cst: String(cofinsOutr.CST || "99"),
        cofins_base: Number(cofinsOutr.vBC || 0),
        cofins_aliquota: Number(cofinsOutr.pCOFINS || 0),
        cofins_valor: Number(cofinsOutr.vCOFINS || 0),
    };
}

function scaleValue(value: number | undefined, ratio: number) {
    return Number(((Number(value || 0)) * ratio).toFixed(2));
}

function cfopForAdvancedOriginItem(item: ParsedNFeItem, advancedFinNFe: "1" | "2" | "3" | "4") {
    return item.cfop || "";
}

function draftItemFromReturnItem(item: ReturnItemState, advancedFinNFe: "1" | "2" | "3" | "4"): DraftItem {
    const ratio = item.quantidade > 0 ? item.qtd_devolver / item.quantidade : 0;
    return {
        id: `${item.codigo || "origin"}-${item.ncm || "item"}-${crypto.randomUUID()}`,
        codigo: item.codigo,
        descricao: item.descricao,
        ncm: item.ncm,
        cest: item.cest || "",
        unidade: item.unidade || "UN",
        quantidade: item.qtd_devolver,
        valor_unitario: item.valor_unitario,
        origem: item.origem || "0",
        cfop: cfopForAdvancedOriginItem(item, advancedFinNFe),
        csosn: item.csosn || "102",
        cbenef: item.cbenef || "",
        ipi_cst: item.ipi_cst || "",
        ipi_cenq: item.ipi_cenq || "999",
        ipi_base: scaleValue(item.ipi_base, ratio),
        ipi_aliquota: Number(item.ipi_aliquota || 0),
        ipi_valor: scaleValue(item.ipi_valor, ratio),
        pis_cst: item.pis_cst || "99",
        pis_base: scaleValue(item.pis_base, ratio),
        pis_aliquota: Number(item.pis_aliquota || 0),
        pis_valor: scaleValue(item.pis_valor, ratio),
        cofins_cst: item.cofins_cst || "99",
        cofins_base: scaleValue(item.cofins_base, ratio),
        cofins_aliquota: Number(item.cofins_aliquota || 0),
        cofins_valor: scaleValue(item.cofins_valor, ratio),
    };
}

function money(value: number) {
    return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function getGuidedCfop(operation: OperationGroup, purpose: string, isInterstate: boolean) {
    const prefix = isInterstate ? "6" : "5";

    if (operation === "sale") return `${prefix}102`;
    if (operation === "return") return `${prefix}202`;
    if (operation === "bonus") return `${prefix}910`;

    if (operation === "shipment") {
        if (purpose === "Remessa para conserto") return `${prefix}915`;
        if (purpose === "Retorno de conserto") return `${prefix}916`;
        if (purpose === "Remessa em garantia") return `${prefix}949`;
        if (purpose === "Retorno de garantia") return `${prefix}916`;
        if (purpose === "Remessa para demonstração") return `${prefix}912`;
        if (purpose === "Retorno de demonstração") return `${prefix}913`;
        if (purpose === "Remessa para industrialização") return `${prefix}901`;
        if (purpose === "Retorno de industrialização") return `${prefix}902`;
    }

    if (operation === "transfer") {
        if (purpose === "Retorno de depósito") return `${prefix}153`;
        return `${prefix}152`;
    }

    return "";
}

function getOperationRuleStatus(operation: OperationGroup, purpose: string) {
    if (operation === "transfer") {
        return {
            title: "Transferência com emissão MVP",
            detail: "Emissão liberada para transferência entre filiais/depósitos com CFOP guiado. Cenários especiais devem ser alinhados com o contador.",
        };
    }

    if (operation === "bonus") {
        return {
            title: "Bonificação/Doação com emissão MVP",
            detail: "Emissão liberada para Bonificação, Brinde e Doação com CFOP guiado. Regras especiais permanecem sob validação contábil.",
        };
    }

    return {
            title: "Cenário ainda bloqueado para emissão",
        detail: `A finalidade "${purpose}" precisa de parametrizacao fiscal antes da transmissao.`,
    };
}

function getShipmentRuleStatus(purpose: string) {
    if (purpose.includes("garantia")) {
        return {
            title: "Remessa em garantia com emissão liberada",
            detail: "Para envio à Scherer, use CFOP 5949 dentro do estado ou 6949 fora do estado e informe a NF de origem nos dados adicionais.",
        };
    }

    if (purpose.includes("industrialização")) {
        return {
            title: "Industrializacao exige regra propria",
            detail: "A sugestão de CFOP é apenas estrutural. Antes de emitir, será necessário parametrizar retorno, insumos, cobrança e observações fiscais.",
        };
    }

    return {
        title: "Rascunho com CFOP sugerido",
        detail: "Esta finalidade ja recebe CFOP sugerido para revisao, mas continua bloqueada para transmissao ate o motor fiscal ser liberado.",
    };
}

function makeItem(): DraftItem {
    return {
        id: crypto.randomUUID(),
        codigo: "",
        descricao: "",
        ncm: "",
        unidade: "UN",
        quantidade: 1,
        valor_unitario: 0,
        origem: "0",
        cfop: "",
        csosn: "102",
        cest: "",
        cbenef: "",
        ipi_cst: "",
        ipi_cenq: "999",
        ipi_base: 0,
        ipi_aliquota: 0,
        ipi_valor: 0,
        pis_cst: "99",
        pis_base: 0,
        pis_aliquota: 0,
        pis_valor: 0,
        cofins_cst: "99",
        cofins_base: 0,
        cofins_aliquota: 0,
        cofins_valor: 0,
    };
}

function inferOperationFromClonedNFe(infNFe: any): {
    operation: OperationGroup;
    purpose: string;
    advancedNature?: string;
    advancedTpNF?: "0" | "1";
    advancedFinNFe?: "1" | "2" | "3" | "4";
} {
    const ide = infNFe?.ide || {};
    const natOp = String(ide?.natOp || "").toUpperCase();
    const tpNF = String(ide?.tpNF ?? "1") as "0" | "1";
    const finNFe = String(ide?.finNFe ?? "1") as "1" | "2" | "3" | "4";

    if (natOp.includes("DEVOL")) return { operation: "return", purpose: "Devolução de compra" };
    if (natOp.includes("TRANSFER")) {
        if (natOp.includes("RETORNO") && natOp.includes("DEPOS")) return { operation: "transfer", purpose: "Retorno de depósito" };
        if (natOp.includes("DEPOS")) return { operation: "transfer", purpose: "Transferência para depósito" };
        return { operation: "transfer", purpose: "Transferência entre filiais" };
    }
    if (natOp.includes("CONSERTO")) {
        if (natOp.includes("RETORNO")) return { operation: "shipment", purpose: "Retorno de conserto" };
        return { operation: "shipment", purpose: "Remessa para conserto" };
    }
    if (natOp.includes("GARANT")) {
        if (natOp.includes("RETORNO")) return { operation: "shipment", purpose: "Retorno de garantia" };
        return { operation: "shipment", purpose: "Remessa em garantia" };
    }
    if (natOp.includes("BONIFIC")) return { operation: "bonus", purpose: "Bonificação" };
    if (natOp.includes("BRINDE")) return { operation: "bonus", purpose: "Brinde" };
    if (natOp.includes("DOAC")) return { operation: "bonus", purpose: "Doação" };
    if (natOp.includes("VENDA")) return { operation: "sale", purpose: "Venda comum" };

    return {
        operation: "advanced",
        purpose: "Operação avançada",
        advancedNature: String(ide?.natOp || ""),
        advancedTpNF: tpNF,
        advancedFinNFe: finNFe,
    };
}

function formatAiAuditForDisplay(text: string | null) {
    if (!text) return "";
    return text
        .replace(/\s+Resumo:/g, "\nResumo:")
        .replace(/\s+Revisar:/g, "\nRevisar:")
        .replace(/\s+Problema:/g, "\nProblema:")
        .replace(/\s+Impacto:/g, "\nImpacto:")
        .replace(/\s+Solução A:/g, "\nSolução A:")
        .replace(/\s+Solução B:/g, "\nSolução B:")
        .replace(/\s+Confirmar com contador:/g, "\nConfirmar com contador:")
        .replace(/\s+Opções de ajuste:/g, "\nOpções de ajuste:")
        .replace(/\s+Ponto extra:/g, "\nPonto extra:")
        .replace(/\s+Aviso:/g, "\nAviso:")
        .trim();
}

function getTemplateDefaultCsosn(operation: OperationGroup) {
    if (operation === "sale") return "102";
    if (operation === "advanced") return "102";
    return "400";
}

function getTemplateDefaultPayment(operation: OperationGroup) {
    return operation === "sale" ? "01" : "90";
}

function getTemplateDefaultIndPres(operation: OperationGroup) {
    return operation === "sale" ? 1 : 9;
}

function getTemplateDefaultInfCpl(operation: OperationGroup, purpose: string) {
    if (operation === "sale") return "Venda";
    if (operation === "return") return "Devolução de compra referenciada.";
    if (operation === "shipment") {
        if (purpose === "Remessa para conserto") return "Remessa para conserto sem cobrança.";
        if (purpose === "Retorno de conserto") return "Retorno de conserto da mercadoria.";
        if (purpose === "Remessa em garantia") return "Remessa em garantia sem cobrança.";
        if (purpose === "Retorno de garantia") return "Retorno de garantia da mercadoria.";
        if (purpose === "Remessa para demonstração") return "Remessa para demonstração sem cobrança.";
        if (purpose === "Retorno de demonstração") return "Retorno de demonstração da mercadoria.";
        if (purpose === "Remessa para industrialização") return "Remessa para industrialização sem cobrança.";
        if (purpose === "Retorno de industrialização") return "Retorno de industrialização da mercadoria.";
    }
    if (operation === "transfer") {
        if (purpose === "Transferência entre filiais") return "Transferência entre filiais sem cobrança.";
        if (purpose === "Transferência para depósito") return "Transferência para depósito sem cobrança.";
        if (purpose === "Retorno de depósito") return "Retorno de depósito sem cobrança.";
    }
    if (operation === "bonus") {
        if (purpose === "Bonificação") return "Bonificação sem cobrança.";
        if (purpose === "Brinde") return "Remessa em brinde sem cobrança.";
        if (purpose === "Doação") return "Doação sem cobrança.";
    }
    return "";
}

function mapRegimeToCrt(regimeRaw: unknown): string {
    const regime = String(regimeRaw || "").trim();
    if (!regime) return "";
    if (regime === "1" || regime === "2" || regime === "3") return regime;

    const normalized = regime
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();

    if (normalized.includes("simples")) return "1";
    if (normalized.includes("lucro presumido")) return "3";
    if (normalized.includes("lucro real")) return "3";
    return "";
}

export default function NFeCompletaPage() {
    const { profile } = useAuth();
    const { isLoading: billingLoading, isBlocked: billingBlocked, message: billingMessage } = useBillingEmissionBlock();
    const supabase = useMemo(() => createClient(), []);

    const [step, setStep] = useState<StepId>("operation");
    const [operation, setOperation] = useState<OperationGroup>("sale");
    const [purpose, setPurpose] = useState("Venda comum");
    const [environment, setEnvironment] = useState<"homologation" | "production">("homologation");
    useEffect(() => {
        const requestedEnvironment = new URLSearchParams(window.location.search).get("env");
        if (requestedEnvironment === "production" || requestedEnvironment === "homologation") {
            setEnvironment(requestedEnvironment);
        }
    }, []);
    const [advancedNature, setAdvancedNature] = useState("");
    const [advancedTpNF, setAdvancedTpNF] = useState<"0" | "1">("1");
    const [advancedFinNFe, setAdvancedFinNFe] = useState<"1" | "2" | "3" | "4">("1");

    const [companyUf, setCompanyUf] = useState("");
    const [companyCnpjBase, setCompanyCnpjBase] = useState("");
    const [companyFiscalContext, setCompanyFiscalContext] = useState<{
        regime_tributario: string;
        crt: string;
        cnae: string;
        inscricao_estadual: string;
        inscricao_municipal: string;
    }>({
        regime_tributario: "",
        crt: "",
        cnae: "",
        inscricao_estadual: "",
        inscricao_municipal: "",
    });
    const [participantMode, setParticipantMode] = useState<"search" | "manual">("search");
    const [participantSearch, setParticipantSearch] = useState("");
    const [participantSearchLocked, setParticipantSearchLocked] = useState(false);
    const [clientResults, setClientResults] = useState<ClientResult[]>([]);
    const [searchingClients, setSearchingClients] = useState(false);
    const [savingParticipantClient, setSavingParticipantClient] = useState(false);
    const [participantClientFeedback, setParticipantClientFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);
    const [participant, setParticipant] = useState<Participant>(emptyParticipant);
    const [loadingCep, setLoadingCep] = useState(false);

    const [referencedKey, setReferencedKey] = useState("");
    const [entryInvoices, setEntryInvoices] = useState<EntryInvoiceSummary[]>([]);
    const [legacyGuaranteeInvoices, setLegacyGuaranteeInvoices] = useState<EntryInvoiceSummary[]>([]);
    const [entrySearch, setEntrySearch] = useState("");
    const [originQuickFilter, setOriginQuickFilter] = useState<"recent" | "all">("recent");
    const [originSelectorExpanded, setOriginSelectorExpanded] = useState(false);
    const [advancedOriginPanelOpen, setAdvancedOriginPanelOpen] = useState(false);
    const [loadingOriginByKey, setLoadingOriginByKey] = useState(false);
    const [originLookupMessage, setOriginLookupMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
    const [originSearchStarted, setOriginSearchStarted] = useState(false);
    const [loadingEntryInvoices, setLoadingEntryInvoices] = useState(false);
    const [selectedEntryInvoice, setSelectedEntryInvoice] = useState<EntryInvoiceSummary | null>(null);
    const [returnItems, setReturnItems] = useState<ReturnItemState[]>([]);
    const [returnZeroIcms, setReturnZeroIcms] = useState(false);
    const [returnOtherExpenses, setReturnOtherExpenses] = useState(0);
    const [impartsExpenses, setImpartsExpenses] = useState("");
    const [belenzierCsosn, setBelenzierCsosn] = useState<"" | "400" | "900">("");
    const [loadingEntryItems, setLoadingEntryItems] = useState(false);
    const [items, setItems] = useState<DraftItem[]>([makeItem()]);
    const [advancedExtraItems, setAdvancedExtraItems] = useState<DraftItem[]>([]);
    const [focusedItemId, setFocusedItemId] = useState<string | null>(null);
    const [modFrete, setModFrete] = useState("9");
    const [carrierName, setCarrierName] = useState("");
    const [carrierDoc, setCarrierDoc] = useState("");
    const [volumes, setVolumes] = useState("");
    const [indPres, setIndPres] = useState<number>(9);
    const [indIntermed, setIndIntermed] = useState<0 | 1>(0);
    const [indFinal, setIndFinal] = useState<0 | 1>(1);
    const [intermediadorCnpj, setIntermediadorCnpj] = useState("");
    const [intermediadorIdCadastro, setIntermediadorIdCadastro] = useState("");
    const [meioPagamento, setMeioPagamento] = useState("90");
    const [valorFrete, setValorFrete] = useState<number>(0);
    const [valorSeguro, setValorSeguro] = useState<number>(0);
    const [valorDesconto, setValorDesconto] = useState<number>(0);
    const [valorOutrasDespesas, setValorOutrasDespesas] = useState<number>(0);
    const [infCpl, setInfCpl] = useState("");
    const [infAdFisco, setInfAdFisco] = useState("");
    const [aiAudit, setAiAudit] = useState<string | null>(null);
    const [aiAuditStatus, setAiAuditStatus] = useState<"parece_correta" | "atencao" | "inconsistente" | null>(null);
    const [aiAuditLoading, setAiAuditLoading] = useState(false);
    const [lastAiAuditPayload, setLastAiAuditPayload] = useState<Record<string, unknown> | null>(null);
    const [advancedAuditReady, setAdvancedAuditReady] = useState(false);
    const [advancedAuditConfirmed, setAdvancedAuditConfirmed] = useState(false);
    const [emitting, setEmitting] = useState(false);
    const [cloneModalOpen, setCloneModalOpen] = useState(false);
    const [cloneSearch, setCloneSearch] = useState("");
    const [cloneStatus, setCloneStatus] = useState<"authorized" | "error" | "rejected" | "all">("authorized");
    const [cloneResults, setCloneResults] = useState<CloneInvoiceSummary[]>([]);
    const [cloneLoading, setCloneLoading] = useState(false);
    const [clonedFrom, setClonedFrom] = useState<CloneInvoiceSummary | null>(null);
    const previousTemplateRef = useRef<{ operation: OperationGroup; purpose: string } | null>(null);

    const currentOperation = OPERATIONS.find((item) => item.id === operation) || OPERATIONS[0];
    const stepIndex = STEPS.findIndex((item) => item.id === step);
    const participantUf = participant.uf.trim().toUpperCase();
    const isVendaComumMvp = operation === "sale" && purpose === "Venda comum";
    // Operações fora do escopo do MVP atual (2026-07-04) permanecem implementadas no
    // motor, mas ficam bloqueadas na UI para evitar emissão acidental fora do escopo
    // fechado (venda e devolução via "Outra operação"). Para reabrir qualquer uma,
    // trocar o flag para true após teste e registro em NUVEMLOCALFISCAL.md.
    const isRemessaConsertoMvp = false;
    const isRemessaGarantiaMvp = operation === "shipment" && purpose === "Remessa em garantia";
    const isRetornoConsertoMvp = false;
    const isRetornoGarantiaMvp = false;
    const isRetornoDepositoMvp = false;
    const isTransferenciaMvp = false;
    const isBonusMvp = false;
    const isSalePurposeUnavailable = operation === "sale" && purpose !== "Venda comum";
    const isImpartsReturn = operation === "return" && purpose === "Devolução – Imparts";
    const isBelenzierReturn = operation === "return" && purpose === "Devolução – Belenzier";
    const isReturnPurposeUnavailable = operation === "return" && purpose !== "Devolução de compra" && !isImpartsReturn && !isBelenzierReturn;
    const usesOriginItems = operation === "return" || isRetornoConsertoMvp || isRetornoGarantiaMvp || isRetornoDepositoMvp;
    // MVP de NF-e: somente venda comum; devolução e venda com parâmetros fiscais de
    // venda/devolução entram pelo caminho de "Outra operação" (advanced).
    const isEmissionSupported = isVendaComumMvp || isRemessaGarantiaMvp;
    const destinationLabel = !participantUf || !companyUf
        ? "Aguardando endereco"
        : participantUf === companyUf
            ? "Operação interna"
            : "Operação interestadual";
    const totalItems = items.reduce((sum, item) => sum + item.quantidade * item.valor_unitario, 0);
    const advancedExtraTotal = advancedExtraItems.reduce((sum, item) => sum + item.quantidade * item.valor_unitario, 0);
    const requiresReference = operation === "return" || isRetornoConsertoMvp || isRetornoGarantiaMvp || isRetornoDepositoMvp;
    const allowsAdvancedOriginReference = operation === "advanced";
    const selectedReturnItems = returnItems.filter((item) => item.selected && item.qtd_devolver > 0);
    const usesAdvancedOriginItems = operation === "advanced" && returnItems.length > 0;
    const returnTotal = selectedReturnItems.reduce((sum, item) => sum + item.qtd_devolver * item.valor_unitario, 0);
    const impartsExpensesValue = Number(impartsExpenses);
    const validImpartsExpenses = impartsExpenses.trim() !== "" && Number.isFinite(impartsExpensesValue) && impartsExpensesValue >= 0;
    const activeReturnExpenses = isBelenzierReturn ? 0 : isImpartsReturn ? (validImpartsExpenses ? impartsExpensesValue : 0) : returnOtherExpenses;
    const returnDisplayTotal = Number((selectedReturnItems.reduce((sum, item) => sum + Number((item.qtd_devolver * item.valor_unitario).toFixed(2)), 0) + Number(activeReturnExpenses || 0)).toFixed(2));
    const displayTotal = operation === "return"
        ? returnDisplayTotal
        : usesOriginItems ? returnTotal : usesAdvancedOriginItems ? totalItems + advancedExtraTotal : totalItems;
    const isReferenceSelectionPending = requiresReference && !selectedEntryInvoice;
    const shouldShowOriginSelector = (requiresReference && !isReturnPurposeUnavailable) || allowsAdvancedOriginReference;
    const participantCnpjBase = cnpjBase(participant.cpf_cnpj);
    const isTransferBetweenBranches = operation === "transfer" && purpose === "Transferência entre filiais";
    const isTransferDepositFlow = operation === "transfer" && (purpose === "Transferência para depósito" || purpose === "Retorno de depósito");
    const transferHasDifferentRoot = Boolean(companyCnpjBase && participantCnpjBase && companyCnpjBase !== participantCnpjBase);

    const buildConciseAiAuditText = (audit: Awaited<ReturnType<typeof auditarNFeAssistidaComIaAction>>) => {
        const result = audit.audit;
        if (!result) {
            return [
                "Status: Atenção.",
                "Resumo: A auditoria não retornou detalhes estruturados.",
                "Revisar: natureza, CFOP, CSOSN/CST e observações.",
            ].join("\n");
        }

        const statusLabel: Record<string, string> = {
            parece_correta: "Parece coerente",
            atencao: "Atenção",
            inconsistente: "Inconsistente",
        };

        const findings = [...(result.inconsistencias || []), ...(result.confirmar_contador || [])];
        const uniqueFindings = findings.filter((item, index, arr) => {
            const current = `${item?.titulo || ""}|${item?.detalhe || ""}|${item?.sugestao || ""}`.trim().toLowerCase();
            return arr.findIndex((candidate) => {
                const compare = `${candidate?.titulo || ""}|${candidate?.detalhe || ""}|${candidate?.sugestao || ""}`.trim().toLowerCase();
                return compare === current;
            }) === index;
        });

        const reviewLine = uniqueFindings
            .map((item) => item?.titulo?.trim())
            .filter(Boolean)
            .slice(0, 3)
            .join(" x ");

        const lines: string[] = [
            `Status: ${statusLabel[result.status] || "Atenção"}.`,
            result.resumo ? `Resumo: ${result.resumo}` : "",
            reviewLine ? `Revisar: ${reviewLine}` : "",
        ].filter(Boolean) as string[];

        if (uniqueFindings.length > 0) {
            lines.push("Opções de ajuste:");
            const uniqueSuggestions = uniqueFindings
                .map((item) => (item?.sugestao || item?.detalhe || "").trim())
                .filter(Boolean)
                .filter((text, index, arr) => arr.findIndex((candidate) => candidate.toLowerCase() === text.toLowerCase()) === index)
                .slice(0, 2);
            uniqueSuggestions.forEach((text) => lines.push(`- ${text}`));
        }

        if (result.perguntas_contador?.length) {
            lines.push("Confirmar com contador:");
            const uniqueQuestions = result.perguntas_contador
                .map((q) => String(q || "").trim())
                .filter(Boolean)
                .filter((text, index, arr) => arr.findIndex((candidate) => candidate.toLowerCase() === text.toLowerCase()) === index)
                .slice(0, 2);
            uniqueQuestions.forEach((q) => lines.push(`- ${q}`));
        }

        return lines.join("\n");
    };

    const buildWhatsAppAuditMessage = () => {
        const lines = [
            "Olá, contador. Preciso de orientação nesta NF-e assistida.",
            "",
            `Operação: ${currentOperation.title} - ${purpose}`,
            `Ambiente: ${environment === "production" ? "Produção" : "Homologação"}`,
            `Participante: ${participant.nome || "Não informado"}`,
            `Total: ${money(displayTotal)}`,
            "",
            "Auditoria automática identificou:",
            formatAiAuditForDisplay(aiAudit || "Sem detalhes da auditoria."),
        ];
        return lines.join("\n");
    };

    const sendAuditToWhatsApp = () => {
        const message = encodeURIComponent(buildWhatsAppAuditMessage());
        window.open(`https://wa.me/?text=${message}`, "_blank");
    };

    const exportAiAuditPayload = () => {
        if (!lastAiAuditPayload) return;
        const content = JSON.stringify(lastAiAuditPayload, null, 2);
        const blob = new Blob([content], { type: "application/json;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `payload_auditoria_ia_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
    };

    const copyAiAuditPayload = async () => {
        if (!lastAiAuditPayload) return;
        try {
            await navigator.clipboard.writeText(JSON.stringify(lastAiAuditPayload, null, 2));
            alert("Payload da auditoria copiado para a área de transferência.");
        } catch {
            alert("Não foi possível copiar o payload automaticamente.");
        }
    };

    useEffect(() => {
        const loadCompany = async () => {
            if (!profile?.organization_id) return;

            const { data } = await supabase
                .from("company_settings")
                .select("uf, cnpj, cpf_cnpj, regime_tributario, cnae, inscricao_estadual, inscricao_municipal")
                .eq("organization_id", profile.organization_id)
                .maybeSingle();

            setCompanyUf(String(data?.uf || "").toUpperCase());
            setCompanyCnpjBase(cnpjBase(String(data?.cnpj || data?.cpf_cnpj || "")));
            const regime = String(data?.regime_tributario || "");
            setCompanyFiscalContext({
                regime_tributario: regime,
                crt: mapRegimeToCrt(regime),
                cnae: String(data?.cnae || ""),
                inscricao_estadual: String(data?.inscricao_estadual || ""),
                inscricao_municipal: String(data?.inscricao_municipal || ""),
            });
        };

        loadCompany();
    }, [profile?.organization_id, supabase]);

    useEffect(() => {
        const op = OPERATIONS.find((item) => item.id === operation);
        setPurpose(op?.purposes[0] || "");
        setAiAudit(null);
        setAiAuditStatus(null);
        setAdvancedAuditReady(false);
        setAdvancedAuditConfirmed(false);
        if (operation !== "advanced") {
            setAdvancedNature("");
            setAdvancedTpNF("1");
            setAdvancedFinNFe("1");
        }
    }, [operation]);

    useEffect(() => {
        // Reaplica defaults fiscais do template quando troca operação/finalidade
        // para evitar herdar parâmetros incompatíveis de uma nota clonada.
        if (operation === "advanced") return;

        const previous = previousTemplateRef.current;
        const templateChanged = !previous || previous.operation !== operation || previous.purpose !== purpose;

        setMeioPagamento(getTemplateDefaultPayment(operation));
        setIndPres(getTemplateDefaultIndPres(operation));
        setIndIntermed(0);
        setIndFinal(operation === "sale" ? 1 : 0);
        setIntermediadorCnpj("");
        setIntermediadorIdCadastro("");
        if (operation !== "sale") {
            setValorFrete(0);
            setValorSeguro(0);
            setValorDesconto(0);
            setValorOutrasDespesas(0);
        }

        if (!usesOriginItems) {
            const defaultCsosn = getTemplateDefaultCsosn(operation);
            setItems((current) =>
                current.map((item) => ({
                    ...item,
                    csosn: defaultCsosn,
                }))
            );
        }

        if (templateChanged) {
            setInfCpl(getTemplateDefaultInfCpl(operation, purpose));
            setInfAdFisco("");
        }

        previousTemplateRef.current = { operation, purpose };
    }, [operation, purpose, usesOriginItems]);

    useEffect(() => {
        setSelectedEntryInvoice(null);
        setReferencedKey("");
        setReturnItems([]);
        setAdvancedExtraItems([]);
        setEntrySearch("");
        setOriginQuickFilter("recent");
        setOriginSelectorExpanded(false);
        setAdvancedOriginPanelOpen(false);
        setOriginLookupMessage(null);
        setOriginSearchStarted(false);
        setLegacyGuaranteeInvoices([]);
    }, [operation, purpose]);

    useEffect(() => {
        if (operation !== "advanced" || returnItems.length === 0) return;

        const selected = returnItems.filter((item) => item.selected && item.qtd_devolver > 0);
        setItems(selected.map((item) => draftItemFromReturnItem(item, advancedFinNFe)));

        const proportional = (field: keyof ParsedNFeItem) => Number(selected.reduce((sum, item) => {
            const ratio = item.quantidade > 0 ? item.qtd_devolver / item.quantidade : 0;
            return sum + Number(item[field] || 0) * ratio;
        }, 0).toFixed(2));

        setValorFrete(proportional("valor_frete"));
        setValorSeguro(proportional("valor_seguro"));
        setValorDesconto(proportional("valor_desconto"));
        setValorOutrasDespesas(proportional("valor_outras_despesas"));
    }, [operation, returnItems, advancedFinNFe]);

    useEffect(() => {
        if (operation !== "advanced" || returnItems.length === 0) return;

        if (advancedFinNFe === "4") {
            setReturnItems((current) => current.map((item) => {
                const currentCfop = item.cfop || "";
                if (currentCfop.startsWith("1") || currentCfop.startsWith("2")) {
                    const prefix = currentCfop.startsWith("1") ? "5" : "6";
                    return { ...item, cfop: `${prefix}202` };
                }
                return item;
            }));
        }
    }, [advancedFinNFe, operation]);

    useEffect(() => {
        if (operation !== "advanced") return;
        if (!advancedAuditReady) return;
        setAdvancedAuditReady(false);
        setAdvancedAuditConfirmed(false);
    }, [
        operation,
        environment,
        advancedNature,
        advancedTpNF,
        advancedFinNFe,
        participant,
        items,
        modFrete,
        carrierName,
        carrierDoc,
        volumes,
        infCpl,
        infAdFisco,
        referencedKey,
    ]);

    useEffect(() => {
        if (!profile?.organization_id || (!requiresReference && !allowsAdvancedOriginReference)) return;

        const loadEntryInvoices = async () => {
            setLoadingEntryInvoices(true);
            try {
                const baseQuery = supabase
                    .from("fiscal_invoices")
                    .select("id,numero,emitente_nome,emitente_cnpj,destinatario_nome,destinatario_cnpj,valor_total,data_emissao,chave_acesso,direction,payload_json")
                    .eq("organization_id", profile.organization_id)
                    .eq("tipo_documento", "NFe")
                    .order("data_emissao", { ascending: false })
                    .limit(80);

                if (operation === "return" || operation === "advanced") {
                    const { data: strictData, error: strictError } = await baseQuery.eq("direction", "entry");
                    if (strictError) {
                        console.warn("[NFe Completa] Falha ao buscar NF-e de entrada (direction=entry):", strictError.message);
                    }

                    let invoices = (strictData || []) as EntryInvoiceSummary[];

                    // Fallback para base legada onde direction pode estar nulo.
                    if (invoices.length === 0) {
                        const { data: legacyData, error: legacyError } = await supabase
                            .from("fiscal_invoices")
                            .select("id,numero,emitente_nome,emitente_cnpj,destinatario_nome,destinatario_cnpj,valor_total,data_emissao,chave_acesso,direction,payload_json")
                            .eq("organization_id", profile.organization_id)
                            .eq("tipo_documento", "NFe")
                            .is("direction", null)
                            .not("xml_content", "is", null)
                            .order("data_emissao", { ascending: false })
                            .limit(80);

                        if (legacyError) {
                            console.warn("[NFe Completa] Falha no fallback de NF-e de origem legado:", legacyError.message);
                        } else {
                            invoices = (legacyData || []) as EntryInvoiceSummary[];
                        }
                    }

                    setEntryInvoices(invoices);
                    return;
                }

                const { data, error } = await baseQuery
                    .eq("direction", "output")
                    .eq("status", "authorized")
                    .eq("environment", environment);

                if (error) {
                    console.warn("[NFe Completa] Falha ao buscar remessas autorizadas:", error.message);
                    setEntryInvoices([]);
                    return;
                }

                const invoices = (data || []).filter((invoice: any) => {
                    const natOp = String(invoice.payload_json?.infNFe?.ide?.natOp || "").toUpperCase();
                    const infCpl = String(invoice.payload_json?.infNFe?.infAdic?.infCpl || "").toUpperCase();
                    const text = `${natOp} ${infCpl}`;
                    const isRemessa = natOp.includes("REMESSA");
                    const isTransferencia = natOp.includes("TRANSFERENCIA");
                    const hasGarantia = text.includes("GARANTIA");
                    const hasConserto = text.includes("CONSERTO") || text.includes("REPARO");
                    const hasDeposito = text.includes("DEPOSITO");

                    if (isRetornoDepositoMvp) {
                        return isTransferencia && hasDeposito && !natOp.includes("RETORNO");
                    }

                    if (!isRemessa) return false;

                    if (isRetornoGarantiaMvp) {
                        return hasGarantia;
                    }
                    return hasConserto && !hasGarantia;
                });

                if (isRetornoGarantiaMvp) {
                    const legacy = (data || []).filter((invoice: any) => {
                        const natOp = String(invoice.payload_json?.infNFe?.ide?.natOp || "").toUpperCase();
                        const infCpl = String(invoice.payload_json?.infNFe?.infAdic?.infCpl || "").toUpperCase();
                        return natOp.includes("REMESSA") && natOp.includes("CONSERTO") && infCpl.includes("GARANTIA");
                    }) as EntryInvoiceSummary[];
                    setLegacyGuaranteeInvoices(legacy);
                } else {
                    setLegacyGuaranteeInvoices([]);
                }

                setEntryInvoices(invoices as EntryInvoiceSummary[]);
            } finally {
                setLoadingEntryInvoices(false);
            }
        };

        loadEntryInvoices();
    }, [operation, purpose, requiresReference, allowsAdvancedOriginReference, environment, profile?.organization_id, supabase, isRetornoConsertoMvp, isRetornoGarantiaMvp, isRetornoDepositoMvp]);

    useEffect(() => {
        if (!profile?.organization_id || participantSearchLocked || participantSearch.trim().length < 2) {
            setClientResults([]);
            return;
        }

        let cancelled = false;

        const run = async () => {
            setSearchingClients(true);
            const term = participantSearch.trim();

            const { data } = await supabase
                .from("clients")
                .select("id,nome,cpf_cnpj,whatsapp,email,endereco")
                .eq("organization_id", profile.organization_id)
                .or(`nome.ilike.%${term}%,cpf_cnpj.ilike.%${term}%,whatsapp.ilike.%${term}%`)
                .limit(8);

            if (!cancelled) {
                setClientResults((data || []) as ClientResult[]);
                setSearchingClients(false);
            }
        };

        const timeout = setTimeout(run, 250);
        return () => {
            cancelled = true;
            clearTimeout(timeout);
        };
    }, [participantSearch, profile?.organization_id, supabase]);

    useEffect(() => {
        if (!cloneModalOpen || !profile?.organization_id) return;

        let cancelled = false;
        const run = async () => {
            setCloneLoading(true);
            try {
                const organizationId = profile.organization_id as string;
                const data = await searchCloneableNFeInvoicesAction({
                    organizationId,
                    environment,
                    query: cloneSearch,
                    status: cloneStatus,
                });
                if (!cancelled) {
                    setCloneResults((data || []) as CloneInvoiceSummary[]);
                }
            } finally {
                if (!cancelled) setCloneLoading(false);
            }
        };

        const timeout = setTimeout(run, 220);
        return () => {
            cancelled = true;
            clearTimeout(timeout);
        };
    }, [cloneModalOpen, cloneSearch, cloneStatus, environment, profile?.organization_id]);

    const suggestedCfop = useMemo(() => {
        const isInterstate = participantUf && companyUf && participantUf !== companyUf;
        return getGuidedCfop(operation, purpose, Boolean(isInterstate));
    }, [operation, purpose, participantUf, companyUf]);

    useEffect(() => {
        if (operation === "advanced") return;
        setItems((current) => current.map((item) => ({ ...item, cfop: suggestedCfop })));
    }, [suggestedCfop, operation]);

    const filteredEntryInvoices = useMemo(() => {
        const term = entrySearch.trim().toLowerCase();
        const base = originQuickFilter === "recent"
            ? entryInvoices.slice(0, 10)
            : entryInvoices;

        if (!term) return base;

        return base.filter((invoice) => {
            return [
                invoice.numero || "",
                invoice.emitente_nome || "",
                invoice.emitente_cnpj || "",
                invoice.destinatario_nome || "",
                invoice.destinatario_cnpj || "",
                invoice.chave_acesso || "",
            ].join(" ").toLowerCase().includes(term);
        });
    }, [entryInvoices, entrySearch, originQuickFilter]);

    const filteredLegacyGuaranteeInvoices = useMemo(() => {
        const term = entrySearch.trim().toLowerCase();
        const base = originQuickFilter === "recent"
            ? legacyGuaranteeInvoices.slice(0, 10)
            : legacyGuaranteeInvoices;

        if (!term) return base;

        return base.filter((invoice) => {
            return [
                invoice.numero || "",
                invoice.emitente_nome || "",
                invoice.emitente_cnpj || "",
                invoice.destinatario_nome || "",
                invoice.destinatario_cnpj || "",
                invoice.chave_acesso || "",
            ].join(" ").toLowerCase().includes(term);
        });
    }, [legacyGuaranteeInvoices, entrySearch, originQuickFilter]);

    const pending = useMemo(() => {
        const issues: string[] = [];

        if (!operation) issues.push("Escolha o tipo de operação.");
        if (!purpose) issues.push("Escolha a finalidade específica.");
        if (operation === "advanced") {
            if (!advancedNature.trim()) issues.push("Informe a natureza da operação no modo assistido.");
            if (![ "0", "1" ].includes(advancedTpNF)) issues.push("Tipo da NF-e inválido no modo assistido.");
            if (![ "1", "2", "3", "4" ].includes(advancedFinNFe)) issues.push("Finalidade da NF-e inválida no modo assistido.");
        }
        if (!isEmissionSupported && operation !== "return") {
            issues.push("Emissão real indisponível para a combinação atual de operação/finalidade.");
        }
        if (operation === "return") {
            if (isReturnPurposeUnavailable) issues.push("Escolha uma finalidade de devolução disponível.");
            if (isImpartsReturn && selectedEntryInvoice && !isImpartsReturnSupplier(selectedEntryInvoice.emitente_cnpj)) issues.push("Selecione uma NF-e da Imparts, CNPJ 06.151.722/0004-76.");
            if (isImpartsReturn && !validImpartsExpenses) issues.push("Informe o valor de outras despesas orientado pela Imparts, inclusive zero quando aplicável.");
            if (isBelenzierReturn && selectedEntryInvoice && !isBelenzierReturnSupplier(selectedEntryInvoice.emitente_cnpj)) issues.push("Selecione uma NF-e da Belenzier, CNPJ 81.554.644/0001-23.");
            if (isBelenzierReturn && !belenzierCsosn) issues.push("Selecione o CSOSN 400 ou 900 para a Belenzier.");
            if (!selectedEntryInvoice) issues.push("Selecione uma NF-e de entrada importada para devolução.");
            if (digits(referencedKey).length !== 44) issues.push("A nota de origem precisa ter chave de acesso válida.");
            if (selectedReturnItems.length === 0) issues.push("Selecione ao menos um item da nota de origem para devolver.");
        }
        if (isRetornoConsertoMvp || isRetornoGarantiaMvp) {
            if (!selectedEntryInvoice) issues.push(`Selecione uma NF-e de remessa para ${isRetornoGarantiaMvp ? "garantia" : "conserto"} autorizada.`);
            if (digits(referencedKey).length !== 44) issues.push("A remessa de origem precisa ter chave de acesso válida.");
            if (selectedReturnItems.length === 0) issues.push("Selecione ao menos um item da remessa para retornar.");
        }
        if (isRetornoDepositoMvp) {
            if (!selectedEntryInvoice) issues.push("Selecione uma NF-e de transferência para depósito autorizada.");
            if (digits(referencedKey).length !== 44) issues.push("A transferência de origem precisa ter chave de acesso válida.");
            if (selectedReturnItems.length === 0) issues.push("Selecione ao menos um item da transferência para retornar.");
        }
        if (operation !== "return") {
            if (!participant.nome.trim()) issues.push("Informe ou selecione o participante.");
            if (!isValidDoc(participant.cpf_cnpj)) issues.push("Informe CPF/CNPJ válido do participante.");
            if (!participant.logradouro || !participant.numero || !participant.bairro || !participant.cidade || !participant.uf || !participant.cep || !participant.codigo_municipio) {
                issues.push("Complete o endereco do participante.");
            }
            if (!isRetornoConsertoMvp && !isRetornoGarantiaMvp && !isRetornoDepositoMvp) {
                const allItems = (operation === "advanced" && returnItems.length > 0)
                    ? [...items, ...advancedExtraItems]
                    : items;
                if (allItems.length === 0) issues.push("Adicione ao menos um item.");
                allItems.forEach((item, index) => {
                    if (!item.descricao.trim()) issues.push(`Item ${index + 1}: informe a descrição.`);
                    if (!/^\d{8}$/.test(digits(item.ncm))) issues.push(`Item ${index + 1}: informe NCM válido.`);
                    if (!item.cfop || digits(item.cfop).length !== 4) issues.push(`Item ${index + 1}: CFOP pendente.`);
                    if (item.quantidade <= 0) issues.push(`Item ${index + 1}: quantidade deve ser maior que zero.`);
                    if (item.valor_unitario < 0) issues.push(`Item ${index + 1}: valor unitário inválido.`);
                });
            }
        }

        if (modFrete !== "9" && (!carrierName.trim() || !isValidDoc(carrierDoc))) {
            issues.push("Informe transportadora com CPF/CNPJ valido ou use frete sem transporte.");
        }
        if (modFrete === "9" && Number(valorFrete || 0) > 0) {
            issues.push("Frete sem transporte (modFrete 9) não pode ter valor de frete maior que zero.");
        }
        if (Number(valorFrete || 0) < 0) {
            issues.push("Valor de frete inválido.");
        }
        if (Number(valorSeguro || 0) < 0) {
            issues.push("Valor de seguro inválido.");
        }
        if (Number(valorDesconto || 0) < 0) {
            issues.push("Valor de desconto inválido.");
        }
        if (Number(valorOutrasDespesas || 0) < 0) {
            issues.push("Valor de outras despesas inválido.");
        }
        if (Number(valorDesconto || 0) > Number(totalItems || 0)) {
            issues.push("Valor de desconto não pode ser maior que o total dos itens.");
        }
        if (operation === "advanced") {
            if (referencedKey.trim() && digits(referencedKey).length !== 44) {
                issues.push("A chave da NF-e referenciada precisa ter 44 dígitos.");
            }
            if (indIntermed === 1 && digits(intermediadorCnpj).length !== 14) {
                issues.push("Com intermediário ativo, informe CNPJ válido do intermediador.");
            }
            if (indIntermed === 0 && (digits(intermediadorCnpj).length > 0 || intermediadorIdCadastro.trim().length > 0)) {
                issues.push("Há dados de intermediador preenchidos, mas a operação está marcada como sem intermediário.");
            }
            if (!meioPagamento) {
                issues.push("Informe a forma de pagamento no modo assistido.");
            }
            const naturezaNormalized = advancedNature.trim().toLowerCase();
            const isVendaSaida = advancedTpNF === "1" && naturezaNormalized.includes("venda");
            if (isVendaSaida && indPres === 0) {
                issues.push("Para venda de saída, o tipo da compra (indPres) não pode ser 0. Use 1 (presencial) ou 2/9 (não presencial).");
            }
        }

        if (isTransferBetweenBranches && transferHasDifferentRoot) {
            issues.push("Transferência entre filiais exige destinatário com a mesma raiz de CNPJ da empresa emitente.");
        }

        return issues;
    }, [operation, purpose, isEmissionSupported, isRetornoConsertoMvp, isRetornoGarantiaMvp, isRetornoDepositoMvp, selectedEntryInvoice, referencedKey, selectedReturnItems.length, returnItems.length, participant, items, advancedExtraItems, modFrete, carrierName, carrierDoc, isTransferBetweenBranches, transferHasDifferentRoot, advancedNature, advancedTpNF, advancedFinNFe, indPres, indIntermed, intermediadorCnpj, intermediadorIdCadastro, meioPagamento, valorFrete, valorSeguro, valorDesconto, valorOutrasDespesas, totalItems, isReturnPurposeUnavailable, isImpartsReturn, validImpartsExpenses, isBelenzierReturn, belenzierCsosn]);

    const stepHasPending = (id: StepId) => {
        if (id === "operation") return !operation || !purpose || (requiresReference && (!selectedEntryInvoice || digits(referencedKey).length !== 44));
        if (id === "participant") return operation !== "return" && (!participant.nome || !isValidDoc(participant.cpf_cnpj) || !participant.uf || !participant.codigo_municipio);
        if (id === "items") {
            if (usesOriginItems) return selectedReturnItems.length === 0;
            const allItems = usesAdvancedOriginItems ? [...items, ...advancedExtraItems] : items;
            return allItems.length === 0 || allItems.some((item) => !item.descricao || !/^\d{8}$/.test(digits(item.ncm)) || !item.cfop);
        }
        if (id === "transport") {
            const naturezaNormalized = advancedNature.trim().toLowerCase();
            const isVendaSaida = operation === "advanced" && advancedTpNF === "1" && naturezaNormalized.includes("venda");
            const hasFreteIssue = (modFrete !== "9" && (!carrierName || !isValidDoc(carrierDoc)))
                || (modFrete === "9" && Number(valorFrete || 0) > 0);
            const hasAdvancedTransportFiscalIssue = operation === "advanced" && (
                (indIntermed === 1 && digits(intermediadorCnpj).length !== 14)
                || (indIntermed === 0 && (digits(intermediadorCnpj).length > 0 || intermediadorIdCadastro.trim().length > 0))
                || !meioPagamento
                || (isVendaSaida && indPres === 0)
            );
            return hasFreteIssue || hasAdvancedTransportFiscalIssue;
        }
        return pending.length > 0;
    };

    const goNext = () => {
        const next = STEPS[stepIndex + 1];
        if (next) setStep(next.id);
    };

    const goBack = () => {
        const prev = STEPS[stepIndex - 1];
        if (prev) setStep(prev.id);
    };

    const selectClient = (client: ClientResult) => {
        const address = normalizeAddress(client.endereco || {});
        setParticipant({
            id: client.id,
            nome: client.nome || "",
            cpf_cnpj: client.cpf_cnpj || "",
            inscricao_estadual: client.endereco?.inscricao_estadual || client.endereco?.ie || "",
            ind_ie_dest: client.endereco?.inscricao_estadual || client.endereco?.ie ? "1" : "9",
            email: client.email || "",
            telefone: client.whatsapp || "",
            ...address,
        });
        setParticipantSearch(client.nome);
        setParticipantSearchLocked(true);
        setClientResults([]);
    };

    const selectEntryInvoice = async (invoice: EntryInvoiceSummary) => {
        setSelectedEntryInvoice(invoice);
        setReferencedKey(invoice.chave_acesso || "");
        setOriginSelectorExpanded(false);
        setReturnZeroIcms(false);
        setReturnOtherExpenses(0);
        setImpartsExpenses("");

        setLoadingEntryItems(true);

        try {
            const data = operation === "return"
                ? await getEntryInvoiceWithItemsAction(invoice.id)
                : await getNFeInvoiceWithItemsAction(invoice.id);
            if (!data) {
                alert("Não foi possível carregar a NF-e de origem selecionada.");
                setReturnItems([]);
                return;
            }

            const parsedInfNFe = (data as any).parsedInfNFe;

            // Para retorno de conserto/garantia/depósito: usa destinatário da nota de saída
            if (isRetornoConsertoMvp || isRetornoGarantiaMvp || isRetornoDepositoMvp) {
                const dest = parsedInfNFe?.dest ?? data.invoice?.payload_json?.infNFe?.dest;
                if (dest) {
                    setParticipant(participantFromNFeDest(dest));
                    setParticipantMode("manual");
                }
            } else {
                // Para devolução e outra operação (advanced): usa emitente da nota de entrada
                const emit = parsedInfNFe?.emit ?? data.invoice?.payload_json?.infNFe?.emit;
                if (emit?.xNome) {
                    setParticipant(participantFromNFeEmit(emit));
                    setParticipantMode("manual");
                }
            }

            setReturnItems(data.items.map((item) => {
                let initialCfop = item.cfop || "";
                if (operation === "advanced" && advancedFinNFe === "4") {
                    if (initialCfop.startsWith("1") || initialCfop.startsWith("5")) {
                        initialCfop = "5202";
                    } else if (initialCfop.startsWith("2") || initialCfop.startsWith("6")) {
                        initialCfop = "6202";
                    }
                }
                return {
                    ...item,
                    selected: true,
                    qtd_devolver: item.quantidade,
                    cfop: initialCfop,
                    cfop_manual: false,
                };
            }));
        } catch (error: any) {
            alert(error.message || "Erro ao carregar itens da NF-e de origem.");
            setReturnItems([]);
        } finally {
            setLoadingEntryItems(false);
        }
    };

    const handleLoadOriginByKey = async () => {
        const cleanKey = digits(referencedKey);
        if (cleanKey.length !== 44) {
            setOriginLookupMessage({ type: "error", text: "Informe a chave de acesso com 44 dígitos." });
            return;
        }

        setLoadingOriginByKey(true);
        setOriginLookupMessage(null);
        setLoadingEntryItems(true);
        setReturnZeroIcms(false);
        setReturnOtherExpenses(0);
        setImpartsExpenses("");
        try {
            const result = await resolveEntryInvoiceByAccessKeyWithItemsAction(cleanKey);
            if (!result.success) {
                throw new Error(result.error || "Não foi possível carregar a NF-e de origem.");
            }

            setReferencedKey(cleanKey);
            setSelectedEntryInvoice(result.invoice as EntryInvoiceSummary);
            setReturnItems((result.items || []).map((item: ParsedNFeItem) => {
                let initialCfop = item.cfop || "";
                if (operation === "advanced" && advancedFinNFe === "4") {
                    if (initialCfop.startsWith("1") || initialCfop.startsWith("5")) {
                        initialCfop = "5202";
                    } else if (initialCfop.startsWith("2") || initialCfop.startsWith("6")) {
                        initialCfop = "6202";
                    }
                }
                return {
                    ...item,
                    selected: true,
                    qtd_devolver: item.quantidade,
                    cfop: initialCfop,
                    cfop_manual: false,
                };
            }));

            const originParticipant = result.originParticipant;
            if (originParticipant?.nome && originParticipant?.cpf_cnpj) {
                setParticipant((current) => ({
                    ...current,
                    ...originParticipant,
                    ind_ie_dest: (originParticipant.ind_ie_dest || current.ind_ie_dest) as "1" | "2" | "9",
                }));
                setParticipantMode("manual");
            }

            if (!infCpl.trim()) {
                setInfCpl(`NF-e referenciada pela chave ${cleanKey}. Operação preenchida conforme XML de origem e orientação do contador.`);
            }

            setOriginLookupMessage({
                type: "success",
                text: `XML carregado. ${result.items?.length || 0} produto(s) disponível(is) para seleção.`,
            });
            setStep("items");
        } catch (error: any) {
            setOriginLookupMessage({ type: "error", text: error.message || "Erro ao buscar XML da nota de origem." });
        } finally {
            setLoadingEntryItems(false);
            setLoadingOriginByKey(false);
        }
    };

    const updateReturnQty = (index: number, value: string) => {
        const quantity = Number(value) || 0;
        setReturnItems((current) => current.map((item, itemIndex) => (
            itemIndex === index
                ? { ...item, qtd_devolver: Math.min(Math.max(0, quantity), item.quantidade) }
                : item
        )));
    };

    const updateReturnCfop = (index: number, cfop: string) => {
        setReturnItems((current) => current.map((item, itemIndex) => (
            itemIndex === index ? { ...item, cfop, cfop_manual: true } : item
        )));
    };

    const applySupplierReturnInstructions = () => {
        const sourceInvoiceNumber = String(selectedEntryInvoice?.numero || "519243").trim();
        setReturnItems((current) => current.map((item) => ({
            ...item,
            cfop: "5411",
            cfop_manual: true,
        })));
        setReturnZeroIcms(true);
        setReturnOtherExpenses(19.29);
        setInfCpl([
            "BASE ICMS 120,15",
            "VALOR ICMS 14,42",
            "BASE ICMS ST 172,89",
            "VALOR ST 19,29",
            `DEVOLUÇÃO SOBRE NF ${sourceInvoiceNumber}`,
        ].join(" | "));
    };

    const updateAdvancedExtraItem = (id: string, patch: Partial<DraftItem>) => {
        setAdvancedExtraItems((current) => current.map((item) => item.id === id ? { ...item, ...patch } : item));
    };

    const toggleReturnItem = (index: number) => {
        setReturnItems((current) => current.map((item, itemIndex) => (
            itemIndex === index ? { ...item, selected: !item.selected } : item
        )));
    };

    const buscaCepParticipante = async () => {
        const clean = digits(participant.cep);
        if (clean.length !== 8) return;

        setLoadingCep(true);
        try {
            const response = await fetch(`/api/cep?cep=${clean}`);
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || "CEP nao encontrado.");

            setParticipant((current) => ({
                ...current,
                cep: data.cep || current.cep,
                logradouro: data.logradouro || "",
                bairro: data.bairro || "",
                cidade: data.cidade || "",
                uf: String(data.uf || "").toUpperCase(),
                codigo_municipio: data.codigo_municipio || "",
            }));
        } catch (error: any) {
            alert(error.message || "Erro ao buscar CEP.");
        } finally {
            setLoadingCep(false);
        }
    };

    const updateItem = (id: string, patch: Partial<DraftItem>) => {
        setItems((current) => current.map((item) => item.id === id ? { ...item, ...patch } : item));
    };

    const handleSaveParticipantClient = async () => {
        if (!profile?.organization_id) {
            alert("Organizacao nao identificada. Recarregue a pagina e tente novamente.");
            return;
        }
        if (!participant.nome.trim()) {
            alert("Informe ao menos o nome do participante para salvar.");
            return;
        }
        if (!isValidDoc(participant.cpf_cnpj)) {
            alert("Informe CPF/CNPJ valido antes de salvar o cliente.");
            return;
        }

        const cleanDoc = digits(participant.cpf_cnpj);
        setSavingParticipantClient(true);
        try {
            const { data: existing, error: existingError } = await supabase
                .from("clients")
                .select("id")
                .eq("organization_id", profile.organization_id)
                .eq("cpf_cnpj", cleanDoc)
                .maybeSingle();

            if (existingError) throw existingError;
            if (existing?.id) {
                setParticipantClientFeedback({ type: "error", message: "Ja existe um cliente com este CPF/CNPJ." });
                return;
            }

            const { error } = await supabase
                .from("clients")
                .insert({
                    organization_id: profile.organization_id,
                    nome: participant.nome.trim(),
                    cpf_cnpj: cleanDoc,
                    whatsapp: participant.telefone?.trim() || null,
                    email: participant.email?.trim() || null,
                    endereco: {
                        cep: participant.cep || "",
                        rua: participant.logradouro || "",
                        logradouro: participant.logradouro || "",
                        numero: participant.numero || "",
                        bairro: participant.bairro || "",
                        cidade: participant.cidade || "",
                        uf: participant.uf || "",
                        codigo_municipio: participant.codigo_municipio || "",
                        inscricao_estadual: participant.inscricao_estadual || "",
                    },
                    public_token: crypto.randomUUID().replace(/-/g, ""),
                });

            if (error) throw error;
            setParticipantClientFeedback({ type: "success", message: "Cliente salvo com sucesso." });
            setParticipantMode("search");
            setParticipantSearch(participant.nome.trim());
            setParticipantSearchLocked(false);
        } catch (error: any) {
            setParticipantClientFeedback({ type: "error", message: error?.message || "Erro ao salvar cliente." });
        } finally {
            setSavingParticipantClient(false);
            setTimeout(() => setParticipantClientFeedback(null), 3500);
        }
    };

    const selectProductForItem = (itemId: string, product: ProductResult) => {
        const patch = {
            codigo: product.id,
            descricao: product.nome || "",
            ncm: product.ncm || "",
            unidade: product.unidade || "UN",
            valor_unitario: Number(product.preco_venda || 0),
            cfop: operation === "advanced" ? (product.cfop || "") : suggestedCfop,
        };
        if (advancedExtraItems.some((i) => i.id === itemId)) {
            updateAdvancedExtraItem(itemId, patch);
        } else {
            updateItem(itemId, patch);
        }
        setFocusedItemId(null);
    };

    const collectTemplateOverrideWarnings = () => {
        const warnings: string[] = [];
        const defaultCsosn = "102";

        if (operation === "advanced" || operation === "return") return warnings;

        items.forEach((item, index) => {
            if (item.cfop && suggestedCfop && item.cfop !== suggestedCfop) {
                warnings.push(`Item ${index + 1}: CFOP alterado para ${item.cfop} (sugerido ${suggestedCfop}).`);
            }
            if ((item.origem || "0") !== "0") {
                warnings.push(`Item ${index + 1}: origem alterada para ${item.origem}.`);
            }
            if (isVendaComumMvp && (item.csosn || defaultCsosn) !== defaultCsosn) {
                warnings.push(`Item ${index + 1}: CSOSN/CST alterado para ${item.csosn}.`);
            }
        });

        if (modFrete !== "9") {
            warnings.push(`Modalidade de frete alterada para ${modFrete}.`);
        }

        return warnings;
    };

    const runAutoAiAuditForAdvanced = async () => {
        setAiAuditLoading(true);
        setAdvancedAuditReady(false);
        setAdvancedAuditConfirmed(false);
        setAiAuditStatus(null);
        setAiAudit("Contador virtual analisando a nota...");
        try {
            const allItems = [...items, ...advancedExtraItems];
            const allItemsTotal = Number((totalItems + advancedExtraTotal).toFixed(2));
            const payload = {
            ambiente: environment,
            operacao: operation,
            natureza: advancedNature,
            tipo_nfe: advancedTpNF,
            finalidade_nfe: advancedFinNFe,
            classificacao_destino: destinationLabel,
            participante: participant,
            itens: allItems.map((item) => ({
                codigo: item.codigo,
                descricao: item.descricao,
                ncm: item.ncm,
                cfop: item.cfop,
                origem: item.origem,
                csosn: item.csosn,
                ipi_cst: item.ipi_cst,
                ipi_aliquota: item.ipi_aliquota,
                ipi_base: item.ipi_base,
                pis_cst: item.pis_cst,
                pis_aliquota: item.pis_aliquota,
                cofins_cst: item.cofins_cst,
                cofins_aliquota: item.cofins_aliquota,
                quantidade: item.quantidade,
                valor_unitario: item.valor_unitario,
                valor_total: Number((item.quantidade * item.valor_unitario).toFixed(2)),
            })),
            transporte: {
                modFrete,
                carrierName,
                carrierDoc,
                volumes,
            },
            campos_tecnicos: {
                suggestedCfop,
                purpose,
                chave_nfe_referenciada: referencedKey ? digits(referencedKey) : "",
                operacao_fiscal: {
                    ind_pres: indPres,
                    ind_intermed: indIntermed,
                    ind_final: indFinal,
                    meio_pagamento: meioPagamento,
                    intermediador: indIntermed === 1
                        ? {
                            cnpj: digits(intermediadorCnpj),
                            id_cadastro: intermediadorIdCadastro || undefined,
                        }
                        : undefined,
                    totais_acessorios: {
                        valor_frete: Number(valorFrete || 0),
                        valor_seguro: Number(valorSeguro || 0),
                        valor_desconto: Number(valorDesconto || 0),
                        valor_outras_despesas: Number(valorOutrasDespesas || 0),
                    },
                },
                company_fiscal_context: {
                    ...companyFiscalContext,
                    uf_emitente: companyUf,
                    cnpj_base_emitente: companyCnpjBase,
                },
            },
            observacoes: {
                infCpl,
                infAdFisco,
            },
            total: allItemsTotal,
        };

            setLastAiAuditPayload(payload);

            const audit = await auditarNFeAssistidaComIaAction(payload);
            if (!audit.success) {
                setAiAudit(`Falha ao auditar com IA: ${audit.error || "erro desconhecido"}`);
                setAiAuditStatus("atencao");
                return { ok: true, severe: false };
            }

            setAiAudit(buildConciseAiAuditText(audit));
            const auditStatus = audit.audit?.status;
            setAiAuditStatus(
                auditStatus === "parece_correta" || auditStatus === "atencao" || auditStatus === "inconsistente"
                    ? auditStatus
                    : "atencao"
            );
            setAdvancedAuditReady(true);

            return { ok: true, severe: false };
        } catch (error) {
            setAiAudit(`Falha ao auditar com IA: ${error instanceof Error ? error.message : "erro desconhecido"}`);
            setAiAuditStatus("atencao");
            return { ok: true, severe: false };
        } finally {
            setAiAuditLoading(false);
        }
    };

    const applyCloneInvoice = async (invoice: CloneInvoiceSummary) => {
        const data = await getNFeInvoiceWithItemsAction(invoice.id);
        if (!data?.invoice?.payload_json?.infNFe) {
            alert("N?o foi poss?vel ler os dados da NF-e selecionada para clonagem.");
            return;
        }

        const infNFe = data.invoice.payload_json.infNFe;
        const dest = infNFe.dest || {};
        const detList = toArray<any>(infNFe.det);
        const inferred = inferOperationFromClonedNFe(infNFe);

        setOperation(inferred.operation);
        setPurpose(inferred.purpose);
        if (inferred.operation === "advanced") {
            setAdvancedNature(inferred.advancedNature || "");
            setAdvancedTpNF(inferred.advancedTpNF || "1");
            setAdvancedFinNFe(inferred.advancedFinNFe || "1");
        }
        setParticipant(participantFromNFeDest(dest));
        setParticipantMode("manual");
        setItems(detList.length > 0 ? detList.map((det) => cloneItemFromDet(det)) : [makeItem()]);
        setModFrete(String(infNFe?.transp?.modFrete ?? "9"));
        setInfCpl(String(infNFe?.infAdic?.infCpl || ""));
        setInfAdFisco(String(infNFe?.infAdic?.infAdFisco || ""));
        setIndPres(Number(infNFe?.ide?.indPres ?? 9));
        setIndIntermed(Number(infNFe?.ide?.indIntermed ?? 0) as 0 | 1);
        setIndFinal(Number(infNFe?.ide?.indFinal ?? 1) as 0 | 1);
        setMeioPagamento(String(infNFe?.pag?.detPag?.[0]?.tPag || "90"));
        setIntermediadorCnpj(String(infNFe?.infIntermed?.CNPJ || ""));
        setIntermediadorIdCadastro(String(infNFe?.infIntermed?.idCadIntTran || ""));
        setValorFrete(Number(infNFe?.total?.ICMSTot?.vFrete || 0));
        setValorSeguro(Number(infNFe?.total?.ICMSTot?.vSeg || 0));
        setValorDesconto(Number(infNFe?.total?.ICMSTot?.vDesc || 0));
        setValorOutrasDespesas(Number(infNFe?.total?.ICMSTot?.vOutro || 0));
        setAiAudit(null);
        setAiAuditStatus(null);
        setClonedFrom(invoice);
        setStep("review");
        setCloneModalOpen(false);
    };

    const handleEmitirVendaComum = async () => {
        if (!profile?.organization_id) {
            alert("Organizacao nao encontrada. Recarregue a pagina e tente novamente.");
            return;
        }

        if (!isVendaComumMvp) {
            alert("Nesta etapa, a emissão real da tela completa está liberada apenas para Venda comum.");
            return;
        }

        if (pending.length > 0) {
            alert(`Corrija as pendencias antes de emitir:\n${pending.join("\n")}`);
            return;
        }

        const confirmMessage =
            `Emitir NF-e de Venda comum em ${environment === "production" ? "PRODUÇÃO" : "HOMOLOGAÇÃO"}?\n\n` +
            `Destinatário: ${participant.nome}\n` +
            `Itens: ${items.length}\n` +
            `Total: ${money(totalItems)}`;

        if (!confirm(confirmMessage)) return;

        setEmitting(true);
        try {
            const result = await emitirNFeVendaAction({
                organization_id: profile.organization_id,
                cliente: {
                    nome: participant.nome,
                    cpf_cnpj: participant.cpf_cnpj,
                    email: participant.email || undefined,
                    telefone: participant.telefone || undefined,
                    endereco: {
                        cep: participant.cep,
                        logradouro: participant.logradouro,
                        numero: participant.numero,
                        bairro: participant.bairro,
                        cidade: participant.cidade,
                        uf: participant.uf,
                        codigo_municipio: participant.codigo_municipio,
                        inscricao_estadual: participant.inscricao_estadual,
                        ind_ie_dest: participant.ind_ie_dest,
                    },
                },
                itens: items.map((item, index) => ({
                    codigo: item.codigo || `ITEM-${index + 1}`,
                    descricao: item.descricao,
                    ncm: digits(item.ncm),
                    cfop: item.cfop,
                    unidade: item.unidade || "UN",
                    quantidade: item.quantidade,
                    valor_unitario: item.valor_unitario,
                    valor_total: Number((item.quantidade * item.valor_unitario).toFixed(2)),
                })),
                valor_total: Number(totalItems.toFixed(2)),
                meio_pagamento: "01",
                environment,
                tipo_documento: "NFe",
            });

            if (result.success) {
                alert(result.message || "NF-e enviada para processamento.");
                window.location.href = `/fiscal?env=${environment}`;
            } else {
                alert(`Erro ao emitir NF-e:\n${result.error || "Erro desconhecido"}`);
            }
        } catch (error: any) {
            alert(`Erro ao emitir NF-e:\n${error.message || "Erro desconhecido"}`);
        } finally {
            setEmitting(false);
        }
    };

    const handleEmitirDevolucao = async () => {
        if (!profile?.organization_id) {
            alert("Organizacao nao encontrada. Recarregue a pagina e tente novamente.");
            return;
        }

        if (isReturnPurposeUnavailable) {
            alert("Nesta etapa, a emissão real de devolução está liberada apenas para Devolução de compra com NF-e de entrada importada.");
            return;
        }

        if (!selectedEntryInvoice) {
            alert("Selecione uma NF-e de entrada para devolução.");
            return;
        }

        if (isImpartsReturn && (!isImpartsReturnSupplier(selectedEntryInvoice.emitente_cnpj) || !validImpartsExpenses)) {
            alert("Selecione uma nota da Imparts e informe o valor de outras despesas.");
            return;
        }
        if (isBelenzierReturn && (!isBelenzierReturnSupplier(selectedEntryInvoice.emitente_cnpj) || !belenzierCsosn)) {
            alert("Selecione uma nota da Belenzier e o CSOSN orientado pelo contador.");
            return;
        }

        if (selectedReturnItems.length === 0) {
            alert("Selecione ao menos um item para devolver.");
            return;
        }

        const confirmMessage =
            `Emitir NF-e de Devolução em ${environment === "production" ? "PRODUÇÃO" : "HOMOLOGAÇÃO"}?\n\n` +
            `Fornecedor: ${selectedEntryInvoice.emitente_nome || "-"}\n` +
            `Itens: ${selectedReturnItems.length}\n` +
            `Produtos: ${money(returnTotal)}\n` +
            `Outras despesas / IPI: ${money(activeReturnExpenses)}\n` +
            `Total da NF-e: ${money(returnDisplayTotal)}\n` +
            (isBelenzierReturn ? `NF-e normal; CSOSN ${belenzierCsosn}; ICMS, PIS e COFINS zerados; IBS/CBS conforme origem\n` : isImpartsReturn ? "CFOP 5411; ICMS próprio sobre os produtos; ICMS-ST zerado\n" : returnZeroIcms ? "Bases e valores de ICMS e ICMS-ST nos totais: zerados\n" : "") +
            `CFOPs: ${isBelenzierReturn ? "5949" : isImpartsReturn ? "5411" : selectedReturnItems.map((item) => item.cfop || "automático").join(", ")}`;

        if (!confirm(confirmMessage)) return;

        setEmitting(true);
        try {
            const result = await emitirNFeDevolucaoAction({
                organization_id: profile.organization_id,
                entry_invoice_id: selectedEntryInvoice.id,
                modo: isBelenzierReturn ? "belenzier" : isImpartsReturn ? "imparts" : "completa",
                ...(isBelenzierReturn && belenzierCsosn ? { belenzier_csosn: belenzierCsosn } : {}),
                itens: selectedReturnItems.map((item) => ({
                    codigo: item.codigo,
                    descricao: item.descricao,
                    ncm: item.ncm,
                    unidade: item.unidade,
                    cfop: item.cfop,
                    cfop_manual: item.cfop_manual === true,
                    quantidade: item.qtd_devolver,
                    valor_unitario: item.valor_unitario,
                    valor_total: Number((item.qtd_devolver * item.valor_unitario).toFixed(2)),
                })),
                valor_total: isImpartsReturn
                    ? Number(selectedReturnItems.reduce((sum, item) => sum + Number((item.qtd_devolver * item.valor_unitario).toFixed(2)), 0).toFixed(2))
                    : Number(returnTotal.toFixed(2)),
                zerar_icms: returnZeroIcms,
                valor_outras_despesas: Number(activeReturnExpenses.toFixed(2)),
                observacao: infCpl,
                environment,
            });

            if (result.success) {
                alert("NF-e de devolução enviada.");
                window.location.href = `/fiscal?env=${environment}`;
            } else {
                alert(`Erro ao emitir devolução:\n${result.error || "Erro desconhecido"}`);
            }
        } catch (error: any) {
            alert(`Erro ao emitir devolução:\n${error.message || "Erro desconhecido"}`);
        } finally {
            setEmitting(false);
        }
    };

    const handleEmitirRemessaConserto = async () => {
        if (!profile?.organization_id) {
            alert("Organizacao nao encontrada. Recarregue a pagina e tente novamente.");
            return;
        }

        if (!isRemessaConsertoMvp && !isRemessaGarantiaMvp) {
            alert("Nesta etapa, a emissão real de remessa está liberada apenas para Remessa para conserto e Remessa em garantia.");
            return;
        }

        if (pending.length > 0) {
            alert(`Corrija as pendencias antes de emitir:\n${pending.join("\n")}`);
            return;
        }

        if (isRemessaGarantiaMvp && !infCpl.trim()) {
            alert("Informe nos dados adicionais o número ou a chave da NF de origem da Scherer antes de emitir a remessa em garantia.");
            return;
        }

        const remessaLabel = isRemessaGarantiaMvp ? "Remessa em garantia" : "Remessa para conserto";
        const confirmMessage =
            `Emitir NF-e de ${remessaLabel} em ${environment === "production" ? "PRODUÇÃO" : "HOMOLOGAÇÃO"}?\n\n` +
            `Destinatário: ${participant.nome}\n` +
            `CFOP: ${suggestedCfop}\n` +
            `Itens: ${items.length}\n` +
            `Valor fiscal dos itens: ${money(totalItems)}\n\n` +
            "Esta nota sera emitida sem cobranca/pagamento.";

        if (!confirm(confirmMessage)) return;

        setEmitting(true);
        try {
            const payload = {
                organization_id: profile.organization_id,
                cliente: {
                    nome: participant.nome,
                    cpf_cnpj: participant.cpf_cnpj,
                    email: participant.email || undefined,
                    telefone: participant.telefone || undefined,
                    endereco: {
                        cep: participant.cep,
                        logradouro: participant.logradouro,
                        numero: participant.numero,
                        bairro: participant.bairro,
                        cidade: participant.cidade,
                        uf: participant.uf,
                        codigo_municipio: participant.codigo_municipio,
                        inscricao_estadual: participant.inscricao_estadual,
                        ind_ie_dest: participant.ind_ie_dest,
                    },
                },
                itens: items.map((item, index) => ({
                    codigo: item.codigo || `ITEM-${index + 1}`,
                    descricao: item.descricao,
                    ncm: digits(item.ncm),
                    cfop: suggestedCfop,
                    unidade: item.unidade || "UN",
                    quantidade: item.quantidade,
                    valor_unitario: item.valor_unitario,
                    valor_total: Number((item.quantidade * item.valor_unitario).toFixed(2)),
                })),
                valor_total: Number(totalItems.toFixed(2)),
                meio_pagamento: "90",
                environment,
                tipo_documento: "NFe" as const,
                observacao: infCpl,
                modFrete,
            };

            const result = isRemessaGarantiaMvp
                ? await emitirNFeRemessaGarantiaUiAction({
                    ...payload,
                    observacao: infCpl || "REMESSA DE MERCADORIA/BEM EM GARANTIA. SEM INCIDENCIA DE COBRANCA.",
                })
                : await emitirNFeRemessaConsertoUiAction(payload);

            if (result.success) {
                alert(result.message || "NF-e de remessa enviada para processamento.");
                window.location.href = `/fiscal?env=${environment}`;
            } else {
                alert(`Erro ao emitir remessa:\n${result.error || "Erro desconhecido"}`);
            }
        } catch (error: any) {
            alert(`Erro ao emitir remessa:\n${error.message || "Erro desconhecido"}`);
        } finally {
            setEmitting(false);
        }
    };

    const handleEmitirRetornoConserto = async () => {
        if (!profile?.organization_id) {
            alert("Organizacao nao encontrada. Recarregue a pagina e tente novamente.");
            return;
        }

        if (!isRetornoConsertoMvp && !isRetornoGarantiaMvp) {
            alert("Nesta etapa, a emissão real de retorno está liberada apenas para Retorno de conserto e Retorno de garantia.");
            return;
        }

        if (pending.length > 0) {
            alert(`Corrija as pendencias antes de emitir:\n${pending.join("\n")}`);
            return;
        }

        const retornoLabel = isRetornoGarantiaMvp ? "Retorno de garantia" : "Retorno de conserto";
        const confirmMessage =
            `Emitir NF-e de ${retornoLabel} em ${environment === "production" ? "PRODUÇÃO" : "HOMOLOGAÇÃO"}?\n\n` +
            `Destinatário: ${participant.nome}\n` +
            `NF-e origem: ${selectedEntryInvoice?.numero || "-"}\n` +
            `CFOP: ${suggestedCfop}\n` +
            `Itens: ${selectedReturnItems.length}\n` +
            `Valor fiscal dos itens: ${money(returnTotal)}\n\n` +
            "Esta nota sera emitida sem cobranca/pagamento e referenciara a NF-e original.";

        if (!confirm(confirmMessage)) return;

        setEmitting(true);
        try {
            const emissionResult = isRetornoGarantiaMvp
                ? await emitirNFeRetornoGarantiaUiAction({
                    organization_id: profile.organization_id,
                    cliente: {
                        nome: participant.nome,
                        cpf_cnpj: participant.cpf_cnpj,
                        email: participant.email || undefined,
                        telefone: participant.telefone || undefined,
                        endereco: {
                            cep: participant.cep,
                            logradouro: participant.logradouro,
                            numero: participant.numero,
                            bairro: participant.bairro,
                            cidade: participant.cidade,
                            uf: participant.uf,
                            codigo_municipio: participant.codigo_municipio,
                            inscricao_estadual: participant.inscricao_estadual,
                            ind_ie_dest: participant.ind_ie_dest,
                        },
                    },
                    itens: selectedReturnItems.map((item, index) => ({
                        codigo: item.codigo || `ITEM-${index + 1}`,
                        descricao: item.descricao,
                        ncm: digits(item.ncm),
                        cfop: suggestedCfop,
                        unidade: item.unidade || "UN",
                        quantidade: item.qtd_devolver,
                        valor_unitario: item.valor_unitario,
                        valor_total: Number((item.qtd_devolver * item.valor_unitario).toFixed(2)),
                    })),
                    valor_total: Number(returnTotal.toFixed(2)),
                    meio_pagamento: "90",
                    environment,
                    tipo_documento: "NFe",
                    observacao: infCpl,
                    modFrete,
                    referenced_key: referencedKey,
                })
                : await emitirNFeRetornoConsertoUiAction({
                organization_id: profile.organization_id,
                cliente: {
                    nome: participant.nome,
                    cpf_cnpj: participant.cpf_cnpj,
                    email: participant.email || undefined,
                    telefone: participant.telefone || undefined,
                    endereco: {
                        cep: participant.cep,
                        logradouro: participant.logradouro,
                        numero: participant.numero,
                        bairro: participant.bairro,
                        cidade: participant.cidade,
                        uf: participant.uf,
                        codigo_municipio: participant.codigo_municipio,
                        inscricao_estadual: participant.inscricao_estadual,
                        ind_ie_dest: participant.ind_ie_dest,
                    },
                },
                itens: selectedReturnItems.map((item, index) => ({
                    codigo: item.codigo || `ITEM-${index + 1}`,
                    descricao: item.descricao,
                    ncm: digits(item.ncm),
                    cfop: suggestedCfop,
                    unidade: item.unidade || "UN",
                    quantidade: item.qtd_devolver,
                    valor_unitario: item.valor_unitario,
                    valor_total: Number((item.qtd_devolver * item.valor_unitario).toFixed(2)),
                })),
                valor_total: Number(returnTotal.toFixed(2)),
                meio_pagamento: "90",
                environment,
                tipo_documento: "NFe",
                observacao: infCpl,
                modFrete,
                referenced_key: referencedKey,
            });

            if (emissionResult.success) {
                alert(emissionResult.message || "NF-e de retorno enviada para processamento.");
                window.location.href = `/fiscal?env=${environment}`;
            } else {
                alert(`Erro ao emitir retorno:\n${emissionResult.error || "Erro desconhecido"}`);
            }
        } catch (error: any) {
            alert(`Erro ao emitir retorno:\n${error.message || "Erro desconhecido"}`);
        } finally {
            setEmitting(false);
        }
    };

    const handleEmitirTransferencia = async () => {
        if (!profile?.organization_id) return;
        if (!isTransferenciaMvp) {
            alert("Finalidade de transferência ainda não habilitada para emissão.");
            return;
        }
        if (pending.length > 0) {
            alert(`Corrija as pendencias antes de emitir:\n${pending.join("\n")}`);
            return;
        }

        if (!confirm(`Emitir NF-e de ${purpose} em ${environment === "production" ? "PRODUÇÃO" : "HOMOLOGAÇÃO"}?`)) return;
        setEmitting(true);
        try {
            const transferItemsPayload = isRetornoDepositoMvp
                ? selectedReturnItems.map((item, index) => ({
                    codigo: item.codigo || `ITEM-${index + 1}`,
                    descricao: item.descricao,
                    ncm: digits(item.ncm),
                    cfop: suggestedCfop,
                    unidade: item.unidade || "UN",
                    quantidade: item.qtd_devolver,
                    valor_unitario: item.valor_unitario,
                    valor_total: Number((item.qtd_devolver * item.valor_unitario).toFixed(2)),
                }))
                : items.map((item, index) => ({
                    codigo: item.codigo || `ITEM-${index + 1}`,
                    descricao: item.descricao,
                    ncm: digits(item.ncm),
                    cfop: suggestedCfop,
                    unidade: item.unidade || "UN",
                    quantidade: item.quantidade,
                    valor_unitario: item.valor_unitario,
                    valor_total: Number((item.quantidade * item.valor_unitario).toFixed(2)),
                }));

            const result = await emitirNFeTransferenciaUiAction({
                organization_id: profile.organization_id,
                cliente: {
                    nome: participant.nome,
                    cpf_cnpj: participant.cpf_cnpj,
                    email: participant.email || undefined,
                    telefone: participant.telefone || undefined,
                    endereco: {
                        cep: participant.cep,
                        logradouro: participant.logradouro,
                        numero: participant.numero,
                        bairro: participant.bairro,
                        cidade: participant.cidade,
                        uf: participant.uf,
                        codigo_municipio: participant.codigo_municipio,
                        inscricao_estadual: participant.inscricao_estadual,
                        ind_ie_dest: participant.ind_ie_dest,
                    },
                },
                itens: transferItemsPayload,
                valor_total: Number((isRetornoDepositoMvp ? returnTotal : totalItems).toFixed(2)),
                meio_pagamento: "90",
                environment,
                tipo_documento: "NFe",
                observacao: infCpl,
                modFrete,
                finalidade_transferencia: purpose
                    .normalize("NFD")
                    .replace(/[\u0300-\u036f]/g, "") as "Transferencia entre filiais" | "Transferencia para deposito" | "Retorno de deposito",
            });
            if (result.success) {
                alert(result.message || "NF-e de transferencia enviada.");
                window.location.href = `/fiscal?env=${environment}`;
            } else {
                alert(`Erro ao emitir transferencia:\n${result.error || "Erro desconhecido"}`);
            }
        } finally {
            setEmitting(false);
        }
    };

    const handleEmitirBonificacaoDoacao = async () => {
        if (!profile?.organization_id) return;
        if (!isBonusMvp) {
            alert("Finalidade de bonificação/doação ainda não habilitada para emissão.");
            return;
        }
        if (pending.length > 0) {
            alert(`Corrija as pendencias antes de emitir:\n${pending.join("\n")}`);
            return;
        }

        if (!confirm(`Emitir NF-e de ${purpose} em ${environment === "production" ? "PRODUÇÃO" : "HOMOLOGAÇÃO"}?`)) return;
        setEmitting(true);
        try {
            const result = await emitirNFeBonificacaoDoacaoUiAction({
                organization_id: profile.organization_id,
                cliente: {
                    nome: participant.nome,
                    cpf_cnpj: participant.cpf_cnpj,
                    email: participant.email || undefined,
                    telefone: participant.telefone || undefined,
                    endereco: {
                        cep: participant.cep,
                        logradouro: participant.logradouro,
                        numero: participant.numero,
                        bairro: participant.bairro,
                        cidade: participant.cidade,
                        uf: participant.uf,
                        codigo_municipio: participant.codigo_municipio,
                        inscricao_estadual: participant.inscricao_estadual,
                        ind_ie_dest: participant.ind_ie_dest,
                    },
                },
                itens: items.map((item, index) => ({
                    codigo: item.codigo || `ITEM-${index + 1}`,
                    descricao: item.descricao,
                    ncm: digits(item.ncm),
                    cfop: suggestedCfop,
                    unidade: item.unidade || "UN",
                    quantidade: item.quantidade,
                    valor_unitario: item.valor_unitario,
                    valor_total: Number((item.quantidade * item.valor_unitario).toFixed(2)),
                })),
                valor_total: Number(totalItems.toFixed(2)),
                meio_pagamento: "90",
                environment,
                tipo_documento: "NFe",
                observacao: infCpl,
                modFrete,
                finalidade_bonus: purpose
                    .normalize("NFD")
                    .replace(/[\u0300-\u036f]/g, "") as "Bonificacao" | "Brinde" | "Doacao",
            });
            if (result.success) {
                alert(result.message || "NF-e de bonificacao/doacao enviada.");
                window.location.href = `/fiscal?env=${environment}`;
            } else {
                alert(`Erro ao emitir bonificacao/doacao:\n${result.error || "Erro desconhecido"}`);
            }
        } finally {
            setEmitting(false);
        }
    };

    const handleEmitirAssistida = async () => {
        if (!profile?.organization_id) return;
        if (operation !== "advanced") return;
        if (pending.length > 0) {
            alert(`Corrija as pendencias antes de emitir:\n${pending.join("\n")}`);
            return;
        }

        const confirmMessage =
            `Emitir NF-e assistida em ${environment === "production" ? "PRODUÇÃO" : "HOMOLOGAÇÃO"}?\n\n` +
            `Natureza: ${advancedNature}\n` +
            `Tipo NF-e: ${advancedTpNF === "1" ? "Saída" : "Entrada"}\n` +
            `Finalidade: ${advancedFinNFe}\n` +
            `Itens: ${items.length + advancedExtraItems.length}\n` +
            `Total: ${money(totalItems + advancedExtraTotal)}`;
        if (!confirm(confirmMessage)) return;

        setEmitting(true);
        const allItems = [...items, ...advancedExtraItems];
        const allItemsTotal = Number((totalItems + advancedExtraTotal).toFixed(2));
        try {
            const result = await emitirNFeAssistidaUiAction({
                organization_id: profile.organization_id,
                cliente: {
                    nome: participant.nome,
                    cpf_cnpj: participant.cpf_cnpj,
                    email: participant.email || undefined,
                    telefone: participant.telefone || undefined,
                    endereco: {
                        cep: participant.cep,
                        logradouro: participant.logradouro,
                        numero: participant.numero,
                        bairro: participant.bairro,
                        cidade: participant.cidade,
                        uf: participant.uf,
                        codigo_municipio: participant.codigo_municipio,
                        inscricao_estadual: participant.inscricao_estadual,
                        ind_ie_dest: participant.ind_ie_dest,
                    },
                },
                itens: allItems.map((item, index) => ({
                    codigo: item.codigo || `ITEM-${index + 1}`,
                    descricao: item.descricao,
                    ncm: digits(item.ncm),
                    cfop: item.cfop,
                    unidade: item.unidade || "UN",
                    quantidade: item.quantidade,
                    valor_unitario: item.valor_unitario,
                    valor_total: Number((item.quantidade * item.valor_unitario).toFixed(2)),
                    csosn: item.csosn,
                    origem: item.origem,
                    cest: item.cest || undefined,
                    cbenef: item.cbenef || undefined,
                    ipi_cst: item.ipi_cst || undefined,
                    ipi_cenq: item.ipi_cenq || undefined,
                    ipi_base: Number(item.ipi_base || 0),
                    ipi_aliquota: Number(item.ipi_aliquota || 0),
                    ipi_valor: Number(item.ipi_valor || 0),
                    pis_cst: item.pis_cst || "99",
                    pis_base: Number(item.pis_base || 0),
                    pis_aliquota: Number(item.pis_aliquota || 0),
                    pis_valor: Number(item.pis_valor || 0),
                    cofins_cst: item.cofins_cst || "99",
                    cofins_base: Number(item.cofins_base || 0),
                    cofins_aliquota: Number(item.cofins_aliquota || 0),
                    cofins_valor: Number(item.cofins_valor || 0),
                })),
                valor_total: allItemsTotal,
                valor_frete: Number(valorFrete || 0),
                valor_seguro: Number(valorSeguro || 0),
                valor_desconto: Number(valorDesconto || 0),
                valor_outras_despesas: Number(valorOutrasDespesas || 0),
                meio_pagamento: meioPagamento || "90",
                environment,
                tipo_documento: "NFe",
                observacao: infCpl,
                modFrete,
                referenced_key: digits(referencedKey).length === 44 ? digits(referencedKey) : undefined,
                ind_pres: indPres,
                ind_intermed: indIntermed,
                ind_final: indFinal,
                intermediador: indIntermed === 1
                    ? {
                        cnpj: digits(intermediadorCnpj) || undefined,
                        id_cadastro: intermediadorIdCadastro || undefined,
                    }
                    : undefined,
                natureza_operacao: advancedNature,
                tipo_nfe: Number(advancedTpNF) as 0 | 1,
                finalidade_nfe: Number(advancedFinNFe) as 1 | 2 | 3 | 4,
            });

            if (result.success) {
                alert(result.message || "NF-e assistida enviada.");
                window.location.href = `/fiscal?env=${environment}`;
            } else {
                alert(`Erro ao emitir assistida:\n${result.error || "Erro desconhecido"}`);
            }
        } finally {
            setEmitting(false);
        }
    };

    const handleEmitirNFe = async () => {
        if (emitting || aiAuditLoading) return;
        if (operation !== "advanced") {
            const warnings = collectTemplateOverrideWarnings();
            if (warnings.length > 0) {
                const proceed = confirm(
                    "Existem parâmetros técnicos alterados na pré-emissão:\n\n" +
                    warnings.map((item) => `- ${item}`).join("\n") +
                    "\n\nConfirme apenas se esses ajustes foram revisados com o contador.\n\nDeseja emitir mesmo assim?"
                );
                if (!proceed) return;
            }
        }

        if (operation === "return") {
            handleEmitirDevolucao();
            return;
        }

        if (isRemessaConsertoMvp || isRemessaGarantiaMvp) {
            handleEmitirRemessaConserto();
            return;
        }

        if (isRetornoConsertoMvp || isRetornoGarantiaMvp) {
            handleEmitirRetornoConserto();
            return;
        }

        if (isTransferenciaMvp) {
            handleEmitirTransferencia();
            return;
        }

        if (isBonusMvp) {
            handleEmitirBonificacaoDoacao();
            return;
        }

        if (operation === "advanced") {
            if (!advancedAuditReady || !advancedAuditConfirmed) {
                await runAutoAiAuditForAdvanced();
                setEmitting(false);
                return;
            }
            await handleEmitirAssistida();
            return;
        }

        handleEmitirVendaComum();
    };

    const fieldClass = "w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm font-medium text-stone-800 outline-none transition focus:border-[#FACC15] focus:ring-2 focus:ring-[#FACC15]/20";
    const labelClass = "ml-1 text-[10px] font-black uppercase text-stone-400";
    const participantFieldClass = "w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-semibold text-stone-900 outline-none transition placeholder:text-stone-500 focus:border-[#1A1A1A] focus:ring-2 focus:ring-[#1A1A1A]/15";
    const participantLabelClass = "ml-1 text-[10px] font-black uppercase text-stone-600";
    const itemFieldClass = "w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-semibold text-stone-900 outline-none transition placeholder:text-stone-500 focus:border-[#1A1A1A] focus:ring-2 focus:ring-[#1A1A1A]/15";
    const itemLabelClass = "ml-1 text-[10px] font-black uppercase text-stone-600";
    const returnCfopForPreview = (item: ReturnItemState) => isBelenzierReturn ? "5949" : isImpartsReturn ? "5411" : item.cfop_manual ? item.cfop || "" : suggestedCfop;
    const returnCfopSummary = Array.from(new Set(
        selectedReturnItems.map(returnCfopForPreview).filter(Boolean),
    ));
    const previewItems: DraftItem[] = usesOriginItems
        ? selectedReturnItems.map((item, index) => ({
            id: `${item.codigo}-${index}`,
            codigo: item.codigo,
            descricao: item.descricao,
            ncm: item.ncm,
            unidade: item.unidade,
            quantidade: item.qtd_devolver,
            valor_unitario: item.valor_unitario,
            origem: "0",
            cfop: returnCfopForPreview(item),
            csosn: "espelho",
        }))
        : usesAdvancedOriginItems
            ? [...items, ...advancedExtraItems]
            : items;

    return (
        <div className="mx-auto max-w-7xl space-y-5 pb-32 relative">
            {(billingLoading || billingBlocked) && (
                <div className="absolute inset-0 z-40 rounded-[28px] bg-[#F8F7F2]/96 backdrop-blur-sm flex items-start justify-center px-4 py-24">
                    <div className="w-full max-w-2xl rounded-[28px] border border-red-200 bg-white shadow-xl p-8 text-center">
                        {billingLoading ? (
                            <>
                                <Loader2 className="mx-auto animate-spin text-[#FACC15]" size={30} />
                                <p className="mt-4 text-sm font-bold text-stone-700">Validando bloqueio de cobranca...</p>
                            </>
                        ) : (
                            <>
                                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-100 text-red-600">
                                    <FileText size={24} />
                                </div>
                                <p className="mt-4 text-xs font-bold uppercase tracking-wide text-red-600">Emissao Fiscal Bloqueada</p>
                                <h2 className="mt-2 text-2xl font-bold text-[#1A1A1A]">NF-e completa indisponivel para esta loja</h2>
                                <p className="mt-3 text-sm text-stone-600">{billingMessage || "As emissoes fiscais estao temporariamente bloqueadas por atraso na mensalidade."}</p>
                                <div className="mt-6">
                                    <Link href={`/fiscal?env=${environment}`}>
                                        <button className="rounded-full bg-[#1A1A1A] px-6 py-3 text-sm font-bold text-[#FACC15] transition hover:bg-black">
                                            Voltar ao Fiscal
                                        </button>
                                    </Link>
                                </div>
                            </>
                        )}
                    </div>
                </div>
            )}

            <div className={billingBlocked ? "pointer-events-none select-none opacity-40" : ""}>
            <div className="space-y-3">
                <div className="flex items-center gap-3">
                    <Link href={`/fiscal?env=${environment}`}>
                        <button className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-stone-600 shadow-sm transition hover:bg-stone-50">
                            <ArrowLeft size={18} />
                        </button>
                    </Link>
                    <div>
                        <h1 className="text-2xl font-black text-[#1A1A1A]">Emissão completa de NF-e</h1>
                        <p className="text-sm font-medium text-stone-500">Rascunho guiado para operações comuns e modo avançado.</p>
                    </div>
                </div>

                <div className="grid grid-cols-1 gap-3 lg:grid-cols-[260px_1fr_320px] lg:items-center">
                    <div className="hidden lg:block" />

                    <div className="flex justify-start lg:justify-end">
                        <button
                            type="button"
                            onClick={() => setCloneModalOpen(true)}
                            className="inline-flex items-center gap-2 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-black text-stone-700 shadow-sm transition hover:bg-stone-50"
                        >
                            <Copy size={14} />
                            Clonar nota
                        </button>
                    </div>

                    <div className="flex w-fit items-center gap-1 rounded-xl border border-stone-200 bg-white p-1 shadow-sm lg:justify-self-end">
                        <button
                            type="button"
                            onClick={() => setEnvironment("homologation")}
                            className={`rounded-lg px-4 py-2 text-xs font-black transition ${environment === "homologation" ? "bg-yellow-100 text-yellow-700" : "text-stone-400 hover:text-stone-700"}`}
                        >
                            Homologação
                        </button>
                        <button
                            type="button"
                            onClick={() => setEnvironment("production")}
                            className={`rounded-lg px-4 py-2 text-xs font-black transition ${environment === "production" ? "bg-green-100 text-green-700" : "text-stone-400 hover:text-stone-700"}`}
                        >
                            Produção
                        </button>
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-[260px_1fr_320px]">
                <aside className="space-y-3">
                                        <div className="rounded-2xl border border-stone-100 bg-white p-3 shadow-sm">
                        {STEPS.map((item, index) => {
                            const active = item.id === step;
                            const done = index < stepIndex;
                            const next = index === stepIndex + 1;
                            const cloneUnlocked = Boolean(clonedFrom);
                            const unlocked = cloneUnlocked || active || done || next;
                            const blocked = stepHasPending(item.id);

                            return (
                                <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => {
                                        if (!unlocked) return;
                                        setStep(item.id);
                                    }}
                                    disabled={!unlocked}
                                    className={`mb-1 flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition last:mb-0 ${active
                                        ? "bg-[#1A1A1A] text-[#FACC15]"
                                        : unlocked
                                            ? "text-stone-900 hover:bg-stone-50"
                                            : "cursor-not-allowed text-stone-400 opacity-55"}`}
                                >
                                    <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-black ${active
                                        ? "bg-[#FACC15] text-[#1A1A1A]"
                                        : done
                                            ? "bg-stone-900 text-white"
                                            : next
                                                ? "bg-stone-900 text-white"
                                                : "bg-stone-100 text-stone-400"}`}>
                                        {done ? <CheckCircle size={14} /> : index + 1}
                                    </span>
                                    <span className="flex-1 text-sm font-black">{item.label}</span>
                                    {blocked && unlocked && <AlertCircle size={14} className={active ? "text-[#FACC15]" : "text-red-400"} />}
                                </button>
                            );
                        })}
                    </div>

                </aside>

                <main className="min-h-[640px] rounded-2xl border border-stone-100 bg-white p-5 shadow-sm">
                    {clonedFrom && (
                        <div className="mb-4 rounded-2xl border border-blue-200 bg-blue-50 p-3">
                            <p className="text-sm font-black text-blue-800">Rascunho clonado da NF {clonedFrom.numero || "-"}.</p>
                            <p className="mt-1 text-xs font-medium text-blue-700">Revise os campos e valide novamente antes de emitir.</p>
                        </div>
                    )}
                    {step === "operation" && (
                        <section className="space-y-5">
                            <div>
                                <h2 className="text-lg font-black text-[#1A1A1A]">Tipo de operação</h2>
                                <p className="text-sm text-stone-500">Escolha a natureza de negócio. O CFOP vem depois, como resultado das regras.</p>
                            </div>

                            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                                {OPERATIONS.map((item) => {
                                    const Icon = item.icon;
                                    const active = operation === item.id;

                                    return (
                                        <button
                                            key={item.id}
                                            type="button"
                                            onClick={() => setOperation(item.id)}
                                            className={`rounded-2xl border p-4 text-left transition ${active ? "border-[#FACC15] bg-[#FACC15]/10 shadow-sm" : "border-stone-200 hover:border-stone-300 hover:bg-stone-50"}`}
                                        >
                                            <div className="flex items-start gap-3">
                                                <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${active ? "bg-[#1A1A1A] text-[#FACC15]" : "bg-stone-100 text-stone-500"}`}>
                                                    <Icon size={20} />
                                                </div>
                                                <div>
                                                    <p className="font-black text-[#1A1A1A]">{item.title}</p>
                                                    <p className="mt-1 text-xs font-medium text-stone-500">{item.subtitle}</p>
                                                </div>
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>

                            {operation !== "advanced" && (
                                <div className="rounded-2xl border border-stone-100 bg-[#F8F7F2] p-4">
                                    <label className={labelClass}>Finalidade específica</label>
                                    <select value={purpose} onChange={(e) => setPurpose(e.target.value)} className={fieldClass}>
                                        {currentOperation.purposes.map((item) => (
                                            <option key={item} value={item}>{item}</option>
                                        ))}
                                    </select>
                                </div>
                            )}

                            {operation === "advanced" && (
                                <div className="rounded-2xl border border-blue-100 bg-blue-50 p-4">
                                    <p className="text-sm font-black text-blue-800">Pra fazer nota aqui é fundamental ter o auxílio do contador.</p>
                                    <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
                                        <div className="md:col-span-3">
                                            <label className={labelClass}>Natureza da operação</label>
                                            <input
                                                value={advancedNature}
                                                onChange={(e) => setAdvancedNature(e.target.value)}
                                                className={fieldClass}
                                                placeholder="Ex: REMESSA PARA DEMONSTRAÇÃO"
                                            />
                                        </div>
                                        <div>
                                            <label className={labelClass}>Tipo NF-e</label>
                                            <select value={advancedTpNF} onChange={(e) => setAdvancedTpNF(e.target.value as "0" | "1")} className={fieldClass}>
                                                <option value="1">1 - Saída</option>
                                                <option value="0">0 - Entrada</option>
                                            </select>
                                        </div>
                                        <div>
                                            <label className={labelClass}>Finalidade NF-e</label>
                                            <select value={advancedFinNFe} onChange={(e) => setAdvancedFinNFe(e.target.value as "1" | "2" | "3" | "4")} className={fieldClass}>
                                                <option value="1">1 - Normal</option>
                                                <option value="2">2 - Complementar</option>
                                                <option value="3">3 - Ajuste</option>
                                                <option value="4">4 - Devolução/Retorno</option>
                                            </select>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {operation === "advanced" && (
                                <div className="rounded-2xl border border-orange-100 bg-orange-50 p-4">
                                    <button
                                        type="button"
                                        onClick={() => setAdvancedOriginPanelOpen((current) => !current)}
                                        className="flex w-full items-center justify-between rounded-xl border border-orange-200 bg-white px-3 py-3 text-left text-sm font-black text-orange-800 transition hover:bg-orange-50"
                                    >
                                        <span>Nota de origem</span>
                                        <ChevronRight size={16} className={`transition ${advancedOriginPanelOpen ? "rotate-90" : ""}`} />
                                    </button>

                                    {advancedOriginPanelOpen && (
                                        <div className="mt-4 space-y-4">
                                            <div>
                                                <label className="ml-1 text-[10px] font-black uppercase text-orange-500">Colar chave de acesso</label>
                                                <input
                                                    value={referencedKey}
                                                    onChange={(e) => setReferencedKey(digits(e.target.value).slice(0, 44))}
                                                    className="mt-1 w-full rounded-xl border border-orange-200 bg-white px-3 py-2 text-sm font-bold outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-200"
                                                    inputMode="numeric"
                                                    maxLength={44}
                                                    placeholder="44 dígitos da NF-e de entrada"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={handleLoadOriginByKey}
                                                    disabled={loadingOriginByKey || digits(referencedKey).length !== 44}
                                                    className="mt-3 flex w-fit items-center gap-2 rounded-xl bg-orange-600 px-4 py-2 text-xs font-black text-white transition hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-50"
                                                >
                                                    {loadingOriginByKey ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
                                                    Buscar XML e carregar produtos
                                                </button>
                                            </div>

                                            {originLookupMessage && (
                                                <p className={`rounded-xl border p-3 text-xs font-bold ${originLookupMessage.type === "success" ? "border-green-200 bg-green-50 text-green-700" : "border-red-200 bg-red-50 text-red-700"}`}>
                                                    {originLookupMessage.text}
                                                </p>
                                            )}

                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setOriginSelectorExpanded((current) => !current);
                                                    setOriginSearchStarted(true);
                                                }}
                                                className="flex w-full items-center justify-between rounded-xl border border-orange-200 bg-white px-3 py-3 text-left text-sm font-black text-orange-800 transition hover:bg-orange-50"
                                            >
                                                <span>{selectedEntryInvoice ? "Trocar nota importada" : "Buscar nota de origem importada"}</span>
                                                <ChevronRight size={16} className={`transition ${originSelectorExpanded ? "rotate-90" : ""}`} />
                                            </button>

                                            {referencedKey && (
                                                <p className="break-all rounded-xl bg-white/80 p-3 font-mono text-xs font-bold text-stone-600">
                                                    {referencedKey}
                                                </p>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}

                            {shouldShowOriginSelector && (operation !== "advanced" || (advancedOriginPanelOpen && originSelectorExpanded)) && (
                                <div className="rounded-2xl border border-orange-100 bg-orange-50 p-4">
                                    {operation !== "advanced" && (
                                    <div className="flex flex-col gap-3">
                                        {loadingEntryInvoices && <Loader2 size={18} className="animate-spin text-orange-500" />}

                                        <button
                                            type="button"
                                            onClick={() => setOriginSelectorExpanded((current) => !current)}
                                            className="flex w-full items-center justify-between rounded-xl border border-orange-200 bg-white px-3 py-3 text-left text-sm font-black text-orange-800 transition hover:bg-orange-50"
                                        >
                                            <span>{selectedEntryInvoice ? "Trocar nota de origem" : "Escolha a nota de origem"}</span>
                                            <ChevronRight size={16} className={`transition ${originSelectorExpanded ? "rotate-90" : ""}`} />
                                        </button>
                                    </div>
                                    )}

                                    {originSelectorExpanded && (
                                        <div className="mt-4 space-y-3">
                                            <p className="text-sm font-medium text-orange-700">
                                                {operation === "advanced"
                                                    ? "Opcional: selecione uma nota de origem para referenciar nesta emissão."
                                                    : "Para continuar escolha a nota em que chegou a(s) peça(s) a ser(em) devolvida(s)."}
                                            </p>

                                            <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
                                                <div className="flex-1">
                                                    <label className="ml-1 text-[10px] font-black uppercase text-orange-500">
                                                        {operation === "advanced"
                                                            ? "Buscar NF-e para referência"
                                                            : (isRetornoConsertoMvp || isRetornoGarantiaMvp)
                                                            ? `Buscar remessa para ${isRetornoGarantiaMvp ? "garantia" : "conserto"}`
                                                            : isRetornoDepositoMvp
                                                                ? "Buscar transferência para depósito"
                                                                : "Buscar NF-e de entrada"}
                                                    </label>
                                                    <input
                                                        value={entrySearch}
                                                        onChange={(e) => {
                                                            setEntrySearch(e.target.value);
                                                            if (e.target.value.trim()) {
                                                                setOriginQuickFilter("all");
                                                                setOriginSearchStarted(true);
                                                            }
                                                        }}
                                                        className="mt-1 w-full rounded-xl border border-orange-200 bg-white px-3 py-2 text-sm font-bold outline-none focus:border-orange-400 focus:ring-2 focus:ring-orange-200"
                                                        placeholder={operation === "advanced"
                                                            ? "Número, chave, emitente ou destinatário"
                                                            : (isRetornoConsertoMvp || isRetornoGarantiaMvp || isRetornoDepositoMvp)
                                                                ? "Cliente, CPF/CNPJ, número ou chave"
                                                                : "Fornecedor, CNPJ, número ou chave"}
                                                    />
                                                </div>

                                                <div className="flex w-fit gap-1 rounded-xl border border-orange-200 bg-orange-100 p-1">
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setOriginQuickFilter("recent");
                                                            setOriginSearchStarted(true);
                                                        }}
                                                        className={`rounded-lg px-3 py-2 text-xs font-black transition ${originQuickFilter === "recent" ? "bg-white text-orange-800 shadow-sm" : "text-orange-600"}`}
                                                    >
                                                        Últimas 10
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setOriginQuickFilter("all");
                                                            setOriginSearchStarted(true);
                                                        }}
                                                        className={`rounded-lg px-3 py-2 text-xs font-black transition ${originQuickFilter === "all" ? "bg-white text-orange-800 shadow-sm" : "text-orange-600"}`}
                                                    >
                                                        Todas
                                                    </button>
                                                </div>
                                            </div>

                                            {!originSearchStarted ? (
                                                <p className="rounded-xl bg-white/70 p-3 text-sm font-medium text-orange-700">
                                                    Escolha um filtro ou use a busca para listar as notas.
                                                </p>
                                            ) : (
                                                <>
                                                    <p className="text-xs font-bold text-orange-700">
                                                        Mostrando {filteredEntryInvoices.length} de {entryInvoices.length} {operation === "advanced" ? "nota(s) encontrada(s)" : (isRetornoConsertoMvp || isRetornoGarantiaMvp) ? "remessa(s) autorizada(s)" : isRetornoDepositoMvp ? "transferencia(s) autorizada(s)" : "nota(s) encontrada(s)"}.
                                                    </p>

                                                    <div className="max-h-72 space-y-2 overflow-y-auto">
                                                        {filteredEntryInvoices.map((invoice) => {
                                                            const selected = selectedEntryInvoice?.id === invoice.id;
                                                            const emittedAt = invoice.data_emissao ? new Date(invoice.data_emissao).toLocaleDateString("pt-BR") : "sem data";
                                                            return (
                                                                <button
                                                                    key={invoice.id}
                                                                    type="button"
                                                                    onClick={() => selectEntryInvoice(invoice)}
                                                                    className={`w-full rounded-xl border p-3 text-left transition ${selected ? "border-orange-400 bg-white shadow-sm" : "border-orange-100 bg-white/70 hover:border-orange-300"}`}
                                                                >
                                                                    <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                                                                        <div>
                                                                            <p className="font-black text-[#1A1A1A]">
                                                                                NF {invoice.numero || "-"} | {(isRetornoConsertoMvp || isRetornoGarantiaMvp || isRetornoDepositoMvp) ? (invoice.destinatario_nome || "Destinatário sem nome") : (invoice.emitente_nome || "Fornecedor sem nome")}
                                                                            </p>
                                                                            <p className="mt-1 text-xs font-medium text-stone-500">
                                                                                {(isRetornoConsertoMvp || isRetornoGarantiaMvp || isRetornoDepositoMvp) ? (invoice.destinatario_cnpj || "CNPJ pendente") : (invoice.emitente_cnpj || "CNPJ pendente")} | {invoice.chave_acesso || "chave pendente"}
                                                                            </p>
                                                                            <p className="mt-1 text-[10px] font-black uppercase text-orange-500">
                                                                                Emitida em {emittedAt}
                                                                            </p>
                                                                        </div>
                                                                        <p className="text-sm font-black text-[#1A1A1A]">{money(Number(invoice.valor_total || 0))}</p>
                                                                    </div>
                                                                </button>
                                                            );
                                                        })}
                                                        {!loadingEntryInvoices && filteredEntryInvoices.length === 0 && (
                                                            <p className="rounded-xl bg-white/70 p-3 text-sm font-medium text-orange-700">
                                                                {(isRetornoConsertoMvp || isRetornoGarantiaMvp)
                                                                    ? `Nenhuma remessa para ${isRetornoGarantiaMvp ? "garantia" : "conserto"} autorizada encontrada neste ambiente.`
                                                                    : isRetornoDepositoMvp
                                                                    ? "Nenhuma transferência para depósito autorizada encontrada neste ambiente."
                                                                        : "Nenhuma NF-e de entrada encontrada."}
                                                            </p>
                                                        )}
                                                    </div>
                                                </>
                                            )}
                                        </div>
                                    )}

                                    {!originSelectorExpanded && selectedEntryInvoice && (
                                        <div className="mt-4 rounded-xl border border-orange-200 bg-white p-3">
                                            <p className="text-[10px] font-black uppercase text-orange-500">Nota selecionada</p>
                                            <div className="mt-2 flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                                                <div>
                                                    <p className="font-black text-[#1A1A1A]">
                                                        NF {selectedEntryInvoice.numero || "-"} | {(isRetornoConsertoMvp || isRetornoGarantiaMvp || isRetornoDepositoMvp)
                                                            ? (selectedEntryInvoice.destinatario_nome || "Destinatário sem nome")
                                                            : (selectedEntryInvoice.emitente_nome || "Fornecedor sem nome")}
                                                    </p>
                                                    <p className="mt-1 text-xs font-medium text-stone-500">
                                                        {(isRetornoConsertoMvp || isRetornoGarantiaMvp || isRetornoDepositoMvp)
                                                            ? (selectedEntryInvoice.destinatario_cnpj || "CNPJ pendente")
                                                            : (selectedEntryInvoice.emitente_cnpj || "CNPJ pendente")} | {selectedEntryInvoice.chave_acesso || "chave pendente"}
                                                    </p>
                                                    <p className="mt-1 text-[10px] font-black uppercase text-orange-500">
                                                        Emitida em {selectedEntryInvoice.data_emissao ? new Date(selectedEntryInvoice.data_emissao).toLocaleDateString("pt-BR") : "sem data"}
                                                    </p>
                                                </div>
                                                <p className="text-sm font-black text-[#1A1A1A]">{money(Number(selectedEntryInvoice.valor_total || 0))}</p>
                                            </div>
                                        </div>
                                    )}

                                    {originSelectorExpanded && originSearchStarted && isRetornoGarantiaMvp && legacyGuaranteeInvoices.length > 0 && (
                                        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3">
                                            <p className="text-xs font-black uppercase text-amber-700">
                                                Notas legadas (fora do padr?o atual): {legacyGuaranteeInvoices.length}
                                            </p>
                                            <p className="mt-1 text-xs font-medium text-amber-700">
                                                Estas notas têm observação de garantia, mas natureza de conserto. Ficam separadas e marcadas como legado.
                                            </p>
                                            <div className="mt-3 max-h-56 space-y-2 overflow-y-auto">
                                                {filteredLegacyGuaranteeInvoices.map((invoice) => {
                                                    const selected = selectedEntryInvoice?.id === invoice.id;
                                                    const emittedAt = invoice.data_emissao ? new Date(invoice.data_emissao).toLocaleDateString("pt-BR") : "sem data";
                                                    return (
                                                        <button
                                                            key={invoice.id}
                                                            type="button"
                                                            onClick={() => selectEntryInvoice(invoice)}
                                                            className={`w-full rounded-xl border p-3 text-left transition ${selected ? "border-amber-500 bg-white shadow-sm" : "border-amber-200 bg-white/80 hover:border-amber-400"}`}
                                                        >
                                                            <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                                                                <div>
                                                                    <p className="font-black text-[#1A1A1A]">
                                                                        NF {invoice.numero || "-"} | {invoice.destinatario_nome || "Destinatário sem nome"}
                                                                    </p>
                                                                    <p className="mt-1 text-xs font-medium text-stone-500">
                                                                        {invoice.destinatario_cnpj || "CNPJ pendente"} | {invoice.chave_acesso || "chave pendente"}
                                                                    </p>
                                                                    <p className="mt-1 text-[10px] font-black uppercase text-amber-600">
                                                                        Legado • emitida em {emittedAt}
                                                                    </p>
                                                                </div>
                                                                <p className="text-sm font-black text-[#1A1A1A]">{money(Number(invoice.valor_total || 0))}</p>
                                                            </div>
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}

                            {isSalePurposeUnavailable && (
                                <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
                                    <p className="font-black text-amber-800">Finalidade não disponível</p>
                                    <p className="mt-1 text-sm font-medium text-amber-700">
                                        Para essa finalidade, use "Outra operação" com a orientação do seu contador.
                                    </p>
                                </div>
                            )}

                            {isReturnPurposeUnavailable && (
                                <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
                                    <p className="font-black text-amber-800">Finalidade não disponível</p>
                                    <p className="mt-1 text-sm font-medium text-amber-700">
                                        Para essa finalidade, use "Outra operação" com a orientação do seu contador.
                                    </p>
                                </div>
                            )}

                            {operation === "shipment" && !isRemessaConsertoMvp && !isRemessaGarantiaMvp && !isRetornoConsertoMvp && !isRetornoGarantiaMvp && (
                                <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
                                    <p className="font-black text-amber-800">Finalidade não disponível</p>
                                    <p className="mt-1 text-sm font-medium text-amber-700">
                                        Para essa finalidade, use "Outra operação" com a orientação do seu contador.
                                    </p>
                                </div>
                            )}

                            {operation === "bonus" && null}

                            {operation !== "sale" && operation !== "return" && operation !== "advanced" && operation !== "shipment" && !isTransferenciaMvp && !isBonusMvp && (
                                <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
                                    <p className="font-black text-amber-800">Rascunho sem emissão real nesta fase</p>
                                    <p className="mt-1 text-sm font-medium text-amber-700">
                                        Esta operação precisa de motor fiscal próprio antes de transmitir. A UI permite estruturar o rascunho, mas bloqueia a emissão.
                                    </p>
                                </div>
                            )}

                            {operation === "advanced" && null}
                        </section>
                    )}

                    {step === "participant" && (
                        <section className="space-y-5">
                            <div>
                                <h2 className="text-lg font-black text-[#1A1A1A]">Participante da nota</h2>
                                <p className="text-sm text-stone-500">
                                    {operation === "return"
                                        ? "Na devolução, o participante vem da NF-e de entrada selecionada."
                                        : "Busque um cadastro existente ou preencha um novo destinatário/remetente."}
                                </p>
                            </div>

                            {operation === "return" ? (
                                <div className="rounded-2xl border border-stone-100 bg-[#F8F7F2] p-4">
                                    <p className="text-[10px] font-black uppercase text-stone-400">Fornecedor da nota de origem</p>
                                    <p className="mt-2 text-lg font-black text-[#1A1A1A]">{selectedEntryInvoice?.emitente_nome || "Nenhuma NF-e de entrada selecionada"}</p>
                                    <p className="mt-1 text-sm font-medium text-stone-500">{selectedEntryInvoice?.emitente_cnpj || "CNPJ pendente"}</p>
                                    {referencedKey && (
                                        <p className="mt-3 break-all rounded-xl bg-white p-3 font-mono text-xs font-bold text-stone-600">{referencedKey}</p>
                                    )}
                                </div>
                            ) : (
                                <>
                                    <div className="flex w-fit gap-1 rounded-xl border border-stone-200 bg-stone-100 p-1">
                                        <button
                                            type="button"
                                            onClick={() => setParticipantMode("search")}
                                            className={`rounded-lg px-3 py-2 text-xs font-black transition ${participantMode === "search" ? "bg-[#1A1A1A] text-[#FACC15] shadow-sm" : "text-stone-700 hover:bg-stone-200"}`}
                                        >
                                            Buscar cadastro
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setParticipantMode("manual")}
                                            className={`rounded-lg px-3 py-2 text-xs font-black transition ${participantMode === "manual" ? "bg-[#1A1A1A] text-[#FACC15] shadow-sm" : "text-stone-700 hover:bg-stone-200"}`}
                                        >
                                            Novo participante
                                        </button>
                                    </div>

                                    {participantClientFeedback && (
                                        <div className={`rounded-xl border px-3 py-2 text-xs font-bold ${participantClientFeedback.type === "success" ? "border-green-200 bg-green-50 text-green-700" : "border-red-200 bg-red-50 text-red-700"}`}>
                                            {participantClientFeedback.message}
                                        </div>
                                    )}

                                    {participantMode === "search" && (
                                        <div className="rounded-2xl border border-stone-100 bg-[#F8F7F2] p-4">
                                            <label className={participantLabelClass}>Buscar por nome, CPF/CNPJ ou telefone</label>
                                            <div className="relative mt-1">
                                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" size={16} />
                                                <input
                                                    value={participantSearch}
                                                    onChange={(e) => {
                                                        setParticipantSearch(e.target.value);
                                                        setParticipantSearchLocked(false);
                                                    }}
                                                    className={`${participantFieldClass} !border-amber-300 !bg-amber-100 py-2 pl-10 pr-3`}
                                                    placeholder="Digite ao menos 2 caracteres"
                                                />
                                                {searchingClients && <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-stone-400" size={16} />}
                                            </div>

                                            {clientResults.length > 0 && (
                                                <div className="mt-3 grid grid-cols-1 gap-2">
                                                    {clientResults.map((client) => (
                                                        <button
                                                            key={client.id}
                                                            type="button"
                                                            onClick={() => selectClient(client)}
                                                            className="rounded-xl border border-stone-200 bg-white p-3 text-left transition hover:border-[#FACC15]"
                                                        >
                                                            <p className="font-black text-[#1A1A1A]">{client.nome}</p>
                                                            <p className="mt-1 text-xs font-medium text-stone-500">{client.cpf_cnpj || "Sem documento"} | {client.whatsapp || "Sem telefone"}</p>
                                                        </button>
                                                    ))}
                                                </div>
                                            )}

                                            {!searchingClients && participantSearch.trim().length >= 2 && clientResults.length === 0 && !participantSearchLocked && (
                                                <p className="mt-3 rounded-lg border border-stone-200 bg-white px-3 py-2 text-xs font-semibold text-stone-600">
                                                    Nenhum cliente encontrado.
                                                </p>
                                            )}
                                        </div>
                                    )}

                                    <ParticipantForm
                                        participant={participant}
                                        setParticipant={setParticipant}
                                        fieldClass={participantFieldClass}
                                        labelClass={participantLabelClass}
                                        loadingCep={loadingCep}
                                        buscaCep={buscaCepParticipante}
                                    />

                                    {participantMode === "manual" && (
                                        <div className="flex justify-end">
                                            <button
                                                type="button"
                                                onClick={handleSaveParticipantClient}
                                                disabled={savingParticipantClient}
                                                className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-xs font-black text-stone-800 transition hover:border-stone-400 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
                                            >
                                                {savingParticipantClient ? "Salvando..." : "Salvar cliente"}
                                            </button>
                                        </div>
                                    )}
                                </>
                            )}
                        </section>
                    )}

                    {step === "items" && (
                        <section className="space-y-5">
                            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                                <div>
                                    <h2 className="text-lg font-black text-[#1A1A1A]">Itens da NF-e</h2>
                                    <p className="text-sm text-stone-500">
                                        {usesOriginItems
                                            ? "Selecione os itens da nota de origem e as quantidades desta emissão."
                                            : usesAdvancedOriginItems
                                                ? "Selecione e edite o CFOP dos itens da NF-e de origem. Adicione itens extras abaixo se necessário."
                                            : "Tributação e CFOP são tratados por item."}
                                    </p>
                                </div>
                                {!usesOriginItems && !usesAdvancedOriginItems && (
                                    <button
                                        type="button"
                                        onClick={() => setItems((current) => [...current, { ...makeItem(), cfop: suggestedCfop }])}
                                        className="flex w-fit items-center gap-2 rounded-xl bg-[#1A1A1A] px-4 py-2 text-xs font-black text-[#FACC15] transition hover:bg-black"
                                    >
                                        <Package size={16} /> Adicionar item
                                    </button>
                                )}
                            </div>

                            {usesOriginItems || usesAdvancedOriginItems ? (
                                <>
                                    <ReturnItemsTable
                                        items={returnItems}
                                        loading={loadingEntryItems}
                                        toggleItem={toggleReturnItem}
                                        updateQty={updateReturnQty}
                                        updateCfop={!isImpartsReturn && !isBelenzierReturn && (operation === "return" || usesAdvancedOriginItems) ? updateReturnCfop : undefined}
                                        isImparts={isImpartsReturn}
                                        isBelenzier={isBelenzierReturn}
                                        mode={(isRetornoConsertoMvp || isRetornoGarantiaMvp || isRetornoDepositoMvp) ? "retorno" : "devolucao"}
                                    />
                                    {operation === "return" && (
                                        <div className="mt-3 space-y-4 rounded-2xl border border-amber-200 bg-amber-50 p-4">
                                            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                                                <div>
                                                    <p className="text-sm font-black text-[#1A1A1A]">{isBelenzierReturn ? "Devolução – Belenzier" : isImpartsReturn ? "Devolução – Imparts" : "Ajustes da devolução completa"}</p>
                                                    <p className="mt-1 text-xs font-medium text-stone-600">
                                                        {isBelenzierReturn ? "NF-e normal, CFOP 5949; ICMS, PIS e COFINS zerados; IBS/CBS conforme a origem." : isImpartsReturn ? "Selecione itens com CFOP de origem 5403 e ICMS-ST. A devolução utiliza CFOP 5411, ICMS próprio e ICMS-ST zerado." : "Estes valores são opcionais e só afetam esta emissão completa."}
                                                    </p>
                                                </div>
                                                {!isImpartsReturn && digits(selectedEntryInvoice?.numero || "") === "519243" && (
                                                    <button
                                                        type="button"
                                                        onClick={applySupplierReturnInstructions}
                                                        className="rounded-xl bg-[#1A1A1A] px-4 py-2 text-xs font-black text-[#FACC15] transition hover:bg-black"
                                                    >
                                                        Aplicar instrução do fornecedor
                                                    </button>
                                                )}
                                            </div>
                                            {isBelenzierReturn && <label className="block text-sm font-bold">CSOSN orientado pelo contador<select className={fieldClass} value={belenzierCsosn} onChange={(event) => setBelenzierCsosn(event.target.value === "400" ? "400" : event.target.value === "900" ? "900" : "")}><option value="">Selecione</option><option value="400">400</option><option value="900">900</option></select></label>}
                                            {!isBelenzierReturn && <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                                                {!isImpartsReturn && <label className="flex items-start gap-3 rounded-xl border border-amber-200 bg-white p-3">
                                                    <input
                                                        type="checkbox"
                                                        checked={returnZeroIcms}
                                                        onChange={(event) => setReturnZeroIcms(event.target.checked)}
                                                        className="mt-1 h-4 w-4 accent-[#1A1A1A]"
                                                    />
                                                    <span>
                                                        <span className="block text-xs font-black text-[#1A1A1A]">Zerar bases e valores de ICMS e ICMS-ST</span>
                                                        <span className="mt-1 block text-[11px] font-medium text-stone-500">Os valores informativos do rodapé permanecem como texto complementar.</span>
                                                    </span>
                                                </label>}
                                                <div className="rounded-xl border border-amber-200 bg-white p-3">
                                                    <label className={labelClass}>{isImpartsReturn ? "Outras despesas orientadas pela Imparts (R$)" : "Outras despesas / IPI (vOutro)"}</label>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        step="0.01"
                                                        value={isImpartsReturn ? impartsExpenses : returnOtherExpenses}
                                                        onChange={(event) => isImpartsReturn ? setImpartsExpenses(event.target.value) : setReturnOtherExpenses(Number(event.target.value || 0))}
                                                        className={fieldClass}
                                                    />
                                                </div>
                                            </div>}
                                        </div>
                                    )}
                                    {usesAdvancedOriginItems && (
                                        <div className="mt-2 space-y-3">
                                            <div className="flex items-center justify-between">
                                                <div>
                                                    <p className="text-sm font-black text-[#1A1A1A]">Itens adicionais</p>
                                                    <p className="text-xs text-stone-500">Itens extras além dos carregados da nota de origem.</p>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => setAdvancedExtraItems((current) => [...current, makeItem()])}
                                                    className="flex w-fit items-center gap-2 rounded-xl bg-[#1A1A1A] px-4 py-2 text-xs font-black text-[#FACC15] transition hover:bg-black"
                                                >
                                                    <Package size={16} /> Adicionar item
                                                </button>
                                            </div>
                                            {advancedExtraItems.length === 0 ? (
                                                <p className="rounded-xl border border-stone-100 bg-stone-50 p-4 text-sm font-medium text-stone-400">
                                                    Nenhum item adicional. Clique em &quot;Adicionar item&quot; para incluir.
                                                </p>
                                            ) : (
                                                <div className="space-y-3">
                                                    {advancedExtraItems.map((item, index) => (
                                                        <div key={item.id} className="rounded-2xl border border-stone-100 bg-[#F8F7F2] p-4">
                                                            <div className="mb-3 flex items-center justify-between">
                                                                <p className="text-sm font-black text-[#1A1A1A]">Item adicional {index + 1}</p>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => setAdvancedExtraItems((current) => current.filter((i) => i.id !== item.id))}
                                                                    className="text-xs font-black text-red-500"
                                                                >
                                                                    Remover
                                                                </button>
                                                            </div>
                                                            <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
                                                                <div className="xl:col-span-12">
                                                                    <label className={itemLabelClass}>Descrição</label>
                                                                    <div className="relative">
                                                                        <input
                                                                            value={item.descricao}
                                                                            onChange={(e) => updateAdvancedExtraItem(item.id, { descricao: e.target.value, codigo: item.codigo && item.descricao !== e.target.value ? "" : item.codigo })}
                                                                            onFocus={() => setFocusedItemId(item.id)}
                                                                            onBlur={() => setTimeout(() => setFocusedItemId(null), 180)}
                                                                            className={`${itemFieldClass} !border-amber-300 !bg-amber-100`}
                                                                            placeholder="Buscar peça do estoque..."
                                                                        />
                                                                        {focusedItemId === item.id && (
                                                                            <div className="absolute left-0 top-full z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-stone-200 bg-white p-2 shadow-xl">
                                                                                <ProductLookup
                                                                                    query={item.descricao}
                                                                                    onSelect={(product) => selectProductForItem(item.id, product)}
                                                                                />
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                                <div className="xl:col-span-3">
                                                                    <label className={itemLabelClass}>NCM</label>
                                                                    <input value={item.ncm} onChange={(e) => updateAdvancedExtraItem(item.id, { ncm: digits(e.target.value).slice(0, 8) })} className={itemFieldClass} />
                                                                </div>
                                                                <div className="xl:col-span-3">
                                                                    <label className={itemLabelClass}>CFOP</label>
                                                                    <input value={item.cfop} onChange={(e) => updateAdvancedExtraItem(item.id, { cfop: digits(e.target.value).slice(0, 4) })} className={itemFieldClass} />
                                                                </div>
                                                                <div className="xl:col-span-2">
                                                                    <label className={itemLabelClass}>UN</label>
                                                                    <input value={item.unidade} onChange={(e) => updateAdvancedExtraItem(item.id, { unidade: e.target.value.toUpperCase().slice(0, 6) })} className={itemFieldClass} />
                                                                </div>
                                                                <div className="xl:col-span-2">
                                                                    <label className={itemLabelClass}>Qtd</label>
                                                                    <input type="number" value={item.quantidade} onChange={(e) => updateAdvancedExtraItem(item.id, { quantidade: Number(e.target.value) })} className={itemFieldClass} />
                                                                </div>
                                                                <div className="xl:col-span-2">
                                                                    <label className={itemLabelClass}>Valor</label>
                                                                    <input type="number" step="0.01" value={item.valor_unitario} onChange={(e) => updateAdvancedExtraItem(item.id, { valor_unitario: Number(e.target.value) })} className={itemFieldClass} />
                                                                </div>
                                                            </div>
                                                            <div className="mt-3 grid grid-cols-1 gap-3 xl:grid-cols-12">
                                                                <div className="xl:col-span-3">
                                                                    <label className={itemLabelClass}>CSOSN/CST</label>
                                                                    <input value={item.csosn} onChange={(e) => updateAdvancedExtraItem(item.id, { csosn: e.target.value })} className={itemFieldClass} />
                                                                </div>
                                                                <div className="xl:col-span-5">
                                                                    <label className={itemLabelClass}>Origem</label>
                                                                    <select value={item.origem} onChange={(e) => updateAdvancedExtraItem(item.id, { origem: e.target.value })} className={itemFieldClass}>
                                                                        <option value="0">0 - Nacional</option>
                                                                        <option value="1">1 - Estrangeira direta</option>
                                                                        <option value="2">2 - Estrangeira mercado interno</option>
                                                                    </select>
                                                                </div>
                                                                <div className="rounded-xl bg-white p-4 xl:col-span-4">
                                                                    <p className="text-[10px] font-black uppercase text-stone-400">Total do item</p>
                                                                    <p className="mt-1 text-2xl font-black text-[#1A1A1A]">{money(item.quantidade * item.valor_unitario)}</p>
                                                                </div>
                                                            </div>
                                                            <div className="mt-4 space-y-3 rounded-xl border border-stone-200 bg-white p-3">
                                                                <p className="text-[11px] font-black uppercase tracking-wide text-stone-500">Tributação avançada</p>
                                                                <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
                                                                    <div className="xl:col-span-3"><label className={itemLabelClass}>CEST</label><input value={item.cest || ""} onChange={(e) => updateAdvancedExtraItem(item.id, { cest: e.target.value })} className={itemFieldClass} /></div>
                                                                    <div className="xl:col-span-3"><label className={itemLabelClass}>cBenef</label><input value={item.cbenef || ""} onChange={(e) => updateAdvancedExtraItem(item.id, { cbenef: e.target.value })} className={itemFieldClass} /></div>
                                                                    <div className="xl:col-span-3"><label className={itemLabelClass}>IPI CST</label><input value={item.ipi_cst || ""} onChange={(e) => updateAdvancedExtraItem(item.id, { ipi_cst: e.target.value })} className={itemFieldClass} /></div>
                                                                    <div className="xl:col-span-3"><label className={itemLabelClass}>IPI cEnq</label><input value={item.ipi_cenq || ""} onChange={(e) => updateAdvancedExtraItem(item.id, { ipi_cenq: e.target.value })} className={itemFieldClass} /></div>
                                                                    <div className="xl:col-span-4"><label className={itemLabelClass}>Base IPI</label><input type="number" step="0.01" value={item.ipi_base ?? 0} onChange={(e) => updateAdvancedExtraItem(item.id, { ipi_base: Number(e.target.value) })} className={itemFieldClass} /></div>
                                                                    <div className="xl:col-span-4"><label className={itemLabelClass}>Alíquota IPI</label><input type="number" step="0.01" value={item.ipi_aliquota ?? 0} onChange={(e) => updateAdvancedExtraItem(item.id, { ipi_aliquota: Number(e.target.value) })} className={itemFieldClass} /></div>
                                                                    <div className="xl:col-span-4"><label className={itemLabelClass}>Valor IPI</label><input type="number" step="0.01" value={item.ipi_valor ?? 0} onChange={(e) => updateAdvancedExtraItem(item.id, { ipi_valor: Number(e.target.value) })} className={itemFieldClass} /></div>
                                                                    <div className="xl:col-span-3"><label className={itemLabelClass}>PIS CST</label><input value={item.pis_cst || "99"} onChange={(e) => updateAdvancedExtraItem(item.id, { pis_cst: e.target.value })} className={itemFieldClass} /></div>
                                                                    <div className="xl:col-span-3"><label className={itemLabelClass}>Base PIS</label><input type="number" step="0.01" value={item.pis_base ?? 0} onChange={(e) => updateAdvancedExtraItem(item.id, { pis_base: Number(e.target.value) })} className={itemFieldClass} /></div>
                                                                    <div className="xl:col-span-3"><label className={itemLabelClass}>Alíquota PIS</label><input type="number" step="0.01" value={item.pis_aliquota ?? 0} onChange={(e) => updateAdvancedExtraItem(item.id, { pis_aliquota: Number(e.target.value) })} className={itemFieldClass} /></div>
                                                                    <div className="xl:col-span-3"><label className={itemLabelClass}>Valor PIS</label><input type="number" step="0.01" value={item.pis_valor ?? 0} onChange={(e) => updateAdvancedExtraItem(item.id, { pis_valor: Number(e.target.value) })} className={itemFieldClass} /></div>
                                                                    <div className="xl:col-span-3"><label className={itemLabelClass}>COFINS CST</label><input value={item.cofins_cst || "99"} onChange={(e) => updateAdvancedExtraItem(item.id, { cofins_cst: e.target.value })} className={itemFieldClass} /></div>
                                                                    <div className="xl:col-span-3"><label className={itemLabelClass}>Base COFINS</label><input type="number" step="0.01" value={item.cofins_base ?? 0} onChange={(e) => updateAdvancedExtraItem(item.id, { cofins_base: Number(e.target.value) })} className={itemFieldClass} /></div>
                                                                    <div className="xl:col-span-3"><label className={itemLabelClass}>Alíquota COFINS</label><input type="number" step="0.01" value={item.cofins_aliquota ?? 0} onChange={(e) => updateAdvancedExtraItem(item.id, { cofins_aliquota: Number(e.target.value) })} className={itemFieldClass} /></div>
                                                                    <div className="xl:col-span-3"><label className={itemLabelClass}>Valor COFINS</label><input type="number" step="0.01" value={item.cofins_valor ?? 0} onChange={(e) => updateAdvancedExtraItem(item.id, { cofins_valor: Number(e.target.value) })} className={itemFieldClass} /></div>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </>
                            ) : (
                            <div className="space-y-3">
                                {items.map((item, index) => (
                                    <div key={item.id} className="rounded-2xl border border-stone-100 bg-[#F8F7F2] p-4">
                                        <div className="mb-3 flex items-center justify-between">
                                            <p className="text-sm font-black text-[#1A1A1A]">Item {index + 1}</p>
                                            <button
                                                type="button"
                                                onClick={() => setItems((current) => current.filter((currentItem) => currentItem.id !== item.id))}
                                                className="text-xs font-black text-red-500 disabled:opacity-30"
                                                disabled={items.length === 1}
                                            >
                                                Remover
                                            </button>
                                        </div>

                                        <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
                                            <div className="xl:col-span-12">
                                                <label className={itemLabelClass}>Descrição</label>
                                                <div className="relative">
                                                    <input
                                                        value={item.descricao}
                                                        onChange={(e) => updateItem(item.id, { descricao: e.target.value, codigo: item.codigo && item.descricao !== e.target.value ? "" : item.codigo })}
                                                        onFocus={() => setFocusedItemId(item.id)}
                                                        onBlur={() => setTimeout(() => setFocusedItemId(null), 180)}
                                                        className={`${itemFieldClass} !border-amber-300 !bg-amber-100`}
                                                        placeholder="Buscar peça do estoque..."
                                                    />
                                                    {focusedItemId === item.id && (
                                                        <div className="absolute left-0 top-full z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-stone-200 bg-white p-2 shadow-xl">
                                                            <ProductLookup
                                                                query={item.descricao}
                                                                onSelect={(product) => selectProductForItem(item.id, product)}
                                                            />
                                                        </div>
                                                    )}
                                                </div>
                                            </div>

                                            <div className="xl:col-span-3">
                                                <label className={itemLabelClass}>NCM</label>
                                                <input value={item.ncm} onChange={(e) => updateItem(item.id, { ncm: digits(e.target.value).slice(0, 8) })} className={itemFieldClass} />
                                            </div>

                                            <div className="xl:col-span-3">
                                                <label className={itemLabelClass}>CFOP</label>
                                                <input
                                                    value={item.cfop}
                                                    onChange={(e) => updateItem(item.id, { cfop: digits(e.target.value).slice(0, 4) })}
                                                    readOnly={operation !== "advanced"}
                                                    className={`${itemFieldClass} ${operation !== "advanced" ? "bg-stone-100 text-stone-500" : ""}`}
                                                />
                                            </div>

                                            <div className="xl:col-span-2">
                                                <label className={itemLabelClass}>UN</label>
                                                <input value={item.unidade} onChange={(e) => updateItem(item.id, { unidade: e.target.value.toUpperCase().slice(0, 6) })} className={itemFieldClass} />
                                            </div>

                                            <div className="xl:col-span-2">
                                                <label className={itemLabelClass}>Qtd</label>
                                                <input type="number" value={item.quantidade} onChange={(e) => updateItem(item.id, { quantidade: Number(e.target.value) })} className={itemFieldClass} />
                                            </div>

                                            <div className="xl:col-span-2">
                                                <label className={itemLabelClass}>Valor</label>
                                                <input type="number" step="0.01" value={item.valor_unitario} onChange={(e) => updateItem(item.id, { valor_unitario: Number(e.target.value) })} className={itemFieldClass} />
                                            </div>
                                        </div>

                                        <div className="mt-3 grid grid-cols-1 gap-3 xl:grid-cols-12">
                                            <div className="xl:col-span-3">
                                                <label className={itemLabelClass}>CSOSN/CST</label>
                                                <input value={item.csosn} onChange={(e) => updateItem(item.id, { csosn: e.target.value })} className={itemFieldClass} />
                                            </div>
                                            <div className="xl:col-span-5">
                                                <label className={itemLabelClass}>Origem</label>
                                                <select value={item.origem} onChange={(e) => updateItem(item.id, { origem: e.target.value })} className={itemFieldClass}>
                                                    <option value="0">0 - Nacional</option>
                                                    <option value="1">1 - Estrangeira direta</option>
                                                    <option value="2">2 - Estrangeira mercado interno</option>
                                                </select>
                                            </div>
                                            <div className="rounded-xl bg-white p-4 xl:col-span-4">
                                                <p className="text-[10px] font-black uppercase text-stone-400">Total do item</p>
                                                <p className="mt-1 text-2xl font-black text-[#1A1A1A]">{money(item.quantidade * item.valor_unitario)}</p>
                                            </div>
                                        </div>

                                        {operation === "advanced" && (
                                            <div className="mt-4 space-y-3 rounded-xl border border-stone-200 bg-white p-3">
                                                <p className="text-[11px] font-black uppercase tracking-wide text-stone-500">Tributação avançada</p>
                                                <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
                                                    <div className="xl:col-span-3">
                                                        <label className={itemLabelClass}>CEST</label>
                                                        <input value={item.cest || ""} onChange={(e) => updateItem(item.id, { cest: e.target.value })} className={itemFieldClass} />
                                                    </div>
                                                    <div className="xl:col-span-3">
                                                        <label className={itemLabelClass}>cBenef</label>
                                                        <input value={item.cbenef || ""} onChange={(e) => updateItem(item.id, { cbenef: e.target.value })} className={itemFieldClass} />
                                                    </div>
                                                    <div className="xl:col-span-3">
                                                        <label className={itemLabelClass}>IPI CST</label>
                                                        <input value={item.ipi_cst || ""} onChange={(e) => updateItem(item.id, { ipi_cst: e.target.value })} className={itemFieldClass} />
                                                    </div>
                                                    <div className="xl:col-span-3">
                                                        <label className={itemLabelClass}>IPI cEnq</label>
                                                        <input value={item.ipi_cenq || ""} onChange={(e) => updateItem(item.id, { ipi_cenq: e.target.value })} className={itemFieldClass} />
                                                    </div>
                                                    <div className="xl:col-span-4">
                                                        <label className={itemLabelClass}>Base IPI</label>
                                                        <input type="number" step="0.01" value={item.ipi_base ?? 0} onChange={(e) => updateItem(item.id, { ipi_base: Number(e.target.value) })} className={itemFieldClass} />
                                                    </div>
                                                    <div className="xl:col-span-4">
                                                        <label className={itemLabelClass}>Alíquota IPI</label>
                                                        <input type="number" step="0.01" value={item.ipi_aliquota ?? 0} onChange={(e) => updateItem(item.id, { ipi_aliquota: Number(e.target.value) })} className={itemFieldClass} />
                                                    </div>
                                                    <div className="xl:col-span-4">
                                                        <label className={itemLabelClass}>Valor IPI</label>
                                                        <input type="number" step="0.01" value={item.ipi_valor ?? 0} onChange={(e) => updateItem(item.id, { ipi_valor: Number(e.target.value) })} className={itemFieldClass} />
                                                    </div>
                                                    <div className="xl:col-span-3">
                                                        <label className={itemLabelClass}>PIS CST</label>
                                                        <input value={item.pis_cst || "99"} onChange={(e) => updateItem(item.id, { pis_cst: e.target.value })} className={itemFieldClass} />
                                                    </div>
                                                    <div className="xl:col-span-3">
                                                        <label className={itemLabelClass}>Base PIS</label>
                                                        <input type="number" step="0.01" value={item.pis_base ?? 0} onChange={(e) => updateItem(item.id, { pis_base: Number(e.target.value) })} className={itemFieldClass} />
                                                    </div>
                                                    <div className="xl:col-span-3">
                                                        <label className={itemLabelClass}>Alíquota PIS</label>
                                                        <input type="number" step="0.01" value={item.pis_aliquota ?? 0} onChange={(e) => updateItem(item.id, { pis_aliquota: Number(e.target.value) })} className={itemFieldClass} />
                                                    </div>
                                                    <div className="xl:col-span-3">
                                                        <label className={itemLabelClass}>Valor PIS</label>
                                                        <input type="number" step="0.01" value={item.pis_valor ?? 0} onChange={(e) => updateItem(item.id, { pis_valor: Number(e.target.value) })} className={itemFieldClass} />
                                                    </div>
                                                    <div className="xl:col-span-3">
                                                        <label className={itemLabelClass}>COFINS CST</label>
                                                        <input value={item.cofins_cst || "99"} onChange={(e) => updateItem(item.id, { cofins_cst: e.target.value })} className={itemFieldClass} />
                                                    </div>
                                                    <div className="xl:col-span-3">
                                                        <label className={itemLabelClass}>Base COFINS</label>
                                                        <input type="number" step="0.01" value={item.cofins_base ?? 0} onChange={(e) => updateItem(item.id, { cofins_base: Number(e.target.value) })} className={itemFieldClass} />
                                                    </div>
                                                    <div className="xl:col-span-3">
                                                        <label className={itemLabelClass}>Alíquota COFINS</label>
                                                        <input type="number" step="0.01" value={item.cofins_aliquota ?? 0} onChange={(e) => updateItem(item.id, { cofins_aliquota: Number(e.target.value) })} className={itemFieldClass} />
                                                    </div>
                                                    <div className="xl:col-span-3">
                                                        <label className={itemLabelClass}>Valor COFINS</label>
                                                        <input type="number" step="0.01" value={item.cofins_valor ?? 0} onChange={(e) => updateItem(item.id, { cofins_valor: Number(e.target.value) })} className={itemFieldClass} />
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                ))}
                            </div>
                            )}
                        </section>
                    )}

                    {step === "transport" && (
                        <section className="space-y-5">
                            <div>
                                <h2 className="text-lg font-black text-[#1A1A1A]">Transporte e observações</h2>
                                <p className="text-sm text-stone-500">Preencha frete, volumes e textos fiscais/comerciais.</p>
                            </div>

                            <div className="rounded-2xl border border-stone-100 bg-[#F8F7F2] p-4">
                                <label className={labelClass}>Modalidade do frete</label>
                                <select value={modFrete} onChange={(e) => setModFrete(e.target.value)} className={fieldClass}>
                                    <option value="9">9 - Sem ocorrência de transporte</option>
                                    <option value="0">0 - Por conta do emitente</option>
                                    <option value="1">1 - Por conta do destinatário</option>
                                    <option value="2">2 - Por conta de terceiros</option>
                                    <option value="3">3 - Transporte próprio por conta do remetente</option>
                                    <option value="4">4 - Transporte próprio por conta do destinatário</option>
                                </select>

                                {modFrete !== "9" && (
                                    <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
                                        <div>
                                            <label className={labelClass}>Transportadora</label>
                                            <input value={carrierName} onChange={(e) => setCarrierName(e.target.value)} className={fieldClass} />
                                        </div>
                                        <div>
                                            <label className={labelClass}>CPF/CNPJ</label>
                                            <input value={carrierDoc} onChange={(e) => setCarrierDoc(e.target.value)} className={fieldClass} />
                                        </div>
                                        <div>
                                            <label className={labelClass}>Volumes</label>
                                            <input value={volumes} onChange={(e) => setVolumes(e.target.value)} className={fieldClass} />
                                        </div>
                                    </div>
                                )}
                            </div>

                            {operation === "advanced" && (
                                <div className="rounded-2xl border border-stone-100 bg-[#F8F7F2] p-4 space-y-4">
                                    <div>
                                        <h3 className="text-sm font-black text-[#1A1A1A]">Parâmetros fiscais da operação</h3>
                                        <p className="text-xs text-stone-500">Esses dados influenciam a emissão e a auditoria por IA.</p>
                                    </div>
                                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                                        <div>
                                            <label className={labelClass}>Tipo da compra (indPres)</label>
                                            <select value={String(indPres)} onChange={(e) => setIndPres(Number(e.target.value))} className={fieldClass}>
                                                <option value="0">0 - Não se aplica</option>
                                                <option value="1">1 - Operação presencial</option>
                                                <option value="2">2 - Não presencial (internet)</option>
                                                <option value="3">3 - Teleatendimento</option>
                                                <option value="4">4 - Entrega em domicílio</option>
                                                <option value="5">5 - Presencial fora do estabelecimento</option>
                                                <option value="9">9 - Não presencial (outros)</option>
                                            </select>
                                        </div>
                                        <div>
                                            <label className={labelClass}>Tem intermediário? (indIntermed)</label>
                                            <select value={String(indIntermed)} onChange={(e) => setIndIntermed(Number(e.target.value) as 0 | 1)} className={fieldClass}>
                                                <option value="0">0 - Sem intermediário</option>
                                                <option value="1">1 - Com intermediário</option>
                                            </select>
                                        </div>
                                        <div>
                                            <label className={labelClass}>Consumidor final (indFinal)</label>
                                            <select value={String(indFinal)} onChange={(e) => setIndFinal(Number(e.target.value) as 0 | 1)} className={fieldClass}>
                                                <option value="1">1 - Sim</option>
                                                <option value="0">0 - Não</option>
                                            </select>
                                        </div>
                                        <div>
                                            <label className={labelClass}>Forma de pagamento</label>
                                            <select value={meioPagamento} onChange={(e) => setMeioPagamento(e.target.value)} className={fieldClass}>
                                                <option value="90">90 - Sem pagamento</option>
                                                <option value="01">01 - Dinheiro</option>
                                                <option value="03">03 - Cartão de crédito</option>
                                                <option value="04">04 - Cartão de débito</option>
                                                <option value="05">05 - Crédito loja</option>
                                                <option value="10">10 - Vale alimentação</option>
                                                <option value="11">11 - Vale refeição</option>
                                                <option value="15">15 - Boleto bancário</option>
                                                <option value="17">17 - PIX</option>
                                                <option value="18">18 - Transferência/depósito</option>
                                                <option value="99">99 - Outros</option>
                                            </select>
                                        </div>
                                    </div>

                                    {indIntermed === 1 && (
                                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                                            <div>
                                                <label className={labelClass}>CNPJ do intermediador</label>
                                                <input value={intermediadorCnpj} onChange={(e) => setIntermediadorCnpj(e.target.value)} className={fieldClass} />
                                            </div>
                                            <div>
                                                <label className={labelClass}>ID cadastro no intermediador</label>
                                                <input value={intermediadorIdCadastro} onChange={(e) => setIntermediadorIdCadastro(e.target.value)} className={fieldClass} />
                                            </div>
                                        </div>
                                    )}

                                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                                        <div>
                                            <label className={labelClass}>Valor frete</label>
                                            <input type="number" step="0.01" value={valorFrete} onChange={(e) => setValorFrete(Number(e.target.value || 0))} className={fieldClass} />
                                        </div>
                                        <div>
                                            <label className={labelClass}>Valor seguro</label>
                                            <input type="number" step="0.01" value={valorSeguro} onChange={(e) => setValorSeguro(Number(e.target.value || 0))} className={fieldClass} />
                                        </div>
                                        <div>
                                            <label className={labelClass}>Valor desconto</label>
                                            <input type="number" step="0.01" value={valorDesconto} onChange={(e) => setValorDesconto(Number(e.target.value || 0))} className={fieldClass} />
                                        </div>
                                        <div>
                                            <label className={labelClass}>Outras despesas</label>
                                            <input type="number" step="0.01" value={valorOutrasDespesas} onChange={(e) => setValorOutrasDespesas(Number(e.target.value || 0))} className={fieldClass} />
                                        </div>
                                    </div>
                                </div>
                            )}

                            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                <div>
                                    <label className={labelClass}>
                                        {isRemessaGarantiaMvp
                                            ? "Dados adicionais — informe a NF de origem da Scherer *"
                                            : "Observações comerciais"}
                                    </label>
                                    <textarea value={infCpl} onChange={(e) => setInfCpl(e.target.value)} rows={6} className={`${fieldClass} resize-none`} />
                                </div>
                                <div>
                                    <label className={labelClass}>Observações fiscais</label>
                                    <textarea value={infAdFisco} onChange={(e) => setInfAdFisco(e.target.value)} rows={6} className={`${fieldClass} resize-none`} />
                                </div>
                            </div>
                        </section>
                    )}

                    {step === "review" && (
                        <section className="space-y-5">
                            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                                <div>
                                    <h2 className="text-lg font-black text-[#1A1A1A]">{"Revis\u00e3o fiscal"}</h2>
                                    <p className="text-sm text-stone-500">
                                        {isEmissionSupported || operation === "return"
                                            ? "Confira todos os dados antes de transmitir a NF-e."
                                            : "Confira o rascunho. Esta finalidade ainda n\u00e3o transmite NF-e."}
                                    </p>
                                </div>
                                {operation === "advanced" && aiAuditLoading && (
                                    <span className="inline-flex items-center gap-2 rounded-xl border border-blue-100 bg-blue-50 px-3 py-2 text-xs font-black text-blue-700">
                                        <Loader2 size={14} className="animate-spin" />
                                        Contador virtual analisando a nota...
                                    </span>
                                )}
                            </div>

                            {pending.length > 0 ? (
                                <div className="rounded-2xl border border-red-100 bg-red-50 p-4">
                                    <p className="font-black text-red-700">{"Pend\u00eancias bloqueantes"}</p>
                                    <div className="mt-2 space-y-1">
                                        {pending.map((issue) => (
                                            <p key={issue} className="text-sm font-medium text-red-700">- {issue}</p>
                                        ))}
                                    </div>
                                </div>
                            ) : (
                                <div className="rounded-2xl border border-green-100 bg-green-50 p-4">
                                    <p className="flex items-center gap-2 font-black text-green-700"><CheckCircle size={18} /> {"Rascunho sem pend\u00eancias estruturais."}</p>
                                </div>
                            )}

                            {aiAudit && (
                                <div className="rounded-2xl border border-blue-100 bg-blue-50 p-4">
                                    <p className="font-black text-blue-700">Auditoria por IA</p>
                                    <p className="mt-1 whitespace-pre-line text-sm font-medium text-blue-700">{formatAiAuditForDisplay(aiAudit)}</p>
                                    <button
                                        type="button"
                                        onClick={sendAuditToWhatsApp}
                                        className="mt-3 inline-flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-xs font-black text-green-700 hover:bg-green-100"
                                    >
                                        <MessageCircle size={14} />
                                        Enviar para contador no WhatsApp
                                    </button>
                                    {/* Debug UI (temporariamente oculto):
                                        Botões de copiar/exportar payload da auditoria IA.
                                        Mantido comentado para reativação futura sem retrabalho.
                                    {operation === "advanced" && lastAiAuditPayload && (
                                        <div className="mt-2 flex flex-wrap items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={copyAiAuditPayload}
                                                className="inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-white px-3 py-2 text-xs font-black text-blue-700 hover:bg-blue-50"
                                            >
                                                <Copy size={14} />
                                                Copiar payload da IA
                                            </button>
                                            <button
                                                type="button"
                                                onClick={exportAiAuditPayload}
                                                className="inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-white px-3 py-2 text-xs font-black text-blue-700 hover:bg-blue-50"
                                            >
                                                <FileText size={14} />
                                                Exportar payload (.json)
                                            </button>
                                        </div>
                                    )}
                                    */}
                                    <div
                                        className={`mt-3 rounded-lg border px-3 py-2 text-xs font-bold ${
                                            aiAuditStatus === "inconsistente"
                                                ? "border-amber-200 bg-amber-50 text-amber-800"
                                                : "border-stone-200 bg-white text-stone-600"
                                        }`}
                                    >
                                        Aviso: A IA não substitui a revisão do contador.
                                    </div>
                                </div>
                            )}
                            {operation === "advanced" && advancedAuditReady && !aiAuditLoading && (
                                <label
                                    className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-sm font-medium transition ${
                                        advancedAuditConfirmed
                                            ? "border-stone-200 bg-stone-50 text-stone-700"
                                            : "border-amber-300 bg-amber-50/70 text-amber-900"
                                    }`}
                                >
                                    <input
                                        type="checkbox"
                                        checked={advancedAuditConfirmed}
                                        onChange={(e) => setAdvancedAuditConfirmed(e.target.checked)}
                                        className="mt-0.5 h-4 w-4 accent-[#1A1A1A]"
                                    />
                                    <span className={advancedAuditConfirmed ? "" : "animate-pulse font-semibold"}>
                                        Já verifiquei as inconsistências com meu contador e quero emitir a nota.
                                    </span>
                                </label>
                            )}

                            {usesOriginItems && (
                                <ReturnTechnicalPreview
                                    entryInvoice={selectedEntryInvoice}
                                    total={returnTotal}
                                    environment={environment}
                                    mode={(isRetornoConsertoMvp || isRetornoGarantiaMvp || isRetornoDepositoMvp) ? "retorno" : "devolucao"}
                                />
                            )}

                            {operation === "return" && (
                                <div className="rounded-2xl border border-blue-100 bg-blue-50 p-4">
                                    <p className="font-black text-blue-900">Conferência dos ajustes da devolução</p>
                                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                                        <div className="rounded-xl bg-white p-3">
                                            <p className="text-[10px] font-black uppercase text-stone-400">CFOP nos itens</p>
                                            <p className="mt-1 text-sm font-black text-[#1A1A1A]">{returnCfopSummary.join(", ") || "Pendente"}</p>
                                        </div>
                                        {isImpartsReturn ? (
                                            <div className="rounded-xl bg-white p-3"><p className="text-[10px] font-black uppercase text-stone-400">ICMS e ICMS ST</p><p className="mt-1 text-sm font-black text-[#1A1A1A]">ICMS próprio sobre os produtos; ICMS-ST zerado</p></div>
                                        ) : (returnZeroIcms || isBelenzierReturn) ? (
                                            <>
                                                <div className="rounded-xl bg-white p-3"><p className="text-[10px] font-black uppercase text-stone-400">Base ICMS</p><p className="mt-1 text-sm font-black text-[#1A1A1A]">R$ 0,00</p></div>
                                                <div className="rounded-xl bg-white p-3"><p className="text-[10px] font-black uppercase text-stone-400">Valor ICMS</p><p className="mt-1 text-sm font-black text-[#1A1A1A]">R$ 0,00</p></div>
                                                <div className="rounded-xl bg-white p-3"><p className="text-[10px] font-black uppercase text-stone-400">Base ICMS ST</p><p className="mt-1 text-sm font-black text-[#1A1A1A]">R$ 0,00</p></div>
                                                <div className="rounded-xl bg-white p-3"><p className="text-[10px] font-black uppercase text-stone-400">Valor ICMS ST</p><p className="mt-1 text-sm font-black text-[#1A1A1A]">R$ 0,00</p></div>
                                            </>
                                        ) : (
                                            <div className="rounded-xl bg-white p-3">
                                                <p className="text-[10px] font-black uppercase text-stone-400">ICMS e ICMS ST</p>
                                                <p className="mt-1 text-sm font-black text-[#1A1A1A]">Conforme NF-e de origem</p>
                                            </div>
                                        )}
                                        <div className="rounded-xl bg-white p-3">
                                            <p className="text-[10px] font-black uppercase text-stone-400">Outras despesas (vOutro)</p>
                                            <p className="mt-1 text-sm font-black text-[#1A1A1A]">{money(activeReturnExpenses)}</p>
                                        </div>
                                    </div>
                                    {!isImpartsReturn && returnZeroIcms && (
                                        <p className="mt-3 text-xs font-medium text-blue-800">
                                            Os valores fiscais acima ficam zerados; os valores informados pelo fornecedor aparecem em Informações complementares.
                                        </p>
                                    )}
                                </div>
                            )}

                            {operation === "shipment" && !isRetornoConsertoMvp && !isRetornoGarantiaMvp && (
                                <ShipmentTechnicalPreview
                                    purpose={purpose}
                                    cfop={suggestedCfop}
                                    destinationLabel={destinationLabel}
                                    items={items}
                                    total={totalItems}
                                    canEmit={isRemessaConsertoMvp || isRemessaGarantiaMvp || isRetornoConsertoMvp}
                                />
                            )}

                            {operation === "bonus" && null}

                            <DanfePreview
                                operation={currentOperation.title}
                                purpose={purpose}
                                destinationLabel={destinationLabel}
                                participant={participant}
                                items={previewItems}
                                total={displayTotal}
                                modFrete={modFrete}
                                infCpl={infCpl}
                                infAdFisco={infAdFisco}
                            />
                        </section>
                    )}

                    <div className="mt-6 flex items-center justify-between border-t border-stone-100 pt-4">
                        <button
                            type="button"
                            onClick={goBack}
                            disabled={stepIndex === 0}
                            className="flex items-center gap-2 rounded-xl border border-stone-200 bg-white px-4 py-2 text-sm font-black text-stone-600 transition hover:bg-stone-50 disabled:opacity-40"
                        >
                            <ChevronLeft size={16} /> Voltar
                        </button>

                        {step !== "review" ? (
                            <button
                                type="button"
                                onClick={goNext}
                                disabled={step === "operation" && (isSalePurposeUnavailable || isReferenceSelectionPending)}
                                className="flex items-center gap-2 rounded-xl bg-[#1A1A1A] px-4 py-2 text-sm font-black text-[#FACC15] transition hover:bg-black disabled:cursor-not-allowed disabled:opacity-40"
                            >
                                {"Pr\u00f3ximo"} <ChevronRight size={16} />
                            </button>
                        ) : (
                            <button
                                type="button"
                                disabled={pending.length > 0 || emitting || aiAuditLoading}
                                onClick={handleEmitirNFe}
                                className="flex items-center gap-2 rounded-xl bg-[#FACC15] px-4 py-2 text-sm font-black text-[#1A1A1A] transition hover:bg-yellow-300 disabled:opacity-40"
                            >
                                {(emitting || aiAuditLoading) ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                                {aiAuditLoading
                                    ? "Contador virtual analisando..."
                                    : emitting
                                        ? "Emitindo..."
                                        : operation === "advanced" && (!advancedAuditReady || !advancedAuditConfirmed)
                                            ? "Revisão final"
                                        : operation === "return"
                                            ? "Emitir NF-e de Devolução"
                                            : isVendaComumMvp
                                                ? "Emitir NF-e de Venda"
                                                : (isRemessaConsertoMvp || isRemessaGarantiaMvp)
                                                    ? "Emitir NF-e de Remessa"
                                                    : (isRetornoConsertoMvp || isRetornoGarantiaMvp)
                                                        ? "Emitir NF-e de Retorno"
                                                        : isTransferenciaMvp
                                                            ? "Emitir NF-e de Transferência"
                                                            : isBonusMvp
                                                                ? "Emitir NF-e de Bonificação/Doação"
                                                                : operation === "advanced"
                                                                    ? "Emitir NF-e assistida"
                                                                    : "Emissão indisponível"}
                            </button>
                        )}
                    </div>
                </main>

                <aside className="space-y-3">
                    <div className="rounded-2xl border border-stone-100 bg-white p-4 shadow-sm">
                        <p className="text-xs font-black uppercase text-stone-400">Resumo</p>
                        <div className="mt-3 space-y-2 text-sm">
                            <div className="flex justify-between gap-3">
                                <span className="text-stone-500">Operação</span>
                                <span className="text-right font-black text-stone-800">{currentOperation.title}</span>
                            </div>
                            <div className="flex justify-between gap-3">
                                <span className="text-stone-500">Destino</span>
                                <span className="text-right font-black text-stone-800">{destinationLabel}</span>
                            </div>
                            <div className="flex justify-between gap-3">
                                <span className="text-stone-500">Itens</span>
                                <span className="font-black text-stone-800">{usesOriginItems ? selectedReturnItems.length : items.length}</span>
                            </div>
                            <div className="border-t border-stone-100 pt-2">
                                <div className="flex justify-between gap-3">
                                    <span className="text-stone-500">Total</span>
                                    <span className="font-black text-[#1A1A1A]">{money(displayTotal)}</span>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="rounded-2xl border border-stone-100 bg-white p-4 shadow-sm">
                        <p className="flex items-center gap-2 text-sm font-black text-[#1A1A1A]"><AlertCircle size={16} /> {"Pend\u00eancias"}</p>
                        {pending.length === 0 ? (
                            <p className="mt-3 text-sm font-medium text-green-700">{"Nenhuma pend\u00eancia estrutural."}</p>
                        ) : (
                            <div className="mt-3 space-y-2">
                                {pending.slice(0, 6).map((issue) => (
                                    <p key={issue} className="rounded-xl bg-red-50 p-2 text-xs font-bold text-red-700">{issue}</p>
                                ))}
                                {pending.length > 6 && <p className="text-xs font-bold text-stone-400">+ {pending.length - 6} {"pend\u00eancia(s)"}</p>}
                            </div>
                        )}
                    </div>

                    <div className="rounded-2xl border border-stone-100 bg-white p-4 shadow-sm">
                        <p className="flex items-center gap-2 text-sm font-black text-[#1A1A1A]"><Truck size={16} /> Regra atual</p>
                        <div className="mt-3 space-y-2 text-sm font-medium text-stone-600">
                            <p>UF emitente: <strong>{companyUf || "N\u00e3o carregada"}</strong></p>
                            <p>UF participante: <strong>{participantUf || "Pendente"}</strong></p>
                            <p>{"Classifica\u00e7\u00e3o"}: <strong>{destinationLabel}</strong></p>
                            {operation === "return" ? (
                                <p>CFOP nos itens: <strong>{returnCfopSummary.join(", ") || suggestedCfop || "Pendente"}</strong></p>
                            ) : (
                                <p>CFOP sugerido: <strong>{suggestedCfop || "Modo avan\u00e7ado"}</strong></p>
                            )}
                        </div>
                    </div>

                    {isTransferDepositFlow && transferHasDifferentRoot && (
                        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 shadow-sm">
                            <p className="text-sm font-black text-amber-800">{"Alerta para dep\u00f3sito"}</p>
                            <p className="mt-2 text-xs font-medium text-amber-700">
                                {"CNPJ do destinat\u00e1rio com raiz diferente do emitente. Em dep\u00f3sito de terceiro pode ser v\u00e1lido, mas confirme com o contador antes de emitir."}
                            </p>
                        </div>
                    )}
                </aside>
            </div>
            {cloneModalOpen && (
                <CloneInvoiceModal
                    environment={environment}
                    query={cloneSearch}
                    setQuery={setCloneSearch}
                    status={cloneStatus}
                    setStatus={setCloneStatus}
                    invoices={cloneResults}
                    loading={cloneLoading}
                    onClose={() => setCloneModalOpen(false)}
                    onSelect={applyCloneInvoice}
                />
            )}
        </div>
        </div>
    );
}

function CloneInvoiceModal({
    environment,
    query,
    setQuery,
    status,
    setStatus,
    invoices,
    loading,
    onClose,
    onSelect,
}: {
    environment: "production" | "homologation";
    query: string;
    setQuery: Dispatch<SetStateAction<string>>;
    status: "authorized" | "error" | "rejected" | "all";
    setStatus: Dispatch<SetStateAction<"authorized" | "error" | "rejected" | "all">>;
    invoices: CloneInvoiceSummary[];
    loading: boolean;
    onClose: () => void;
    onSelect: (invoice: CloneInvoiceSummary) => void;
}) {
    const getCloneTaxSummary = (invoice: CloneInvoiceSummary) => {
        const detRaw = invoice.payload_json?.infNFe?.det;
        const detList = Array.isArray(detRaw) ? detRaw : detRaw ? [detRaw] : [];
        if (detList.length === 0) return null;

        let hasIpi = false;
        let hasPis = false;
        let hasCofins = false;
        let hasCest = false;
        let hasCBenef = false;

        for (const det of detList) {
            const prod = det?.prod || {};
            const imposto = det?.imposto || {};
            const ipi = imposto?.IPI || {};
            const ipiTrib = ipi?.IPITrib || {};
            const ipiNt = ipi?.IPINT || {};
            const pisOutr = imposto?.PIS?.PISOutr || {};
            const cofinsOutr = imposto?.COFINS?.COFINSOutr || {};

            if (prod?.CEST) hasCest = true;
            if (prod?.cBenef) hasCBenef = true;
            if (ipiTrib?.CST || ipiNt?.CST || ipi?.cEnq || Number(ipiTrib?.vBC || 0) > 0 || Number(ipiTrib?.pIPI || 0) > 0 || Number(ipiTrib?.vIPI || 0) > 0) hasIpi = true;
            if (pisOutr?.CST || Number(pisOutr?.vBC || 0) > 0 || Number(pisOutr?.pPIS || 0) > 0 || Number(pisOutr?.vPIS || 0) > 0) hasPis = true;
            if (cofinsOutr?.CST || Number(cofinsOutr?.vBC || 0) > 0 || Number(cofinsOutr?.pCOFINS || 0) > 0 || Number(cofinsOutr?.vCOFINS || 0) > 0) hasCofins = true;
        }

        const tags = [
            hasCest ? "CEST" : "",
            hasCBenef ? "cBenef" : "",
            hasIpi ? "IPI" : "",
            hasPis ? "PIS" : "",
            hasCofins ? "COFINS" : "",
        ].filter(Boolean);

        if (tags.length === 0) return null;
        return tags.join(" • ");
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
            <div className="max-h-[86vh] w-full max-w-3xl overflow-hidden rounded-2xl bg-white shadow-2xl">
                <div className="flex items-center justify-between gap-3 border-b border-stone-100 p-4">
                    <div>
                        <p className="text-lg font-black text-[#1A1A1A]">Clonar NF-e</p>
                        <p className="text-xs font-bold text-stone-500">{environment === "production" ? "Produção" : "Homologação"}</p>
                    </div>
                    <button type="button" onClick={onClose} className="rounded-xl border border-stone-200 px-3 py-2 text-xs font-black text-stone-600">Fechar</button>
                </div>
                <div className="grid grid-cols-1 gap-3 border-b border-stone-100 p-4 md:grid-cols-[1fr_180px]">
                    <input
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        className="w-full rounded-xl border border-stone-200 px-3 py-2 text-sm font-bold outline-none focus:border-[#FACC15] focus:ring-2 focus:ring-[#FACC15]/20"
                        placeholder="Numero, cliente, documento ou chave"
                    />
                    <select
                        value={status}
                        onChange={(event) => setStatus(event.target.value as "authorized" | "error" | "rejected" | "all")}
                        className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm font-bold text-stone-700 outline-none focus:border-[#FACC15] focus:ring-2 focus:ring-[#FACC15]/20"
                    >
                        <option value="authorized">Autorizadas</option>
                        <option value="rejected">Rejeitadas</option>
                        <option value="error">Com erro</option>
                        <option value="all">Todas</option>
                    </select>
                </div>
                <div className="max-h-[56vh] overflow-y-auto p-4">
                    {loading ? (
                        <div className="flex items-center gap-2 rounded-xl bg-stone-50 p-4 text-sm font-bold text-stone-500"><Loader2 size={16} className="animate-spin" /> Buscando notas...</div>
                    ) : invoices.length === 0 ? (
                        <div className="rounded-xl bg-stone-50 p-4 text-sm font-bold text-stone-500">Nenhuma NF-e encontrada para os filtros atuais.</div>
                    ) : (
                        <div className="space-y-2">
                            {invoices.map((invoice) => (
                                <button key={invoice.id} type="button" onClick={() => onSelect(invoice)} className="w-full rounded-xl border border-stone-200 bg-white p-3 text-left transition hover:border-[#FACC15] hover:bg-yellow-50/40">
                                    {(() => {
                                        const taxSummary = getCloneTaxSummary(invoice);
                                        const inferred = inferOperationFromClonedNFe(invoice.payload_json?.infNFe || {});
                                        return (
                                    <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                                        <div>
                                            <p className="font-black text-[#1A1A1A]">NF {invoice.numero || "-"} {invoice.serie ? `Serie ${invoice.serie}` : ""}</p>
                                            <p className="mt-1 text-xs font-bold text-stone-500">{invoice.destinatario_nome || "Destinatário sem nome"} | {invoice.destinatario_cnpj || "Documento pendente"}</p>
                                            <p className="mt-1 text-[11px] font-black text-blue-700">
                                                Tipo: {OPERATIONS.find((op) => op.id === inferred.operation)?.title || "Outra operação"} - {inferred.purpose}
                                            </p>
                                            {taxSummary && (
                                                <p className="mt-1 text-[11px] font-black text-amber-700">Campos fiscais: {taxSummary}</p>
                                            )}
                                        </div>
                                        <div className="text-right">
                                            <p className="text-sm font-black text-[#1A1A1A]">{money(Number(invoice.valor_total || 0))}</p>
                                            <p className="mt-1 text-[11px] font-bold text-stone-500">
                                                {invoice.data_emissao ? new Date(invoice.data_emissao).toLocaleDateString("pt-BR") : "Data n?o informada"}
                                            </p>
                                        </div>
                                    </div>
                                        );
                                    })()}
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

function ParticipantForm({
    participant,
    setParticipant,
    fieldClass,
    labelClass,
    loadingCep,
    buscaCep,
}: {
    participant: Participant;
    setParticipant: Dispatch<SetStateAction<Participant>>;
    fieldClass: string;
    labelClass: string;
    loadingCep: boolean;
    buscaCep: () => Promise<void>;
}) {
    const patch = (data: Partial<Participant>) => setParticipant((current) => ({ ...current, ...data }));
    const numeroInputId = "nfe-participant-numero";

    return (
        <div className="rounded-2xl border border-stone-100 bg-white p-4 shadow-sm">
            <div className="mb-4 flex items-center gap-2">
                <UserPlus size={16} className="text-stone-500" />
                <p className="text-sm font-black text-[#1A1A1A]">Dados do participante</p>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                <div className="md:col-span-2">
                    <label className={labelClass}>Nome/Razão social</label>
                    <input value={participant.nome} onChange={(e) => patch({ nome: e.target.value })} className={fieldClass} />
                </div>
                <div>
                    <label className={labelClass}>CPF/CNPJ</label>
                    <input value={participant.cpf_cnpj} onChange={(e) => patch({ cpf_cnpj: e.target.value })} className={fieldClass} />
                </div>
                <div>
                    <label className={labelClass}>IE</label>
                    <input value={participant.inscricao_estadual} onChange={(e) => patch({ inscricao_estadual: e.target.value, ind_ie_dest: e.target.value ? "1" : "9" })} className={fieldClass} />
                </div>
                <div className="md:col-span-2">
                    <label className={labelClass}>Indicador IE</label>
                    <select value={participant.ind_ie_dest} onChange={(e) => patch({ ind_ie_dest: e.target.value as Participant["ind_ie_dest"] })} className={fieldClass}>
                        <option value="1">Contribuinte</option>
                        <option value="2">Isento</option>
                        <option value="9">Não contribuinte</option>
                    </select>
                </div>
                <div className="md:col-span-2">
                    <label className={labelClass}>Email</label>
                    <input value={participant.email} onChange={(e) => patch({ email: e.target.value })} className={fieldClass} />
                </div>
                <div>
                    <label className={labelClass}>Telefone</label>
                    <input value={participant.telefone} onChange={(e) => patch({ telefone: e.target.value })} className={fieldClass} />
                </div>
                <div>
                    <label className={labelClass}>CEP</label>
                    <div className="relative">
                        <input
                            value={participant.cep}
                            onChange={(e) => patch({ cep: e.target.value })}
                            onBlur={async () => {
                                const numeroAntes = (participant.numero || "").trim();
                                await buscaCep();
                                if (!numeroAntes) {
                                    const numeroInput = document.getElementById(numeroInputId) as HTMLInputElement | null;
                                    numeroInput?.focus();
                                }
                            }}
                            className={`${fieldClass} pr-9`}
                        />
                        <button type="button" tabIndex={-1} onClick={buscaCep} className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400">
                            {loadingCep ? <Loader2 size={14} className="animate-spin" /> : <MapPin size={14} />}
                        </button>
                    </div>
                </div>
                <div className="md:col-span-2">
                    <label className={labelClass}>Logradouro</label>
                    <input value={participant.logradouro} onChange={(e) => patch({ logradouro: e.target.value })} className={fieldClass} />
                </div>
                <div>
                    <label className={labelClass}>Número</label>
                    <input id={numeroInputId} value={participant.numero} onChange={(e) => patch({ numero: e.target.value })} className={fieldClass} />
                </div>
                <div>
                    <label className={labelClass}>Bairro</label>
                    <input value={participant.bairro} onChange={(e) => patch({ bairro: e.target.value })} className={fieldClass} />
                </div>
                <div>
                    <label className={labelClass}>Cidade</label>
                    <input value={participant.cidade} onChange={(e) => patch({ cidade: e.target.value })} className={fieldClass} />
                </div>
                <div>
                    <label className={labelClass}>UF</label>
                    <input value={participant.uf} onChange={(e) => patch({ uf: e.target.value.toUpperCase().slice(0, 2) })} className={fieldClass} />
                </div>
                <div>
                    <label className={labelClass}>Código município</label>
                    <input value={participant.codigo_municipio} onChange={(e) => patch({ codigo_municipio: e.target.value.replace(/\D/g, "").slice(0, 7) })} className={fieldClass} />
                </div>
            </div>
        </div>
    );
}

function ReturnItemsTable({
    items,
    loading,
    toggleItem,
    updateQty,
    updateCfop,
    mode,
    isImparts = false,
    isBelenzier = false,
}: {
    items: ReturnItemState[];
    loading: boolean;
    toggleItem: (index: number) => void;
    updateQty: (index: number, value: string) => void;
    updateCfop?: (index: number, cfop: string) => void;
    mode: "devolucao" | "retorno";
    isImparts?: boolean;
    isBelenzier?: boolean;
}) {
    if (loading) {
        return (
            <div className="flex items-center justify-center rounded-2xl border border-stone-100 bg-[#F8F7F2] p-10 text-stone-400">
                <Loader2 size={24} className="mr-2 animate-spin" /> Carregando itens da NF-e de origem...
            </div>
        );
    }

    if (items.length === 0) {
        return (
            <div className="rounded-2xl border border-amber-100 bg-amber-50 p-6 text-sm font-medium text-amber-700">
                {mode === "retorno"
                    ? "Selecione uma remessa para conserto na primeira etapa para carregar os itens do retorno."
                    : "Selecione uma NF-e de entrada na primeira etapa para carregar os itens da devolução."}
            </div>
        );
    }

    return (
        <div className="overflow-hidden rounded-2xl border border-stone-100 bg-white">
            <div className="border-b border-stone-100 bg-[#F8F7F2] p-4">
                <p className="font-black text-[#1A1A1A]">
                    {mode === "retorno" ? "Itens da remessa de origem" : "Itens espelhados da NF-e de entrada"}
                </p>
                <p className="mt-1 text-xs font-medium text-stone-500">
                    {isBelenzier
                        ? "Selecione os itens para devolução. A NF-e será normal, com CFOP 5949, ICMS, PIS e COFINS zerados e IBS/CBS proporcionais à origem."
                        : isImparts
                        ? "Selecione os itens para devolução. O CFOP de saída será 5411."
                        : updateCfop
                        ? "Edite o CFOP de cada item conforme necessário para esta operação. Os demais dados são espelhados da nota de origem."
                        : mode === "retorno"
                            ? "O retorno referencia a chave original e usa os itens do XML autorizado como base."
                            : "A emissão usa o mesmo backend aprovado: os impostos/taxas são espelhados a partir do XML original."}
                </p>
            </div>
            <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-sm">
                    <thead className="bg-stone-50 text-[10px] font-black uppercase text-stone-500">
                        <tr>
                            <th className="px-4 py-3 text-left"></th>
                            <th className="px-4 py-3 text-left">Produto</th>
                            <th className="px-4 py-3 text-left">NCM</th>
                            {updateCfop && <th className="px-4 py-3 text-left">CFOP</th>}
                            <th className="px-4 py-3 text-right">Qtd. original</th>
                            <th className="px-4 py-3 text-right">{mode === "retorno" ? "Qtd. retornar" : "Qtd. devolver"}</th>
                            <th className="px-4 py-3 text-right">Valor unit.</th>
                            <th className="px-4 py-3 text-right">Total</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                        {items.map((item, index) => (
                            <tr key={`${item.codigo}-${index}`} className={item.selected ? "" : "opacity-45"}>
                                <td className="px-4 py-3">
                                    <input
                                        type="checkbox"
                                        checked={item.selected}
                                        onChange={() => toggleItem(index)}
                                        className="h-4 w-4 accent-[#1A1A1A]"
                                    />
                                </td>
                                <td className="px-4 py-3">
                                    <p className="font-black text-[#1A1A1A]">{item.descricao}</p>
                                    <p className="mt-1 text-xs font-medium text-stone-400">{item.codigo}</p>
                                </td>
                                <td className="px-4 py-3 font-mono text-xs text-stone-500">{item.ncm}</td>
                                {updateCfop && (
                                    <td className="px-4 py-3">
                                        <input
                                            type="text"
                                            value={item.cfop || ""}
                                            onChange={(e) => updateCfop(index, e.target.value.replace(/\D/g, "").slice(0, 4))}
                                            disabled={!item.selected}
                                            className="w-20 rounded-lg border border-stone-200 px-2 py-1 text-center font-black outline-none focus:border-[#FACC15] focus:ring-2 focus:ring-[#FACC15]/20 disabled:bg-stone-50"
                                            placeholder="CFOP"
                                        />
                                    </td>
                                )}
                                <td className="px-4 py-3 text-right font-bold text-stone-600">{item.quantidade} {item.unidade}</td>
                                <td className="px-4 py-3 text-right">
                                    <input
                                        type="number"
                                        min={0}
                                        max={item.quantidade}
                                        step={0.001}
                                        value={item.qtd_devolver}
                                        onChange={(event) => updateQty(index, event.target.value)}
                                        disabled={!item.selected}
                                        className="w-28 rounded-lg border border-stone-200 px-2 py-1 text-right font-black outline-none focus:border-[#FACC15] focus:ring-2 focus:ring-[#FACC15]/20 disabled:bg-stone-50"
                                    />
                                </td>
                                <td className="px-4 py-3 text-right font-bold text-stone-600">{money(item.valor_unitario)}</td>
                                <td className="px-4 py-3 text-right font-black text-[#1A1A1A]">{money(item.qtd_devolver * item.valor_unitario)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

function ShipmentGuidance({ purpose, cfop, destinationLabel, canEmit }: { purpose: string; cfop: string; destinationLabel: string; canEmit: boolean }) {
    const status = getShipmentRuleStatus(purpose);

    return (
        <div className={`rounded-2xl border p-4 ${canEmit ? "border-green-100 bg-green-50" : "border-blue-100 bg-blue-50"}`}>
            <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                <div>
                    <p className={`font-black ${canEmit ? "text-green-800" : "text-blue-800"}`}>
                        {canEmit ? `${purpose} liberada para emiss?o` : status.title}
                    </p>
                    <p className={`mt-1 text-sm font-medium ${canEmit ? "text-green-700" : "text-blue-700"}`}>
                        {canEmit
                            ? `A tela vai emitir NF-e de saida sem cobranca, usando CFOP ${purpose === "Retorno de conserto" ? "5916/6916" : "5915/6915"} conforme UF do participante e CSOSN 400.`
                            : status.detail}
                    </p>
                </div>
                <div className="rounded-xl bg-white px-4 py-3 text-right shadow-sm">
                    <p className="text-[10px] font-black uppercase text-stone-400">{destinationLabel}</p>
                    <p className="mt-1 text-xl font-black text-[#1A1A1A]">CFOP {cfop || "-"}</p>
                </div>
            </div>
        </div>
    );
}

function BlockedOperationGuidance({
    operation,
    purpose,
    cfop,
    destinationLabel,
}: {
    operation: OperationGroup;
    purpose: string;
    cfop: string;
    destinationLabel: string;
}) {
    const status = getOperationRuleStatus(operation, purpose);

    return (
        <div className="rounded-2xl border border-indigo-100 bg-indigo-50 p-4">
            <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                <div>
                    <p className="font-black text-indigo-800">{status.title}</p>
                    <p className="mt-1 text-sm font-medium text-indigo-700">{status.detail}</p>
                </div>
                <div className="rounded-xl bg-white px-4 py-3 text-right shadow-sm">
                    <p className="text-[10px] font-black uppercase text-stone-400">{destinationLabel}</p>
                    <p className="mt-1 text-xl font-black text-[#1A1A1A]">CFOP {cfop || "-"}</p>
                </div>
            </div>
        </div>
    );
}

function ShipmentTechnicalPreview({
    purpose,
    cfop,
    destinationLabel,
    items,
    total,
    canEmit,
}: {
    purpose: string;
    cfop: string;
    destinationLabel: string;
    items: DraftItem[];
    total: number;
    canEmit: boolean;
}) {
    const status = getShipmentRuleStatus(purpose);

    return (
        <div className={`rounded-2xl border p-4 ${canEmit ? "border-green-100 bg-green-50" : "border-blue-100 bg-blue-50"}`}>
            <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
                <div>
                    <p className={`font-black ${canEmit ? "text-green-800" : "text-blue-800"}`}>Prévia técnica de Remessa/Retorno</p>
                    <p className={`mt-1 text-sm font-medium ${canEmit ? "text-green-700" : "text-blue-700"}`}>
                        {canEmit
                            ? "Esta finalidade esta pronta para transmissao: nota sem cobranca, CFOP automatico e impostos sem destaque."
                            : "Sem transmissao nesta fase. Esta previa serve para validar UX, itens e regra fiscal futura."}
                    </p>
                </div>
                <span className={`w-fit rounded-full bg-white px-3 py-1 text-[10px] font-black uppercase ${canEmit ? "text-green-700" : "text-blue-700"}`}>
                    {canEmit ? "Liberado" : "Bloqueado"}
                </span>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
                <div className="rounded-xl bg-white p-3">
                    <p className="text-[10px] font-black uppercase text-stone-400">Finalidade</p>
                    <p className="mt-1 text-sm font-black text-[#1A1A1A]">{purpose}</p>
                </div>
                <div className="rounded-xl bg-white p-3">
                    <p className="text-[10px] font-black uppercase text-stone-400">Classificacao</p>
                    <p className="mt-1 text-sm font-black text-[#1A1A1A]">{destinationLabel}</p>
                </div>
                <div className="rounded-xl bg-white p-3">
                    <p className="text-[10px] font-black uppercase text-stone-400">CFOP sugerido</p>
                    <p className="mt-1 text-sm font-black text-[#1A1A1A]">{cfop || "Pendente"}</p>
                </div>
            </div>

            <div className="mt-3 rounded-xl bg-white p-3">
                <p className="text-[10px] font-black uppercase text-stone-400">Status fiscal</p>
                <p className="mt-1 text-sm font-medium text-stone-700">{status.detail}</p>
            </div>

            <div className="mt-3 flex items-center justify-between rounded-xl bg-white p-3">
                <span className="text-sm font-black text-stone-500">{items.length} item(ns) no rascunho</span>
                <span className="text-xl font-black text-[#1A1A1A]">{money(total)}</span>
            </div>
        </div>
    );
}

function BlockedOperationTechnicalPreview({
    operation,
    purpose,
    cfop,
    destinationLabel,
    items,
    total,
}: {
    operation: OperationGroup;
    purpose: string;
    cfop: string;
    destinationLabel: string;
    items: DraftItem[];
    total: number;
}) {
    const status = getOperationRuleStatus(operation, purpose);
    const title = operation === "transfer" ? "Prévia técnica de Transferência" : "Prévia técnica de Bonificação/Doação";

    return (
        <div className="rounded-2xl border border-indigo-100 bg-indigo-50 p-4">
            <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
                <div>
                    <p className="font-black text-indigo-800">{title}</p>
                    <p className="mt-1 text-sm font-medium text-indigo-700">Sem transmissao nesta fase. Esta previa ajuda a conferir dados antes de criar o motor fiscal.</p>
                </div>
                <span className="w-fit rounded-full bg-white px-3 py-1 text-[10px] font-black uppercase text-indigo-700">
                    Bloqueado
                </span>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
                <div className="rounded-xl bg-white p-3">
                    <p className="text-[10px] font-black uppercase text-stone-400">Finalidade</p>
                    <p className="mt-1 text-sm font-black text-[#1A1A1A]">{purpose}</p>
                </div>
                <div className="rounded-xl bg-white p-3">
                    <p className="text-[10px] font-black uppercase text-stone-400">Classificacao</p>
                    <p className="mt-1 text-sm font-black text-[#1A1A1A]">{destinationLabel}</p>
                </div>
                <div className="rounded-xl bg-white p-3">
                    <p className="text-[10px] font-black uppercase text-stone-400">CFOP sugerido</p>
                    <p className="mt-1 text-sm font-black text-[#1A1A1A]">{cfop || "Pendente"}</p>
                </div>
            </div>

            <div className="mt-3 rounded-xl bg-white p-3">
                <p className="text-[10px] font-black uppercase text-stone-400">Motivo do bloqueio</p>
                <p className="mt-1 text-sm font-medium text-stone-700">{status.detail}</p>
            </div>

            <div className="mt-3 flex items-center justify-between rounded-xl bg-white p-3">
                <span className="text-sm font-black text-stone-500">{items.length} item(ns) no rascunho</span>
                <span className="text-xl font-black text-[#1A1A1A]">{money(total)}</span>
            </div>
        </div>
    );
}

function ReturnTechnicalPreview({
    entryInvoice,
    total,
    environment,
    mode,
}: {
    entryInvoice: EntryInvoiceSummary | null;
    total: number;
    environment: "homologation" | "production";
    mode: "devolucao" | "retorno";
}) {
    return (
        <div className="rounded-2xl border border-orange-100 bg-orange-50 p-4">
            <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
                <div>
                    <p className="font-black text-orange-800">
                        {mode === "retorno" ? "Pr\u00e9via do retorno de conserto" : "Pr\u00e9via da devolu\u00e7\u00e3o"}
                    </p>
                </div>
                <span className={`w-fit rounded-full px-3 py-1 text-[10px] font-black uppercase ${environment === "production" ? "bg-green-100 text-green-700" : "bg-yellow-100 text-yellow-700"}`}>
                    {environment === "production" ? "Produ\u00e7\u00e3o" : "Homologa\u00e7\u00e3o"}
                </span>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3">
                <div className="rounded-xl bg-white p-3">
                    <p className="text-[10px] font-black uppercase text-stone-400">nota de origem</p>
                    <p className="mt-1 text-sm font-black text-[#1A1A1A]">
                        NF {entryInvoice?.numero || "-"} | {mode === "retorno" ? (entryInvoice?.destinatario_nome || "-") : (entryInvoice?.emitente_nome || "-")}
                    </p>
                    <p className="mt-1 text-xs font-medium text-stone-500">
                        Data: {entryInvoice?.data_emissao ? new Date(entryInvoice.data_emissao).toLocaleDateString("pt-BR") : "não informada"}
                    </p>
                </div>
            </div>
        </div>
    );
}

function ProductLookup({ query, onSelect }: { query: string; onSelect: (product: ProductResult) => void }) {
    const [results, setResults] = useState<ProductResult[]>([]);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        if (!query || query.trim().length < 2) {
            setResults([]);
            return;
        }

        let cancelled = false;

        const run = async () => {
            setLoading(true);
            const data = await searchProducts(query.trim());
            if (!cancelled) {
                setResults((data || []) as ProductResult[]);
                setLoading(false);
            }
        };

        const timeout = setTimeout(run, 250);
        return () => {
            cancelled = true;
            clearTimeout(timeout);
        };
    }, [query]);

    if (!query || query.trim().length < 2) {
        return <p className="p-2 text-xs font-medium text-stone-400">Digite ao menos 2 caracteres para buscar no estoque.</p>;
    }

    if (loading) {
        return (
            <div className="flex items-center gap-2 p-2 text-xs font-medium text-stone-400">
                <Loader2 size={14} className="animate-spin" /> Buscando peças...
            </div>
        );
    }

    if (results.length === 0) {
        return <p className="p-2 text-xs font-medium text-stone-400">Nenhuma peça encontrada. Você pode continuar preenchendo manualmente.</p>;
    }

    return (
        <div className="space-y-1">
            {results.map((product) => (
                <button
                    key={product.id}
                    type="button"
                    onMouseDown={(event) => {
                        event.preventDefault();
                        onSelect(product);
                    }}
                    className="w-full rounded-lg p-2 text-left transition hover:bg-stone-100"
                >
                    <p className="text-xs font-black text-[#1A1A1A]">{product.nome}</p>
                    <div className="mt-1 flex flex-wrap justify-between gap-2 text-[10px] font-medium text-stone-500">
                        <span>{product.marca || "Sem marca"}</span>
                        <span>NCM {product.ncm || "pendente"}</span>
                        <span>{money(Number(product.preco_venda || 0))}</span>
                    </div>
                </button>
            ))}
        </div>
    );
}

function DanfePreview({
    operation,
    purpose,
    destinationLabel,
    participant,
    items,
    total,
    modFrete,
    infCpl,
    infAdFisco,
}: {
    operation: string;
    purpose: string;
    destinationLabel: string;
    participant: Participant;
    items: DraftItem[];
    total: number;
    modFrete: string;
    infCpl: string;
    infAdFisco: string;
}) {
    const modFreteLabel: Record<string, string> = {
        "0": "Por conta do emitente",
        "1": "Por conta do destinatário",
        "2": "Por conta de terceiros",
        "3": "Transporte próprio por conta do remetente",
        "4": "Transporte próprio por conta do destinatário",
        "9": "Sem ocorrência de transporte",
    };

    return (
        <div className="overflow-hidden rounded-2xl border-2 border-stone-300 bg-white">
            <div className="grid grid-cols-1 border-b-2 border-stone-300 md:grid-cols-[1fr_220px]">
                <div className="p-4">
                    <p className="text-[10px] font-black uppercase text-stone-400">Prévia estilo DANFE</p>
                    <h3 className="mt-1 text-lg font-black text-[#1A1A1A]">NF-e - {operation}</h3>
                    <p className="text-sm font-medium text-stone-500">{purpose} | {destinationLabel}</p>
                </div>
                <div className="border-t-2 border-stone-300 p-4 md:border-l-2 md:border-t-0">
                    <p className="text-[10px] font-black uppercase text-stone-400">Total da nota</p>
                        <p className="mt-1 text-xl font-black text-[#1A1A1A]">{money(total)}</p>
                </div>
            </div>

            <div className="grid grid-cols-1 border-b-2 border-stone-300 md:grid-cols-2">
                <div className="p-4">
                    <p className="text-[10px] font-black uppercase text-stone-400">Emitente</p>
                    <p className="mt-1 font-black text-[#1A1A1A]">Empresa emissora</p>
                    <p className="text-xs font-medium text-stone-500">Dados reais entram pelo cadastro da empresa.</p>
                </div>
                <div className="border-t-2 border-stone-300 p-4 md:border-l-2 md:border-t-0">
                    <p className="text-[10px] font-black uppercase text-stone-400">Destinatário/Remetente</p>
                    <p className="mt-1 font-black text-[#1A1A1A]">{participant.nome || "Não informado"}</p>
                    <p className="text-xs font-medium text-stone-500">{participant.cpf_cnpj || "Documento pendente"}</p>
                    <p className="text-xs font-medium text-stone-500">{participant.cidade || "Cidade"} / {participant.uf || "UF"}</p>
                </div>
            </div>

            <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-xs">
                    <thead className="border-b-2 border-stone-300 bg-stone-100 text-[10px] font-black uppercase text-stone-500">
                        <tr>
                            <th className="px-3 py-3">Produto</th>
                            <th className="px-3 py-3">NCM</th>
                            <th className="px-3 py-3">CFOP</th>
                            <th className="px-3 py-3">Qtd</th>
                            <th className="px-3 py-3 text-right">Valor</th>
                            <th className="px-3 py-3 text-right">Total</th>
                        </tr>
                    </thead>
                    <tbody>
                        {items.map((item) => (
                            <tr key={item.id} className="border-b border-stone-200">
                                <td className="px-3 py-3 font-bold text-stone-800">{item.descricao || "Item sem descrição"}</td>
                                <td className="px-3 py-3">{item.ncm || "-"}</td>
                                <td className="px-3 py-3">{item.cfop || "-"}</td>
                                <td className="px-3 py-3">{item.quantidade} {item.unidade}</td>
                                <td className="px-3 py-3 text-right">{money(item.valor_unitario)}</td>
                                <td className="px-3 py-3 text-right font-black">{money(item.quantidade * item.valor_unitario)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3">
                <div className="p-4">
                    <p className="text-[10px] font-black uppercase text-stone-400">Transporte</p>
                    <p className="mt-1 text-sm font-bold text-stone-700">{modFreteLabel[modFrete] || `Modalidade ${modFrete}`}</p>
                </div>
                <div className="border-t-2 border-stone-300 p-4 md:border-l-2 md:border-t-0">
                    <p className="text-[10px] font-black uppercase text-stone-400">Informacoes complementares</p>
                    <p className="mt-1 text-sm font-medium text-stone-600">{infCpl || "Sem observacoes comerciais."}</p>
                </div>
                <div className="border-t-2 border-stone-300 p-4 md:border-l-2 md:border-t-0">
                    <p className="text-[10px] font-black uppercase text-stone-400">Observacoes fiscais</p>
                    <p className="mt-1 text-sm font-medium text-stone-600">{infAdFisco || "Sem observacoes fiscais."}</p>
                </div>
            </div>
        </div>
    );
}
