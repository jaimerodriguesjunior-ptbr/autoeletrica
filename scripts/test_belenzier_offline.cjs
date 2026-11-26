// Teste inteiramente local: o banco, numeração, autenticação e envio são simulados.
// Executar: node --import tsx --test scripts/test_belenzier_offline.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { XMLParser } = require('fast-xml-parser');
const nlf = 'G:/projetos/nuvem-local-fiscal';
const forge = require(path.join(nlf, 'node_modules/node-forge'));
const workspace = process.cwd();
process.chdir(nlf);
const { generateAndSignNfeXml } = require(path.join(nlf, 'src/lib/nfe-xml.ts'));
const { validateNfeXml } = require(path.join(nlf, 'src/lib/xsd-validator.ts'));
const { validateNfeEmissionPayload } = require(path.join(nlf, 'src/lib/nfe-rules.ts'));
process.chdir(workspace);
const source = fs.readFileSync(path.resolve('src/actions/fiscal_emission.ts'), 'utf8');
const ast = ts.createSourceFile('fiscal_emission.ts', source, ts.ScriptTarget.Latest, true);
function declaration(name) {
  const node = ast.statements.find(s => ts.isFunctionDeclaration(s) && s.name?.text === name);
  assert.ok(node, `Função ${name} não encontrada`);
  return node.getText(ast).replace(/^export\s+/, '');
}
const names = ['toMoneyNumber', 'toFiscalNumberText', 'trimFiscalPayloadStrings', 'fiscalPayloadForSend',
  'sanitizeFiscalText', 'ensureDevolucaoQuantitiesAreAvailable', 'getCompanyCrt', 'assertNFeSimplesNacional',
  'getCompanyNFeSerie', 'shouldSendRtcHomologationGroup', 'distributeNFeTotalValue',
  'buildNFeItemTotalAdjustments', 'emitirNFeDevolucao'];
const implementation = ts.transpileModule(names.map(declaration).join('\n') + '\nreturn emitirNFeDevolucao;', {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
}).outputText;
const realXml = fs.readFileSync(path.resolve('nfe-entrada-181814.xml'), 'utf8');
const original = new XMLParser({ignoreAttributes:false,parseTagValue:false}).parse(realXml).nfeProc.NFe.infNFe;
const key = original['@_Id'].slice(3);
const item = [original.det].flat().find(d => d.prod.cProd === '5872581');
assert.ok(item);
const company = { cnpj: String(original.dest.CNPJ), razao_social: 'EMPRESA TESTE', nome_fantasia: 'TESTE',
  inscricao_estadual: String(original.dest.IE), regime_tributario: '1', nfe_serie: 2,
  codigo_municipio_ibge: '4127700', logradouro: 'RUA TESTE', numero: '1', bairro: 'CENTRO',
  cidade: 'TOLEDO', uf: 'PR', cep: '85900000' };
const invoice = { id:'entrada-teste', chave_acesso:key, numero:'181814', xml_content:realXml,
  emitente_cnpj:String(original.emit.CNPJ), emitente_nome:String(original.emit.xNome) };
const belenzier = require('../src/lib/belenzier-return.ts');
let submitted;
const database = { from(table) {
  let inserted = false;
  const q = {select(){return q}, eq(){return q}, in(){return q}, contains(){return q},
    insert(){inserted=true;return q}, update(){return q},
    single:async()=>({data:inserted?{id:'rascunho-teste'}:table==='company_settings'?company:invoice,error:null}),
    then(resolve,reject){return Promise.resolve({data:[],error:null}).then(resolve,reject)} };
  return q;
}};
const stubs = {
  createClient:()=>database, assertBillingAllowsFiscalEmission:async()=>{}, getNuvemFiscalToken:async()=> 'token-simulado',
  consultarNFSe:async()=>{ throw new Error('Consulta inesperada no teste offline'); },
  getNextNFeNumber:async()=> 19, getSaoPauloDatePartsWithSafety:()=>({dhEmi:'2026-11-26T16:00:00-03:00'}),
  buildNFeInfRespTec:()=>undefined, isImpartsReturnSupplier:()=>false, IMPARTS_RETURN_CFOP:'5411',
  ...belenzier, fetch:async (_url,options)=>{submitted=JSON.parse(options.body);return {ok:true,status:200,text:async()=>JSON.stringify({status:'autorizado',numero:'19',serie:'2'})}},
  tryFetchXmlContent:async()=>null, console:{log(){},warn(){},error(){}},
  require:(name)=>{if(name==='fast-xml-parser') return require(name); throw Error('Dependência não simulada: '+name)}
};
const emitir = new Function(...Object.keys(stubs), implementation)(...Object.values(stubs));
test('quantidade é liberada somente após confirmar rejeição da tentativa anterior', async () => {
  let status = 'processing';
  let consults = 0;
  const row = { id: 'anterior', nuvemfiscal_uuid: 'doc-teste', payload_json: { infNFe: { det: [{ prod: { cProd: '5872581', qCom: 2 } }] } } };
  const db = { from() {
    const q = { select(){return q}, eq(){return q}, in(){return q}, contains(){return q},
      then(resolve,reject){ return Promise.resolve({data: status === 'error' ? [] : [{...row,status}],error:null}).then(resolve,reject); } };
    return q;
  }};
  const js = ts.transpileModule(declaration('ensureDevolucaoQuantitiesAreAvailable') + '\nreturn ensureDevolucaoQuantitiesAreAvailable;', {compilerOptions:{target:ts.ScriptTarget.ES2020}}).outputText;
  const failedConsult = new Function('consultarNFSe', js)(async()=>{ consults++; return {success:false}; });
  const args = [db,'org','entry','production',new Map([['5872581',2]]),[{codigo:'5872581',quantidade:2,descricao:'item'}]];
  assert.match(await failedConsult(...args), /indisponivel/);
  const rejectedConsult = new Function('consultarNFSe', js)(async()=>{ consults++; status='error'; return {success:true,status:'error'}; });
  assert.equal(await rejectedConsult(...args), null);
  assert.equal(consults, 2);
});
const pair = forge.pki.rsa.generateKeyPair(2048);
const certificate = forge.pki.createCertificate();
certificate.publicKey=pair.publicKey; certificate.serialNumber='01';
certificate.validity.notBefore=new Date('2026-01-01T00:00:00Z'); certificate.validity.notAfter=new Date('2030-01-01T00:00:00Z');
const attrs=[{name:'commonName',value:'CERTIFICADO DE TESTE SEM VALIDADE FISCAL'}];
certificate.setSubject(attrs);certificate.setIssuer(attrs);certificate.sign(pair.privateKey,forge.md.sha256.create());
const privatePem=forge.pki.privateKeyToPem(pair.privateKey), certPem=forge.pki.certificateToPem(certificate);

for (const csosn of ['400','900']) for (const quantity of [2,1]) {
  test(`Belenzier: CSOSN ${csosn}, ${quantity} unidade(s), payload e XML XSD`, async()=>{
    submitted=undefined;
    const amount=Number((quantity*225.89).toFixed(2));
    const result=await emitir({organization_id:'teste',entry_invoice_id:'entrada-teste',modo:'belenzier',belenzier_csosn:csosn,
      environment:'homologation',itens:[{codigo:item.prod.cProd,descricao:item.prod.xProd,ncm:item.prod.NCM,unidade:'PC',quantidade:quantity,valor_unitario:225.89,valor_total:amount}],valor_total:amount});
    assert.equal(result.success,true,JSON.stringify(result));
    const n=submitted.infNFe, d=n.det[0];
    assert.equal(n.ide.finNFe,1); assert.equal(n.ide.tpAmb,2); assert.equal(n.ide.NFref[0].refNFe,key);
    assert.equal(n.ide.indIntermed, 0, 'Saída normal direta exige indicador de intermediador');
    assert.equal(d.prod.CFOP,'5949'); assert.equal(n.total.ICMSTot.vNF,amount);
    assert.equal((d.imposto.ICMS.ICMSSN102||d.imposto.ICMS.ICMSSN900).CSOSN,csosn);
    for(const [tax,value] of [['PIS','vPIS'],['COFINS','vCOFINS']]) {const group=Object.values(d.imposto[tax])[0];assert.equal(group.CST,'99');assert.equal(group[value],0)}
    assert.equal(n.total.ICMSTot.vICMS,'0.00');assert.equal(n.total.ICMSTot.vST,'0.00');
    assert.equal(d.imposto.IBSCBS.gIBSCBS.gIBSUF.vIBSUF,quantity===2?0.45:0.23);
    assert.equal(d.imposto.IBSCBS.gIBSCBS.gCBS.vCBS,quantity===2?4.07:2.04);
    const rules=validateNfeEmissionPayload(submitted);
    assert.equal(rules.ok,true,JSON.stringify(rules.issues));
    const signed=generateAndSignNfeXml(submitted,privatePem,certPem);
    assert.match(signed.signedXml, /<indIntermed>0<\/indIntermed>/);
    assert.equal(signed.signatureValid,true);
    const xsd=validateNfeXml(signed.signedXml);
    assert.equal(xsd.valid,true,JSON.stringify(xsd.errors));
  });
}
