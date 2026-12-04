"use client";
import WhatsAppPdfButton from "@/src/components/WhatsAppPdfButton";

import { useEffect, useState, useRef } from "react";
import { useAuth } from "@/src/contexts/AuthContext";
import { getFiscalInvoices, backfillEntryInvoicesChave } from "@/src/actions/fiscal_db";
import { consultarNFSe, cancelarNota } from "@/src/actions/fiscal_emission";
import {
    FileText, Plus, Search, Loader2, AlertCircle,
    CheckCircle, XCircle, Clock, Download, RefreshCw, Edit, Ban, Printer, MessageCircle, Undo2, Database
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useBillingEmissionBlock } from "@/src/lib/useBillingEmissionBlock";

type Invoice = {
    id: string;
    numero: string;
    serie: string;
    status: string;
    tipo_documento: string;
    direction?: string | null;
    created_at: string;
    data_emissao?: string | null;
    pdf_url: string | null;
    xml_url: string | null;
    xml_content?: string | null;
    environment?: string | null;
    error_message: string | null;
    work_order_id: number | null;
    chave_acesso: string | null;
    motivo_rejeicao?: string | null;
    work_orders?: {
        clients: {
            nome: string;
            whatsapp: string;
        } | null
    } | null;
};

function defaultFiscalDates() {
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    return { startDate: `${month}-01`, endDate: `${month}-${new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()}` };
}

export default function FiscalDashboard() {
    const searchParams = useSearchParams();
    const linkedWorkOrder = searchParams.get("os") || "";
    const { profile, isAdmin } = useAuth();
    const { isLoading: billingLoading, isBlocked: billingBlocked, message: billingMessage } = useBillingEmissionBlock();
    const [invoices, setInvoices] = useState<Invoice[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const invoiceRequestRef = useRef(0);
    const [syncingNcm, setSyncingNcm] = useState(false);
    const [searchTerm, setSearchTerm] = useState("");
    const [environment, setEnvironment] = useState<"production" | "homologation">("production");
    const invoiceScopeRef = useRef("");
    invoiceScopeRef.current = `${profile?.organization_id}:${linkedWorkOrder}:${environment}`;

    const [statusFilter, setStatusFilter] = useState("all");
    const [cancellingInvoiceId, setCancellingInvoiceId] = useState<string | null>(null);
    const [startDate, setStartDate] = useState(() => {
        if (linkedWorkOrder) return "";
        return defaultFiscalDates().startDate;
    });
    const [endDate, setEndDate] = useState(() => {
        if (linkedWorkOrder) return "";
        return defaultFiscalDates().endDate;
    });
    const currentFiltersRef = useRef({ startDate, endDate, searchTerm, statusFilter, environment });
    currentFiltersRef.current = { startDate, endDate, searchTerm, statusFilter, environment };
    const filtersBeforeOSRef = useRef<typeof currentFiltersRef.current | null>(null);
    const previousLinkedOSRef = useRef<string | undefined>(undefined);

    useEffect(() => {
        const requestedEnvironment = searchParams.get("env");
        if (!linkedWorkOrder && (requestedEnvironment === "production" || requestedEnvironment === "homologation")) {
            setEnvironment(requestedEnvironment);
        }
    }, [searchParams, linkedWorkOrder]);

    useEffect(() => {
        if (linkedWorkOrder) {
            if (!previousLinkedOSRef.current) {
                filtersBeforeOSRef.current = previousLinkedOSRef.current === undefined
                    ? { ...currentFiltersRef.current, ...defaultFiscalDates() }
                    : { ...currentFiltersRef.current };
            }
            setStartDate("");
            setEndDate("");
            setSearchTerm("");
            setStatusFilter("all");
            setEnvironment("production");
        } else if (previousLinkedOSRef.current) {
            const saved = filtersBeforeOSRef.current || { ...currentFiltersRef.current, ...defaultFiscalDates() };
            setStartDate(saved.startDate);
            setEndDate(saved.endDate);
            setSearchTerm(saved.searchTerm);
            setStatusFilter(saved.statusFilter);
            setEnvironment(saved.environment);
            filtersBeforeOSRef.current = null;
        }
        previousLinkedOSRef.current = linkedWorkOrder;
    }, [linkedWorkOrder]);

    const invoicesRef = useRef<Invoice[]>([]);
    const cancellationLocksRef = useRef(new Set<string>());
    invoicesRef.current = invoices;

    const isEntryInvoice = (invoice: Invoice) => invoice.direction === "entry";
    const isOutputInvoice = (invoice: Invoice) => !isEntryInvoice(invoice);
    const normalizedType = (invoice: Invoice) => String(invoice.tipo_documento || "").trim();
    const supportsFiscalXml = (invoice: Invoice) => ["NFe", "NFCe", "NFSe"].includes(normalizedType(invoice));
    const displayType = (invoice: Invoice) => {
        if (isEntryInvoice(invoice) && normalizedType(invoice) === "NFe") return "NFe Entrada";
        return normalizedType(invoice);
    };
    const displayDate = (invoice: Invoice) => invoice.data_emissao || invoice.created_at;
    const hasSavedXml = (invoice: Invoice) => Boolean(invoice.xml_content);

    const getVisibleInvoicesSnapshot = () => {
        const current = invoicesRef.current;
        const dateFiltered = current.filter((inv) => {
            const invoiceDate = new Date(displayDate(inv));
            let matchesDate = true;
            if (startDate) {
                matchesDate = invoiceDate >= new Date(startDate + "T00:00:00");
            }
            if (endDate && matchesDate) {
                matchesDate = invoiceDate <= new Date(endDate + "T23:59:59");
            }
            const matchesEnvironment = !inv.environment || inv.environment === environment;
            return matchesDate && matchesEnvironment && (!linkedWorkOrder || String(inv.work_order_id) === linkedWorkOrder);
        });

        return dateFiltered.filter((inv) => {
            const matchesSearch =
                !searchTerm ||
                (inv.numero || "").includes(searchTerm) ||
                (inv.chave_acesso || "").includes(searchTerm.replace(/\D/g, "")) ||
                (inv.status || "").includes(searchTerm) ||
                displayType(inv).toLowerCase().includes(searchTerm.toLowerCase());
            const matchesStatus = statusFilter === "all" || inv.status === statusFilter;
            return matchesSearch && matchesStatus;
        });
    };

    useEffect(() => {
        const checkForUpdates = async () => {
            const visibleInvoices = getVisibleInvoicesSnapshot();
            const processingInvoices = visibleInvoices.filter(
                (inv) => isOutputInvoice(inv) && inv.status === "processing"
            );
            const authorizedWithoutXml = visibleInvoices.filter(
                (inv) => isOutputInvoice(inv) && inv.status === "authorized" && supportsFiscalXml(inv) && !hasSavedXml(inv)
            ).slice(0, 3);

            if (processingInvoices.length === 0 && authorizedWithoutXml.length === 0) return;

            let updated = false;
            for (const inv of processingInvoices) {
                if (supportsFiscalXml(inv)) {
                    const res = await consultarNFSe(inv.id);
                    if (res.success && res.status !== "processing") {
                        updated = true;
                    }
                }
            }

            for (const inv of authorizedWithoutXml) {
                const res = await consultarNFSe(inv.id);
                if (res.success) {
                    updated = true;
                }
            }

            if (updated) {
                fetchInvoices();
            }
        };

        const getInterval = () => {
            const visibleInvoices = getVisibleInvoicesSnapshot();
            const processingInvoices = visibleInvoices.filter(
                (inv) => isOutputInvoice(inv) && inv.status === "processing"
            );
            const authorizedWithoutXml = visibleInvoices.some(
                (inv) => isOutputInvoice(inv) && inv.status === "authorized" && supportsFiscalXml(inv) && !hasSavedXml(inv)
            );
            if (processingInvoices.length === 0 && !authorizedWithoutXml) return null;

            const hasRecent = processingInvoices.some((inv) => {
                const created = new Date(inv.created_at).getTime();
                return (Date.now() - created) < 60000;
            });
            if (processingInvoices.length === 0 && authorizedWithoutXml) return 30000;
            return hasRecent ? 5000 : 30000;
        };

        const intervalMs = getInterval();
        if (!intervalMs) return;

        console.log(`[Smart Polling] Intervalo: ${intervalMs}ms`);
        checkForUpdates();
        const intervalId = setInterval(checkForUpdates, intervalMs);

        return () => clearInterval(intervalId);
    }, [invoices, environment, startDate, endDate, searchTerm, statusFilter, linkedWorkOrder]);

    useEffect(() => {
        if (profile?.organization_id) {
            fetchInvoices();
        }
    }, [profile?.organization_id, linkedWorkOrder, environment]);

    const fetchInvoices = async () => {
        if (!profile?.organization_id) return;
        const scope = `${profile.organization_id}:${linkedWorkOrder}:${environment}`;
        if (invoiceScopeRef.current !== scope) return;
        const requestId = ++invoiceRequestRef.current;
        setLoading(true);
        setLoadError(null);
        try {
            if (linkedWorkOrder && (!/^\d+$/.test(linkedWorkOrder) || !Number.isSafeInteger(Number(linkedWorkOrder)))) throw new Error("Número de OS inválido.");
            const data = await getFiscalInvoices(profile.organization_id, linkedWorkOrder ? { workOrderId: Number(linkedWorkOrder), environment } : undefined);
            if (requestId !== invoiceRequestRef.current || invoiceScopeRef.current !== scope) return;
            setInvoices(data as Invoice[]);
            // Corrige chave_acesso vazia em segundo plano, sem bloquear a UI
            if (!linkedWorkOrder) backfillEntryInvoicesChave(profile.organization_id).then(({ fixed }) => {
                console.log(`[Fiscal] Backfill chaves: ${fixed} corrigida(s).`);
            }).catch((e) => console.warn("[Fiscal] Backfill erro:", e));
        } catch (error) {
            console.error(error);
            if (requestId === invoiceRequestRef.current && invoiceScopeRef.current === scope) {
                setInvoices([]);
                setLoadError(error instanceof Error ? error.message : "Não foi possível carregar as notas fiscais.");
            }
        } finally {
            if (requestId === invoiceRequestRef.current && invoiceScopeRef.current === scope) setLoading(false);
        }
    };

    const handleSyncNcm = async () => {
        if (syncingNcm) return;
        if (!confirm("Deseja sincronizar o catálogo de NCMs com o portal do Siscomex?\nIsso pode levar alguns minutos.")) return;
        setSyncingNcm(true);
        try {
            const res = await fetch("/api/fiscal/ncm-sync", { method: "POST" });
            const json = await res.json();
            if (res.ok) {
                alert(`✅ Sincronização concluída!\n${json.total_inseridos} NCMs atualizados.`);
            } else {
                alert(`❌ Erro: ${json.error || "Falha desconhecida"}`);
            }
        } catch (e: any) {
            alert(`❌ Erro de rede: ${e.message}`);
        } finally {
            setSyncingNcm(false);
        }
    };

    const handlePrint = (invoiceId: string) => {
        const url = `/api/fiscal/print/${invoiceId}`;
        const iframe = document.createElement("iframe");
        iframe.style.display = "none";
        iframe.src = url;
        document.body.appendChild(iframe);

        iframe.onload = () => {
            try {
                iframe.contentWindow?.print();
            } catch (e) {
                console.error("Erro ao abrir dialog de impressão", e);
                window.open(url, "_blank");
            }
            setTimeout(() => document.body.removeChild(iframe), 60000);
        };
    };

    const handleWhatsApp = (invoice: Invoice) => {
        const phone = invoice.work_orders?.clients?.whatsapp?.replace(/\D/g, "");
        const baseUrl = window.location.origin;
        const link = `${baseUrl}/api/fiscal/print/${invoice.id}?download=true`;

        const tipoText = invoice.tipo_documento === "NFSe"
            ? "Nota Fiscal de Serviço (NFS-e)"
            : invoice.tipo_documento === "NFe"
                ? "Nota Fiscal Eletrônica (NF-e)"
                : "Nota Fiscal (NFC-e)";
        const empresa = profile?.nome_fantasia?.trim() || "Oficina";
        const text = `Olá, segue o link para baixar a sua ${tipoText} da *${empresa}*:\n\n${link}`;

        let url = `https://wa.me/?text=${encodeURIComponent(text)}`;
        if (phone && phone.length >= 10) {
            url = `https://wa.me/55${phone}?text=${encodeURIComponent(text)}`;
        }
        window.open(url, "_blank");
    };

    const handleRefreshStatus = async (invoiceId: string) => {
        const invoice = invoices.find((currentInvoice) => currentInvoice.id === invoiceId);
        try {
            const res = await consultarNFSe(invoiceId);
            if (res.success) {
                if (res.status === "pending") {
                    alert(res.data?.motivo || "A nota aguarda revisão fiscal.");
                } else if (res.status === "error") {
                    let msg = res.data?.mensagem_amigavel || res.data?.motivo_status || res.data?.error?.message;

                    if (!msg && res.data?.mensagens && Array.isArray(res.data.mensagens)) {
                        const detalhes = res.data.mensagens.map((m: any) => `${m.codigo}: ${m.descricao}`).join("\n");
                        if (detalhes) msg = detalhes;
                    }

                    const origem = invoice?.tipo_documento === "NFSe" ? "Prefeitura" : "SEFAZ";
                    alert(`Erro da ${origem}:\n${msg || "Erro desconhecido"}`);
                } else {
                    const labels: Record<string, string> = {
                        authorized: "Autorizada", processing: "Processando", cancelled: "Cancelada",
                    };
                    alert(`Status atualizado: ${labels[res.status] || res.status}`);
                }
                fetchInvoices();
            } else {
                alert(`Erro: ${res.error}`);
            }
        } catch (e) {
            alert("Erro ao consultar.");
        }
    };

    const handleDownloadXml = (invoiceId: string) => {
        window.open(`/api/fiscal/print/${invoiceId}?download=true&format=xml`, "_blank", "noopener,noreferrer");

        setTimeout(() => {
            consultarNFSe(invoiceId)
                .then(() => fetchInvoices())
                .catch((error) => console.warn("[Fiscal] Nao foi possivel atualizar XML apos download.", error));
        }, 1500);
    };

    const handleCancelar = async (invoiceId: string) => {
        const justificativa = prompt("Motivo do cancelamento (Mínimo 15 caracteres):");
        if (!justificativa) return;
        if (justificativa.length < 15) return alert("Justificativa muito curta.");
        const codigoMotivo = prompt(
            "Código do motivo: 1 = erro na emissão; 2 = serviço não prestado; 9 = outros.",
            "9"
        );
        if (!codigoMotivo || !["1", "2", "9"].includes(codigoMotivo.trim())) {
            return alert("Código inválido. Use 1, 2 ou 9.");
        }

        if (!confirm("Tem certeza que deseja cancelar esta nota? Ação irreversível.")) return;

        if (cancellationLocksRef.current.has(invoiceId)) return;
        cancellationLocksRef.current.add(invoiceId);
        setCancellingInvoiceId(invoiceId);

        try {
            const res = await cancelarNota(invoiceId, justificativa, codigoMotivo.trim());
            if (res.success) {
                alert("Sucesso: " + res.message);
                fetchInvoices();
            } else {
                // O cancelamento pode ter sido registrado pelo orgao fiscal
                // mesmo quando a resposta inicial ficou sem confirmacao. Faz
                // uma consulta antes de manter o status antigo na tela.
                const consultation = await consultarNFSe(invoiceId);
                if (consultation.success && consultation.status === "cancelled") {
                    alert("Sucesso: o cancelamento foi confirmado pela consulta fiscal.");
                } else {
                    alert("Erro: " + res.error);
                }
                fetchInvoices();
            }
        } catch (e: any) {
            alert("Erro ao cancelar: " + e.message);
        } finally {
            cancellationLocksRef.current.delete(invoiceId);
            setCancellingInvoiceId((current) => current === invoiceId ? null : current);
        }
    };

    const getStatusBadge = (status: string) => {
        switch (status) {
            case "authorized":
                return <span className="bg-green-100 text-green-700 px-2 py-1 rounded-md text-xs font-bold flex items-center gap-1"><CheckCircle size={12} /> Autorizada</span>;
            case "error":
            case "rejected":
                return <span className="bg-red-100 text-red-700 px-2 py-1 rounded-md text-xs font-bold flex items-center gap-1"><XCircle size={12} /> Erro</span>;
            case "processing":
                return <span className="bg-blue-100 text-blue-700 px-2 py-1 rounded-md text-xs font-bold flex items-center gap-1"><Loader2 size={12} className="animate-spin" /> Processando</span>;
            case "pending":
                return <span className="bg-amber-100 text-amber-800 px-2 py-1 rounded-md text-xs font-bold flex items-center gap-1"><Clock size={12} /> Em revisão</span>;
            case "cancelled":
                return <span className="bg-gray-100 text-gray-700 px-2 py-1 rounded-md text-xs font-bold flex items-center gap-1"><XCircle size={12} /> Cancelada</span>;
            default:
                return <span className="bg-stone-100 text-stone-600 px-2 py-1 rounded-md text-xs font-bold flex items-center gap-1"><Clock size={12} /> Rascunho</span>;
        }
    };

    const dateFilteredInvoices = invoices.filter((inv) => {
        const invoiceDate = new Date(displayDate(inv));
        let matchesDate = true;
        if (startDate) {
            matchesDate = invoiceDate >= new Date(startDate + "T00:00:00");
        }
        if (endDate && matchesDate) {
            matchesDate = invoiceDate <= new Date(endDate + "T23:59:59");
        }
        const matchesEnvironment = !inv.environment || inv.environment === environment;
        return matchesDate && matchesEnvironment && (!linkedWorkOrder || String(inv.work_order_id) === linkedWorkOrder);
    });

    const filteredInvoices = dateFilteredInvoices.filter((inv) => {
        const matchesSearch =
            !searchTerm ||
            (inv.numero || "").includes(searchTerm) ||
            (inv.chave_acesso || "").includes(searchTerm.replace(/\D/g, "")) ||
            (inv.status || "").includes(searchTerm) ||
            displayType(inv).toLowerCase().includes(searchTerm.toLowerCase());
        const matchesStatus = statusFilter === "all" || inv.status === statusFilter;
        return matchesSearch && matchesStatus;
    });

    const authorizedOutputs = dateFilteredInvoices.filter((i) => isOutputInvoice(i) && i.status === "authorized").length;
    const erroredOutputs = dateFilteredInvoices.filter((i) => isOutputInvoice(i) && (i.status === "error" || i.status === "rejected")).length;
    const pendingOutputs = dateFilteredInvoices.filter((i) => isOutputInvoice(i) && ["processing", "pending", "draft"].includes(i.status)).length;

    return (
        <div className="space-y-6 pb-32">
            {linkedWorkOrder && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white p-4 text-sm">
                    <Link href={`/os/detalhes/${encodeURIComponent(linkedWorkOrder)}`} className="font-bold text-stone-800 hover:underline">Notas da OS #{linkedWorkOrder}</Link>
                    <Link href="/fiscal" className="font-bold text-stone-500 hover:underline">Mostrar todas as notas</Link>
                </div>
            )}
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div>
                    <h1 className="text-3xl font-bold text-[#1A1A1A]">Fiscal</h1>
                    <p className="text-stone-500">Gerencie suas notas fiscais emitidas e importadas.</p>
                </div>

                <div className="flex items-center gap-3 bg-white p-1 rounded-xl border border-stone-200 shadow-sm">
                    <button
                        onClick={() => setEnvironment("homologation")}
                        className={`px-4 py-2 rounded-lg text-sm font-bold transition ${environment === "homologation" ? "bg-yellow-100 text-yellow-700" : "text-stone-400 hover:text-stone-600"}`}
                    >
                        Homologação
                    </button>
                    <button
                        onClick={() => setEnvironment("production")}
                        className={`px-4 py-2 rounded-lg text-sm font-bold transition ${environment === "production" ? "bg-green-100 text-green-700" : "text-stone-400 hover:text-stone-600"}`}
                    >
                        Produção
                    </button>
                </div>
            </div>

            <div className="flex justify-end gap-4 flex-wrap">
                {isAdmin && (
                    <button
                        onClick={handleSyncNcm}
                        disabled={syncingNcm}
                        className="bg-white border-2 border-stone-200 hover:border-blue-400 text-stone-600 px-6 py-3 rounded-full font-bold text-sm shadow-sm flex items-center gap-2 transition hover:scale-105 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {syncingNcm ? <Loader2 size={20} className="animate-spin" /> : <Database size={20} />}
                        {syncingNcm ? "Sincronizando NCMs..." : "Sincronizar NCMs"}
                    </button>
                )}
                <Link href="/financeiro/fechamento">
                    <button className="bg-white border-2 border-stone-200 hover:border-stone-400 text-stone-600 px-6 py-3 rounded-full font-bold text-sm shadow-sm flex items-center gap-2 transition hover:scale-105">
                        <FileText size={20} /> Fechamento Mensal
                    </button>
                </Link>
                {billingBlocked ? (
                    <button
                        disabled
                        title={billingMessage || "Emissoes fiscais bloqueadas."}
                        className="bg-stone-100 border-2 border-stone-200 text-stone-400 px-6 py-3 rounded-full font-bold text-sm shadow-sm flex items-center gap-2 cursor-not-allowed"
                    >
                        <FileText size={20} /> NF-e Completa
                    </button>
                ) : (
                    <Link href={`/fiscal/nfe?env=${environment}`}>
                        <button className="bg-white border-2 border-stone-200 hover:border-[#FACC15] text-stone-700 px-6 py-3 rounded-full font-bold text-sm shadow-sm flex items-center gap-2 transition hover:scale-105">
                            <FileText size={20} /> NF-e Completa
                        </button>
                    </Link>
                )}
                {billingBlocked ? (
                    <button
                        disabled
                        title={billingMessage || "Emissoes fiscais bloqueadas."}
                        className="bg-stone-300 text-white px-6 py-3 rounded-full font-bold text-sm shadow-lg flex items-center gap-2 cursor-not-allowed"
                    >
                        <Plus size={20} /> Nova Nota
                    </button>
                ) : (
                    <Link href={`/fiscal/emitir?env=${environment}`}>
                        <button className="bg-[#1A1A1A] hover:bg-black text-[#FACC15] px-6 py-3 rounded-full font-bold text-sm shadow-lg flex items-center gap-2 transition hover:scale-105">
                            <Plus size={20} /> Nova Nota
                        </button>
                    </Link>
                )}
            </div>

            {!billingLoading && billingBlocked && (
                <div className="rounded-[24px] border border-red-200 bg-red-50 px-5 py-4 text-red-700 shadow-sm">
                    <p className="text-xs font-bold uppercase tracking-wide">Emissao Fiscal Bloqueada</p>
                    <p className="mt-1 text-sm">{billingMessage || "As emissoes fiscais desta loja estao temporariamente bloqueadas."}</p>
                </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-white p-6 rounded-[24px] border border-stone-100 shadow-sm flex items-center gap-4">
                    <div className="w-12 h-12 rounded-full bg-green-50 flex items-center justify-center text-green-600"><CheckCircle size={24} /></div>
                    <div>
                        <p className="text-2xl font-bold text-[#1A1A1A]">{authorizedOutputs}</p>
                        <p className="text-xs text-stone-500 font-bold uppercase">Emitidas Autorizadas</p>
                    </div>
                </div>
                <div className="bg-white p-6 rounded-[24px] border border-stone-100 shadow-sm flex items-center gap-4">
                    <div className="w-12 h-12 rounded-full bg-red-50 flex items-center justify-center text-red-500"><AlertCircle size={24} /></div>
                    <div>
                        <p className="text-2xl font-bold text-[#1A1A1A]">{erroredOutputs}</p>
                        <p className="text-xs text-stone-500 font-bold uppercase">Emitidas Com Erro</p>
                    </div>
                </div>
                <div className="bg-white p-6 rounded-[24px] border border-stone-100 shadow-sm flex items-center gap-4">
                    <div className="w-12 h-12 rounded-full bg-blue-50 flex items-center justify-center text-blue-500"><Clock size={24} /></div>
                    <div>
                        <p className="text-2xl font-bold text-[#1A1A1A]">{pendingOutputs}</p>
                        <p className="text-xs text-stone-500 font-bold uppercase">Emitidas Pendentes</p>
                    </div>
                </div>
            </div>

            <div className="bg-white rounded-[32px] border border-stone-100 shadow-sm overflow-hidden min-h-[400px]">
                <div className="p-6 border-b border-stone-100 flex flex-col gap-4">
                    <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                        <h3 className="font-bold text-[#1A1A1A] flex items-center gap-2"><FileText size={20} /> Histórico Fiscal</h3>
                        <div className="flex flex-wrap items-center gap-3">
                            <select
                                value={statusFilter}
                                onChange={(e) => setStatusFilter(e.target.value)}
                                className="bg-white border border-stone-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-[#FACC15] focus:ring-1 focus:ring-[#FACC15] cursor-pointer shadow-sm text-stone-600 font-medium"
                            >
                                <option value="all">Status: Todos</option>
                                <option value="authorized">Autorizadas</option>
                                <option value="processing">Processando</option>
                                <option value="pending">Em revisão</option>
                                <option value="error">Com Erro</option>
                                <option value="cancelled">Canceladas</option>
                            </select>

                            <input
                                type="date"
                                value={startDate}
                                onChange={(e) => setStartDate(e.target.value)}
                                className="bg-white border border-stone-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-[#FACC15] focus:ring-1 focus:ring-[#FACC15] shadow-sm text-stone-600"
                                title="Data Inicial"
                            />
                            <span className="text-stone-300 text-sm">até</span>
                            <input
                                type="date"
                                value={endDate}
                                onChange={(e) => setEndDate(e.target.value)}
                                className="bg-white border border-stone-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-[#FACC15] focus:ring-1 focus:ring-[#FACC15] shadow-sm text-stone-600"
                                title="Data Final"
                            />

                            <div className="relative">
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400" size={16} />
                                <input
                                    type="text"
                                    placeholder="Buscar nota..."
                                    value={searchTerm}
                                    onChange={(e) => setSearchTerm(e.target.value)}
                                    className="bg-white border border-stone-200 rounded-xl pl-10 pr-4 py-2 text-sm outline-none focus:border-[#FACC15] focus:ring-1 focus:ring-[#FACC15] shadow-sm"
                                />
                            </div>
                        </div>
                    </div>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full text-left">
                        <thead className="bg-[#F8F7F2] text-stone-500 text-xs uppercase font-bold">
                            <tr>
                                <th className="px-6 py-4">Número / Série</th>
                                <th className="px-6 py-4">Tipo</th>
                                <th className="px-6 py-4">Data</th>
                                <th className="px-6 py-4">Status</th>
                                <th className="px-6 py-4 text-right">Ações</th>
                            </tr>
                        </thead>
                        <tbody className="text-sm">
                            {loading ? (
                                <tr><td colSpan={5} className="text-center py-10"><Loader2 className="animate-spin mx-auto text-[#FACC15]" /></td></tr>
                            ) : loadError ? (
                                <tr><td colSpan={5} className="p-6 text-center text-red-700" role="alert">{loadError}<button type="button" onClick={fetchInvoices} className="ml-3 font-bold underline">Tentar novamente</button></td></tr>
                            ) : filteredInvoices.length === 0 ? (
                                <tr><td colSpan={5} className="text-center py-10 text-stone-400">Nenhuma nota encontrada.</td></tr>
                            ) : (
                                filteredInvoices.map((inv) => (
                                    <tr key={inv.id} className="border-b border-stone-50 hover:bg-[#F9F8F4] transition">
                                        <td className="px-6 py-4">
                                            <p className="font-bold text-[#1A1A1A]">{inv.numero ? `#${inv.numero}` : "S/N"}</p>
                                            <p className="text-xs text-stone-400">Série {inv.serie || "-"}</p>
                                            <p className={`mt-1 w-fit rounded-full px-2 py-0.5 text-[10px] font-black uppercase ${inv.environment === "homologation" ? "bg-yellow-50 text-yellow-700" : "bg-green-50 text-green-700"}`}>
                                                {inv.environment === "homologation" ? "Homologacao" : "Producao"}
                                            </p>
                                        </td>
                                        <td className="px-6 py-4">
                                            <span className={`px-2 py-1 rounded text-xs font-bold ${isEntryInvoice(inv) ? "bg-blue-50 text-blue-700" : "bg-stone-100 text-stone-600"}`}>
                                                {displayType(inv)}
                                            </span>
                                        </td>
                                        <td className="px-6 py-4 text-stone-600">
                                            {new Date(displayDate(inv)).toLocaleDateString()}
                                        </td>
                                        <td className="px-6 py-4">
                                            {getStatusBadge(inv.status)}
                                            {inv.error_message && inv.status !== "authorized" && (
                                                <p className="text-xs text-red-600 mt-1 max-w-sm whitespace-normal break-words" title={inv.error_message}>
                                                    {inv.error_message}
                                                </p>
                                            )}
                                            {isEntryInvoice(inv) && (
                                                <p className="text-[10px] text-blue-600 mt-1 font-bold">XML importado de fornecedor</p>
                                            )}
                                            {inv.chave_acesso && (
                                                <div className="mt-1">
                                                    <p className="text-[10px] text-stone-400 font-bold">
                                                        {inv.tipo_documento === "NFSe" ? "Cod. Verificacao:" : "Chave de acesso:"}
                                                    </p>
                                                    <p className="text-[10px] text-stone-600 font-mono select-all bg-stone-100 p-1 rounded w-fit">{inv.chave_acesso}</p>
                                                </div>
                                            )}
                                            {isOutputInvoice(inv) && inv.status === "authorized" && supportsFiscalXml(inv) && (
                                                <p className={`mt-1 text-[10px] font-bold ${hasSavedXml(inv) ? "text-green-600" : "text-amber-600"}`}>
                                                    {hasSavedXml(inv) ? "XML disponivel no banco" : "XML ainda nao salvo. Use atualizar."}
                                                </p>
                                            )}
                                        </td>
                                        <td className="px-6 py-4 text-right">
                                            <div className="flex justify-end gap-2">
                                                {isEntryInvoice(inv) && inv.status === "authorized" && !billingBlocked && (
                                                    <Link href={`/fiscal/devolucao/${inv.id}`}>
                                                        <button
                                                            className="p-2 bg-orange-50 text-orange-600 hover:bg-orange-100 rounded-lg transition"
                                                            title="Emitir nota de devolução"
                                                        >
                                                            <Undo2 size={16} />
                                                        </button>
                                                    </Link>
                                                )}

                                                {isOutputInvoice(inv) && (inv.status === "authorized" || inv.status === "cancelled") && (
                                                    <button
                                                        onClick={() => handlePrint(inv.id)}
                                                        className="p-2 bg-stone-50 hover:bg-stone-100 rounded-lg transition text-stone-600"
                                                        title="Imprimir DANFE/PDF"
                                                    >
                                                        <Printer size={16} />
                                                    </button>
                                                )}

                                                {(inv.status === "authorized" || inv.status === "cancelled") && (
                                                    <a
                                                        href={`/api/fiscal/print/${inv.id}?download=true`}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="flex items-center gap-1 rounded-lg bg-stone-50 px-2 py-2 text-xs font-black text-stone-600 transition hover:bg-stone-100"
                                                        title={isEntryInvoice(inv) ? "Baixar XML da nota de entrada" : "Baixar DANFE/PDF"}
                                                    >
                                                        <Download size={14} /> {isEntryInvoice(inv) ? "XML" : "PDF"}
                                                    </a>
                                                )}

                                                {isOutputInvoice(inv) && (inv.status === "authorized" || inv.status === "cancelled") && supportsFiscalXml(inv) && (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDownloadXml(inv.id)}
                                                        className={`flex items-center gap-1 rounded-lg px-2 py-2 text-xs font-black transition ${hasSavedXml(inv) ? "bg-blue-50 text-blue-600 hover:bg-blue-100" : "bg-amber-50 text-amber-600 hover:bg-amber-100"}`}
                                                        title={hasSavedXml(inv) ? "Baixar XML" : "Tentar baixar XML da NuvemFiscal e salvar no banco"}
                                                    >
                                                        <FileText size={14} /> XML
                                                    </button>
                                                )}

                                                {isOutputInvoice(inv) && inv.status === "authorized" && <WhatsAppPdfButton kind="invoice" documentId={inv.id} phone={inv.work_orders?.clients?.whatsapp} />}
                                                {isOutputInvoice(inv) && inv.status === "authorized" && (
                                                    <button
                                                        onClick={() => handleWhatsApp(inv)}
                                                        className="p-2 bg-green-50 hover:bg-green-100 text-green-600 rounded-lg transition"
                                                        title={inv.work_orders?.clients?.whatsapp ? `Enviar para ${inv.work_orders.clients.whatsapp}` : "Compartilhar no WhatsApp"}
                                                    >
                                                        <MessageCircle size={16} />
                                                    </button>
                                                )}

                                                {isOutputInvoice(inv) && inv.status === "authorized" && (
                                                    <button
                                                        onClick={() => handleCancelar(inv.id)}
                                                        disabled={cancellingInvoiceId === inv.id}
                                                        className="p-2 bg-red-50 text-red-600 hover:bg-red-100 rounded-lg transition disabled:cursor-not-allowed disabled:opacity-50"
                                                        title="Cancelar nota"
                                                    >
                                                        {cancellingInvoiceId === inv.id
                                                            ? <Loader2 size={16} className="animate-spin" />
                                                            : <Ban size={16} />}
                                                    </button>
                                                )}

                                                {isOutputInvoice(inv) && (["processing", "pending", "error"].includes(inv.status) || (inv.status === "authorized" && !hasSavedXml(inv))) && supportsFiscalXml(inv) && (
                                                    <button
                                                        onClick={() => handleRefreshStatus(inv.id)}
                                                        className={`p-2 rounded-lg transition ${inv.status === "error" ? "bg-red-50 text-red-600 hover:bg-red-100" : "bg-blue-50 text-blue-600 hover:bg-blue-100"}`}
                                                        title={inv.status === "error" ? "Ver detalhes do erro" : "Atualizar status/XML"}
                                                    >
                                                        {inv.status === "error" ? <AlertCircle size={16} /> : <RefreshCw size={16} />}
                                                    </button>
                                                )}

                                                {(inv.status === "error" || inv.status === "rejected") && (
                                                    <button
                                                        onClick={() => alert(`Detalhes do Erro:\n\n${inv.error_message || inv.motivo_rejeicao || "Sem detalhes disponíveis."}`)}
                                                        className="p-2 bg-red-100 text-red-700 hover:bg-red-200 rounded-lg transition"
                                                        title="Ver detalhes do erro"
                                                    >
                                                        <AlertCircle size={16} />
                                                    </button>
                                                )}

                                                {isOutputInvoice(inv) && inv.status === "error" && inv.tipo_documento !== "NFe" && !billingBlocked && (
                                                    <Link href={`/fiscal/corrigir/${inv.id}`}>
                                                        <button
                                                            className="p-2 bg-orange-50 text-orange-600 hover:bg-orange-100 rounded-lg transition"
                                                            title="Corrigir e reemitir"
                                                        >
                                                            <Edit size={16} />
                                                        </button>
                                                    </Link>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
}



