/** Максимальная длина одного варианта ответа LLM в символах. */
export const MAX_VARIANT_CHARS = 4000;

/** Максимальная длина сырого ответа LLM в символах (защита от раздутого вывода). */
export const MAX_RAW_RESPONSE_CHARS = 20000;

export function isVariantWithinLimit(text: string): boolean {
  return text.length > 0 && text.length <= MAX_VARIANT_CHARS;
}
