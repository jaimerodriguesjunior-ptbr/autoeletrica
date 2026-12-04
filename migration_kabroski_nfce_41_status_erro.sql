-- Correção pontual no banco do MB Garage. Retorno 778 confirmado na Nuvem Local Fiscal.
do $$
declare
    v_nota public.fiscal_invoices%rowtype;
    v_mensagem constant text := 'Erro 778: Informado NCM inexistente. [nItem:11]';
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
      and f.payload_json #>> '{infNFe,det,10,prod,cProd}' = 'd5d2949b-4f97-48ab-8d66-5da7ec708bb8'
      and f.payload_json #>> '{infNFe,det,10,prod,NCM}' = '84099090'
      and coalesce(nullif(f.nuvemfiscal_uuid, ''), 'doc_c9b8ad9c') = 'doc_c9b8ad9c'
    for update;

    if v_nota.status = 'error' and v_nota.error_message = v_mensagem then
        raise notice 'NFC-e 41 da KABROSKI já consta como erro (registro %).', v_nota.id;
        return;
    end if;

    if v_nota.status is distinct from 'processing' then
        raise exception 'Correção abortada: NFC-e 41 está com status %.', v_nota.status;
    end if;

    update public.fiscal_invoices
    set status = 'error',
        error_message = v_mensagem,
        updated_at = now()
    where id = v_nota.id;

    raise notice 'NFC-e 41 da KABROSKI marcada como erro (registro %).', v_nota.id;
exception
    when no_data_found then
        raise exception 'Correção abortada: NFC-e 41 da KABROSKI não localizada com os dados confirmados.';
    when too_many_rows then
        raise exception 'Correção abortada: mais de um registro corresponde à NFC-e 41 da KABROSKI.';
end
$$;
