/** Where a gallery puts a link to a page (SOC-010, LST-022). `online` ones are pressed on a screen, the others scanned. */
export const CHANNELS: Record<string, { label: string; online: boolean }> = {
  instagram: { label: "Instagram", online: true },
  facebook: { label: "Facebook", online: true },
  whatsapp: { label: "WhatsApp", online: true },
  email: { label: "Email", online: true },
  website: { label: "Another website", online: true },
  door: { label: "QR code at the door", online: false },
  booth: { label: "QR code at a fair booth", online: false },
  print: { label: "Printed card, invitation or advertisement", online: false },
};

/** The words an analytics tool looks for in an address. */
export function tagged(path: string, link: { code: string; channel: string | null; placement: string | null }): string {
  if (!link.channel) return `${path}?${new URLSearchParams({ via: link.code })}`;
  return `${path}?${new URLSearchParams({ utm_source: link.channel, utm_medium: CHANNELS[link.channel]?.online ? "social" : "qr", ...(link.placement && { utm_campaign: link.placement }), via: link.code })}`;
}
