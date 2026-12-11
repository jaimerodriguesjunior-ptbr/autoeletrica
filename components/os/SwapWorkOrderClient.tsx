"use client";

import { ChevronDown, RefreshCw } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createClient } from "@/src/lib/supabase";

type Client = {
  id: string;
  nome: string;
  whatsapp: string | null;
};

type Props = {
  orderId: string | number;
  organizationId: string;
  currentClientId: string | null;
  currentClient: Client | null;
  onChange: (client: Client) => void;
};

const pageSize = 500;
const resultLimit = 50;

function normalizeName(name: string) {
  return name.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
}

export function SwapWorkOrderClient(props: Props) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        aria-label="Trocar cliente da OS"
        aria-haspopup="dialog"
        title="Trocar cliente da OS"
        onClick={() => setOpen(true)}
        className="rounded-lg p-2 text-stone-600 transition hover:bg-stone-200 hover:text-[#1A1A1A] focus-visible:outline focus-visible:outline-2 focus-visible:outline-stone-600"
      >
        <RefreshCw size={16} aria-hidden="true" />
      </button>
      {open && <SwapClientDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

function SwapClientDialog({
  orderId,
  organizationId,
  currentClientId,
  currentClient,
  onChange,
  onClose,
}: Props & { onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const id = useId();
  const listId = `${id}-options`;
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [selected, setSelected] = useState<Client | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    dialogRef.current?.showModal();
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    async function loadClients() {
      const supabase = createClient();
      const allClients: Client[] = [];

      try {
        for (let offset = 0; ; offset += pageSize) {
          const { data, error } = await supabase
            .from("clients")
            .select("id, nome, whatsapp")
            .eq("organization_id", organizationId)
            .order("id")
            .range(offset, offset + pageSize - 1)
            .abortSignal(controller.signal);

          if (controller.signal.aborted) return;
          if (error) throw error;
          allClients.push(...data);
          if (data.length < pageSize) break;
        }

        setClients(allClients.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")));
      } catch {
        if (!controller.signal.aborted) setLoadError(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    void loadClients();
    return () => controller.abort();
  }, [organizationId]);

  const matches = useMemo(() => {
    const search = normalizeName(query.trim());
    const phone = /^[\d\s()+.-]+$/.test(search) ? search.replace(/\D/g, "") : "";

    return clients.filter((client) =>
      client.id !== currentClientId && (
        normalizeName(client.nome).includes(search) ||
        (phone && client.whatsapp?.replace(/\D/g, "").includes(phone))
      )
    );
  }, [clients, currentClientId, query]);
  const results = matches.slice(0, resultLimit);
  const listOpen = expanded && !loading && !loadError;
  const activeClient = listOpen ? results[activeIndex] : undefined;
  const activeOptionId = activeClient ? `${listId}-${activeClient.id}` : undefined;

  useEffect(() => {
    if (activeOptionId) {
      document.getElementById(activeOptionId)?.scrollIntoView({ block: "nearest" });
    }
  }, [activeOptionId]);

  function closeDialog() {
    dialogRef.current?.close();
    onClose();
  }

  function selectClient(client: Client) {
    setSelected(client);
    setQuery(client.nome);
    setExpanded(false);
    setActiveIndex(-1);
    setSaveError("");
  }

  async function saveClient() {
    if (!selected || saving || selected.id === currentClientId) return;
    setSaving(true);
    setSaveError("");

    try {
      const update = createClient()
        .from("work_orders")
        .update({ client_id: selected.id })
        .eq("id", orderId)
        .eq("organization_id", organizationId);

      const { data, error } = await (currentClientId === null
        ? update.is("client_id", null)
        : update.eq("client_id", currentClientId)
      ).select("id").maybeSingle();

      if (error) throw error;
      if (!data) {
        setSaveError("Não foi possível trocar o cliente. Recarregue a OS e tente novamente.");
        return;
      }

      onChange(selected);
      closeDialog();
    } catch {
      setSaveError("Não foi possível trocar o cliente. Tente novamente.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-notice`}
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) closeDialog();
      }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md rounded-3xl bg-white p-6 text-[#1A1A1A] shadow-xl backdrop:bg-black/60"
    >
      <h2 id={`${id}-title`} className="text-lg font-bold">Trocar cliente da OS</h2>
      <p id={`${id}-notice`} className="mt-2 text-sm text-stone-600">
        Ao confirmar, o cliente selecionado substituirá o cliente atual somente nesta ordem de serviço.
      </p>

      <div className="my-4 rounded-xl bg-stone-100 p-3">
        <p className="text-xs font-bold text-stone-600">Cliente atual</p>
        <p className="break-words text-sm font-bold">{currentClient?.nome ?? "Sem cliente vinculado"}</p>
        {currentClient?.whatsapp && <p className="text-sm text-stone-600">{currentClient.whatsapp}</p>}
      </div>

      <label htmlFor={`${id}-search`} className="mb-1 block text-sm font-bold">Novo cliente</label>
      <div className="relative">
        <input
          ref={inputRef}
          id={`${id}-search`}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={listOpen}
          aria-controls={listOpen ? listId : undefined}
          aria-activedescendant={activeOptionId}
          aria-describedby={`${id}-help`}
          autoComplete="off"
          placeholder="Buscar por nome ou telefone"
          value={query}
          disabled={saving || loadError}
          onFocus={() => { if (!selected) setExpanded(true); }}
          onClick={() => setExpanded(true)}
          onBlur={() => { setExpanded(false); setActiveIndex(-1); }}
          onChange={(event) => {
            setQuery(event.target.value);
            setSelected(null);
            setExpanded(true);
            setActiveIndex(-1);
            setSaveError("");
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && listOpen) {
              event.preventDefault();
              setExpanded(false);
              setActiveIndex(-1);
            } else if (event.key === "Enter" && activeClient) {
              event.preventDefault();
              selectClient(activeClient);
            } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setExpanded(true);
              if (!results.length) return;
              const nextIndex = event.key === "ArrowDown"
                ? Math.min(activeIndex + 1, results.length - 1)
                : activeIndex <= 0 ? results.length - 1 : activeIndex - 1;
              setActiveIndex(nextIndex);
            }
          }}
          className="w-full rounded-xl border border-stone-300 bg-white py-3 pl-3 pr-9 text-base outline-none focus:border-stone-600 disabled:opacity-60"
        />
        <ChevronDown size={16} aria-hidden="true" className="pointer-events-none absolute right-3 top-4 text-stone-500" />
      </div>
      {loading && <p role="status" className="mt-2 text-sm text-stone-500">Carregando clientes…</p>}
      {loadError && <p role="alert" className="mt-2 text-sm text-red-700">Não foi possível carregar os clientes. Feche a janela e tente novamente.</p>}
      {listOpen && (
        <>
          <ul id={listId} role="listbox" aria-label="Clientes encontrados" className="max-h-40 overflow-y-auto rounded-b-xl border-x border-b border-stone-200">
            {results.map((client, index) => (
              <li
                key={client.id}
                id={`${listId}-${client.id}`}
                role="option"
                aria-selected={selected?.id === client.id}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => selectClient(client)}
                className={`cursor-pointer break-words border-b border-stone-100 px-3 py-2 text-sm last:border-0 hover:bg-stone-100 ${index === activeIndex ? "bg-stone-100" : ""}`}
              >
                <span className="block font-semibold">{client.nome}</span>
                {client.whatsapp && <span className="text-xs text-stone-600">{client.whatsapp}</span>}
              </li>
            ))}
          </ul>
          {!results.length && <p role="status" className="mt-2 text-sm text-stone-500">Nenhum cliente encontrado.</p>}
          {matches.length > resultLimit && (
            <p className="mt-2 text-sm text-stone-500">Digite mais para refinar a busca.</p>
          )}
        </>
      )}
      {selected?.whatsapp && <p className="mt-1 text-sm text-stone-600">{selected.whatsapp}</p>}
      <p id={`${id}-help`} className="mt-3 text-sm text-stone-600">
        Se não encontrar o cliente, entre em Clientes para fazer o cadastro.
      </p>
      {saveError && <p role="alert" className="mt-3 text-sm text-red-700">{saveError}</p>}

      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button type="button" onClick={closeDialog} disabled={saving} className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-bold hover:bg-stone-100 disabled:opacity-50">
          Cancelar
        </button>
        <button type="button" onClick={saveClient} disabled={!selected || saving} className="rounded-xl bg-[#FACC15] px-4 py-2 text-sm font-bold hover:bg-yellow-400 disabled:opacity-50">
          {saving ? "Salvando…" : "Confirmar troca"}
        </button>
      </div>
    </dialog>
  );
}
