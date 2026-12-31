/**
 * Lo que tapan los botones y la descripción en cada red, en porcentaje de un
 * video vertical. Son medidas aproximadas: cambian con el teléfono y la app.
 */
export const ZONES = {
  TikTok: { top: 8, bottom: 25, right: 17, left: 6 },
  Reels: { top: 12, bottom: 22, right: 12, left: 6 },
  Shorts: { top: 9, bottom: 20, right: 14, left: 5 }
}

export type Zone = keyof typeof ZONES
