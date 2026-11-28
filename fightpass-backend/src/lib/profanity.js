// Filtro de palavroes (portugues). Compara palavra inteira, para nao barrar "curso" por causa de "cu".
const BAD_WORDS = new Set([
  "puta", "putas", "puto", "putaria", "putinha", "putao", "putona", "putamerda",
  "caralho", "caralhos", "caralhudo", "carai", "krl", "crl",
  "porra", "porras", "porrada", "prr",
  "merda", "merdas", "merdinha", "merdao", "bosta", "bostinha",
  "cu", "cuzao", "cuzinho", "cuzudo",
  "buceta", "bucetas", "bct", "xoxota", "xereca", "piroca", "pirocas", "ppk", "punheta", "punheteiro", "siririca",
  "foder", "foda", "fodase", "fodasse", "fodido", "fodida", "fodeu", "fodam", "fodendo", "fode", "fodo",
  "viado", "viadinho", "viadao", "boiola", "sapatao", "bichona",
  "arrombado", "arrombada", "babaca", "otario", "otaria", "escroto", "escrota", "cretino", "retardado", "retardada",
  "vagabundo", "vagabunda", "vadia", "piranha", "safado", "safada", "cornudo",
  "desgraca", "desgracado", "desgracada", "cacete", "cacetada", "cacetinho",
  "pqp", "fdp", "vsf", "vtnc", "tnc", "fudido", "fudida", "foda-se",
  "crioulo", "macaco"
].map((word) => word.replace(/-/g, "")));

// "macaco" so e ofensa como xingamento; mantemos fora para nao barrar frases comuns.
BAD_WORDS.delete("macaco");

const LEET = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s", "!": "i" };

function normalize(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[01345 7@$!]/g, (char) => (char === " " ? " " : LEET[char]))
    .replace(/[^a-z\s]/g, " ");
}

// "puuuuta" -> "puta"; "carralho" -> "caralho"
function squeeze(word) {
  return word.replace(/(.)\1+/g, "$1");
}

function containsProfanity(text) {
  const tokens = normalize(text).split(/\s+/).filter(Boolean);
  const candidates = [];
  let run = "";
  for (const token of tokens) {
    candidates.push(token, squeeze(token));
    // "p u t a" ou "f d p": letras soltas em sequencia viram uma palavra.
    if (token.length === 1) run += token;
    else { if (run.length > 1) candidates.push(run); run = ""; }
  }
  if (run.length > 1) candidates.push(run);
  return candidates.some((word) => BAD_WORDS.has(word) || BAD_WORDS.has(squeeze(word)));
}

const PROFANITY_MESSAGE = "O texto contém palavras impróprias. Reescreva sem palavrões, por favor.";

// Para o express-validator: body("campo").custom(noProfanity)
function noProfanity(value) {
  if (containsProfanity(value)) throw new Error(PROFANITY_MESSAGE);
  return true;
}

// Para rotas escritas na mao.
function assertClean(ApiError, ...values) {
  if (values.some((value) => containsProfanity(value))) throw new ApiError(422, PROFANITY_MESSAGE);
}

module.exports = { containsProfanity, noProfanity, assertClean, PROFANITY_MESSAGE };
