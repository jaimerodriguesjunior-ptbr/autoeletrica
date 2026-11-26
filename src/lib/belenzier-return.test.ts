import assert from "node:assert/strict";
import { test } from "node:test";
import { buildBelenzierIcms, isBelenzierReturnSupplier } from "./belenzier-return";

test("identifica apenas a filial Belenzier prevista", () => {
    assert.equal(isBelenzierReturnSupplier("81.554.644/0001-23"), true);
    assert.equal(isBelenzierReturnSupplier("06.151.722/0004-76"), false);
});

test("monta as opções autorizadas de ICMS sem destaque", () => {
    assert.deepEqual(buildBelenzierIcms("400", 0), { ICMSSN102: { orig: 0, CSOSN: "400" } });
    assert.deepEqual(buildBelenzierIcms("900", 1), {
        ICMSSN900: { orig: 1, CSOSN: "900", modBC: 3, vBC: "0.00", pICMS: "0.00", vICMS: "0.00" },
    });
    assert.throws(() => buildBelenzierIcms("500" as "400", 0));
    assert.throws(() => buildBelenzierIcms("400", 9));
});
