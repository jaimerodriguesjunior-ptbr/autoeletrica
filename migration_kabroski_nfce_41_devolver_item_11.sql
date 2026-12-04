-- Aplicar após migration_kabroski_nfce_41_status_erro.sql.
-- Executar somente se a unidade saiu do estoque e ainda não foi devolvida por outro meio.
begin;
set local lock_timeout = '5s';

create table if not exists public.fiscal_stock_adjustments (
    invoice_id uuid not null,
    item_number integer not null,
    work_order_item_id uuid not null,
    organization_id uuid not null,
    product_id uuid not null,
    quantity numeric not null check (quantity > 0),
    applied_at timestamptz not null default now(),
    primary key (invoice_id, item_number)
);

alter table public.fiscal_stock_adjustments enable row level security;
revoke all on table public.fiscal_stock_adjustments from public, anon, authenticated;

do $$
declare
    v_nota public.fiscal_invoices%rowtype;
    v_item_os uuid;
    v_quantidade_os numeric;
    v_produto constant uuid := 'd5d2949b-4f97-48ab-8d66-5da7ec708bb8';
    v_saldo numeric;
begin
    select f.* into strict v_nota
    from public.fiscal_invoices as f
    where f.tipo_documento = 'NFCe'
      and f.environment = 'production'
      and f.payload_json #>> '{infNFe,emit,CNPJ}' = '10894359000103'
      and f.payload_json #>> '{infNFe,ide,nNF}' = '41'
      and f.payload_json #>> '{infNFe,ide,serie}' = '1'
      and left(f.payload_json #>> '{infNFe,ide,dhEmi}', 10) = '2026-12-04'
      and f.payload_json #>> '{infNFe,det,10,nItem}' = '11'
      and f.payload_json #>> '{infNFe,det,10,prod,cProd}' = v_produto::text
      and f.payload_json #>> '{infNFe,det,10,prod,NCM}' = '84099090'
      and f.payload_json #>> '{infNFe,det,10,prod,qCom}' ~ '^1([.]0+)?$'
      and (nullif(f.nuvemfiscal_uuid, '') is null or f.nuvemfiscal_uuid = 'doc_c9b8ad9c')
    for update;

    if exists (
        select 1 from public.fiscal_stock_adjustments
        where invoice_id = v_nota.id and item_number = 11
    ) then
        raise notice 'A unidade do item 11 já foi devolvida por esta migração.';
        return;
    end if;

    if v_nota.status is distinct from 'error'
       or v_nota.error_message is distinct from 'Erro 778: Informado NCM inexistente. [nItem:11]' then
        raise exception 'Aplique primeiro a correção de status da NFC-e 41.';
    end if;

    perform 1 from public.work_orders
    where id = v_nota.work_order_id
      and organization_id = v_nota.organization_id
      and status <> 'cancelado'
    for update;
    if not found then
        raise exception 'A nota não tem uma OS ou venda vinculada que permita confirmar a origem da baixa.';
    end if;

    select id, quantity into strict v_item_os, v_quantidade_os
    from public.work_order_items
    where work_order_id = v_nota.work_order_id
      and organization_id = v_nota.organization_id
      and product_id = v_produto
      and tipo = 'peca'
      and not coalesce(peca_cliente, false)
    for update;

    if v_quantidade_os is distinct from 1 then
        raise exception 'A quantidade do item na OS ou venda diverge da NFC-e 41.';
    end if;

    update public.products
    set estoque_atual = coalesce(estoque_atual, 0) + 1
    where id = v_produto and organization_id = v_nota.organization_id
      and coalesce(estoque_atual, 0)::text not in ('NaN', 'Infinity', '-Infinity')
    returning estoque_atual into v_saldo;
    if not found then
        raise exception 'Produto não localizado no estoque da KABROSKI ou saldo inválido.';
    end if;

    insert into public.fiscal_stock_adjustments (
        invoice_id, item_number, work_order_item_id, organization_id, product_id, quantity
    ) values (v_nota.id, 11, v_item_os, v_nota.organization_id, v_produto, 1);

    raise notice 'Devolvida 1 unidade da carcaça da válvula termostática. Novo saldo: %.', v_saldo;
exception
    when no_data_found then
        raise exception 'NFC-e 41 ou item de origem não localizado. Estoque não alterado.';
    when too_many_rows then
        raise exception 'Mais de uma nota ou item de origem corresponde aos dados. Estoque não alterado.';
end
$$;

commit;
