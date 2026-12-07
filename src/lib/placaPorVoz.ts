const DIGITOS: Readonly<Record<string, string>> = {
  zero: "0", um: "1", uma: "1", dois: "2", duas: "2", tres: "3",
  quatro: "4", cinco: "5", seis: "6", sete: "7", oito: "8", nove: "9",
};

const LETRAS: Readonly<Record<string, string>> = {
  be: "b", ce: "c", de: "d", efe: "f", ge: "g", aga: "h",
  jota: "j", ca: "k", ele: "l", eme: "m", ene: "n", pe: "p",
  que: "q", erre: "r", esse: "s", te: "t", ve: "v",
  "dabliu": "w", xis: "x", ipsilon: "y", ze: "z",
};

export function interpretarPlacaFalada(transcricao: string): string {
  const palavras = transcricao.toLowerCase().normalize("NFD")
    .replace(/\p{M}/gu, "")
    .match(/[a-z0-9]+/g) ?? [];
  const caracteres: string[] = [];

  for (let i = 0; i < palavras.length; i++) {
    const palavra = palavras[i];
    const letra = Object.hasOwn(LETRAS, palavra) ? LETRAS[palavra] : palavra;
    const exemplo = palavras[i + 2];

    // Em "bê de bola", a palavra confirma a letra pelo seu início.
    if (/^[a-z]$/.test(letra) && palavras[i + 1] === "de" && exemplo?.startsWith(letra)) {
      caracteres.push(letra);
      i += 2;
    } else {
      caracteres.push(Object.hasOwn(DIGITOS, palavra) ? DIGITOS[palavra] : letra);
    }
  }

  return caracteres.join("").toUpperCase();
}
