/**
 * Gerador Pix BR Code (EMVCo / padrão BACEN) em JavaScript puro.
 * Zero dependências externas — 100% compatível com Cloudflare Workers.
 */

export const PIX_KEY_TYPES = [
  { id: "email", label: "E-mail" },
  { id: "phone", label: "Celular (+55)" },
  { id: "cpf", label: "CPF" },
  { id: "cnpj", label: "CNPJ" },
  { id: "random", label: "Chave Aleatória (EVP)" },
];

export const DEFAULT_PIX_CONFIG = {
  keyType: "email",
  key: "gumovibetech@gmail.com",
  merchantName: "GUMO VIBE TECH",
  merchantCity: "CUIABA",
};

/**
 * Monta um campo TLV (Tag-Length-Value) no padrão EMVCo.
 */
function emvField(id, value) {
  const str = String(value ?? "");
  const len = String(str.length).padStart(2, "0");
  return `${id}${len}${str}`;
}

/**
 * Calcula CRC16-CCITT (polinômio 0x1021, valor inicial 0xFFFF).
 * Retorna 4 dígitos hexadecimais em maiúsculo.
 */
export function crc16ccitt(payload) {
  const str = String(payload ?? "");
  let crc = 0xffff;

  for (let i = 0; i < str.length; i += 1) {
    crc ^= (str.charCodeAt(i) & 0xff) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }

  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/**
 * Sanitiza textos EMV (nome do recebedor / cidade): remove acentos,
 * mantém apenas ASCII imprimível maiúsculo e limita o tamanho máximo.
 */
export function sanitizePixAscii(value, maxLen = 25, fallback = "") {
  const cleaned = String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9 .\-/]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen)
    .trim();

  if (cleaned) return cleaned;
  return String(fallback || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9 .\-/]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen)
    .trim();
}

/**
 * Normaliza o tipo de chave Pix suportado pelo DICT do BACEN.
 */
export function normalizePixKeyType(keyType) {
  const normalized = String(keyType || "").trim().toLowerCase();
  const allowed = ["email", "phone", "cpf", "cnpj", "random"];
  return allowed.includes(normalized) ? normalized : "email";
}

/**
 * Normaliza a chave Pix de acordo com o keyType (DICT BACEN):
 * - phone: remove formatação e garante prefixo +55
 * - cpf / cnpj: apenas dígitos
 * - email: trim + minúsculas
 * - random: trim preservando o UUID
 */
export function normalizePixKey(rawKey, keyType = "email") {
  const type = normalizePixKeyType(keyType);
  const raw = String(rawKey || "").trim();
  if (!raw) return "";

  if (type === "email") {
    return raw.toLowerCase();
  }

  if (type === "phone") {
    const digits = raw.replace(/\D/g, "");
    if (!digits) return "";
    if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) {
      return `+${digits}`;
    }
    if (digits.length === 10 || digits.length === 11) {
      return `+55${digits}`;
    }
    return raw.startsWith("+") ? `+${digits}` : `+55${digits}`;
  }

  if (type === "cpf") {
    return raw.replace(/\D/g, "").slice(0, 11);
  }

  if (type === "cnpj") {
    return raw.replace(/\D/g, "").slice(0, 14);
  }

  // random (EVP / UUID)
  return raw.replace(/\s+/g, "");
}

/**
 * Normaliza o TXID (alfanumérico até 25 caracteres; fallback '***').
 */
export function normalizePixTxid(rawTxid) {
  const cleaned = String(rawTxid || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toUpperCase()
    .slice(0, 25);

  return cleaned || "***";
}

/**
 * Normaliza e valida um objeto de configuração Pix para persistência em app_meta.
 */
export function normalizePixConfig(input = {}) {
  const keyType = normalizePixKeyType(input?.keyType ?? DEFAULT_PIX_CONFIG.keyType);
  const rawKey = input?.key !== undefined ? input.key : DEFAULT_PIX_CONFIG.key;
  const key = normalizePixKey(rawKey, keyType);
  const merchantName = sanitizePixAscii(
    input?.merchantName ?? DEFAULT_PIX_CONFIG.merchantName,
    25,
    DEFAULT_PIX_CONFIG.merchantName
  );
  const merchantCity = sanitizePixAscii(
    input?.merchantCity ?? DEFAULT_PIX_CONFIG.merchantCity,
    15,
    DEFAULT_PIX_CONFIG.merchantCity
  );

  return {
    keyType,
    key: key || DEFAULT_PIX_CONFIG.key,
    merchantName,
    merchantCity,
  };
}

/**
 * Gera a string Pix Copia e Cola (BR Code EMV BACEN) com CRC16-CCITT válido.
 */
export function generatePixBrCode({
  keyType = DEFAULT_PIX_CONFIG.keyType,
  key = DEFAULT_PIX_CONFIG.key,
  merchantName = DEFAULT_PIX_CONFIG.merchantName,
  merchantCity = DEFAULT_PIX_CONFIG.merchantCity,
  amountCents = 0,
  txid = "***",
  description = "",
} = {}) {
  const normalizedKey = normalizePixKey(key, keyType);
  if (!normalizedKey) {
    throw new Error("Chave Pix é obrigatória para gerar o BR Code.");
  }

  const safeName = sanitizePixAscii(merchantName, 25, DEFAULT_PIX_CONFIG.merchantName);
  const safeCity = sanitizePixAscii(merchantCity, 15, DEFAULT_PIX_CONFIG.merchantCity);
  const safeTxid = normalizePixTxid(txid);

  // Campo 26: Merchant Account Information (GUI + Chave + Descrição opcional respeitando 99 chars)
  const guiField = emvField("00", "br.gov.bcb.pix");
  const keyField = emvField("01", normalizedKey);
  let descField = "";
  const safeDesc = sanitizePixAscii(description, 40, "");
  if (safeDesc) {
    const remaining = 99 - (guiField.length + keyField.length + 4);
    if (remaining >= 4) {
      descField = emvField("02", safeDesc.slice(0, remaining));
    }
  }
  const merchantAccountInfo = emvField("26", `${guiField}${keyField}${descField}`);

  const safeAmountCents = Math.max(0, Math.round(Number(amountCents) || 0));
  const amountField =
    safeAmountCents > 0 ? emvField("54", (safeAmountCents / 100).toFixed(2)) : "";

  const additionalData = emvField("62", emvField("05", safeTxid));

  const payloadWithoutCrc =
    emvField("00", "01") +
    merchantAccountInfo +
    emvField("52", "0000") +
    emvField("53", "986") +
    amountField +
    emvField("58", "BR") +
    emvField("59", safeName) +
    emvField("60", safeCity) +
    additionalData +
    "6304";

  const crc = crc16ccitt(payloadWithoutCrc);
  return `${payloadWithoutCrc}${crc}`;
}

/**
 * Verifica integridade do CRC16-CCITT no final de um payload Pix BR Code.
 */
export function verifyPixBrCodeCrc(payload) {
  const str = String(payload || "");
  if (str.length < 12) return false;
  const body = str.slice(0, -4);
  const providedCrc = str.slice(-4).toUpperCase();
  if (!body.endsWith("6304")) return false;
  return crc16ccitt(body) === providedCrc;
}
